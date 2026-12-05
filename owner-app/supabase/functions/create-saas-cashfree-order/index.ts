import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeStoreType(raw?: unknown): "retail" | "wholesale" | "hybrid" | "mandi" {
  const clean = String(raw || "retail").toLowerCase().trim();
  if (clean === "mix" || clean === "hybrid") return "hybrid";
  if (clean === "wholesale" || clean === "mandi" || clean === "retail") return clean;
  return "retail";
}

function sanitizeDbPlanName(raw?: unknown): "trial" | "basic" | "pro" | "enterprise" {
  const clean = String(raw || "").toLowerCase().trim();
  if (clean === "trial" || clean === "basic" || clean === "pro" || clean === "enterprise") {
    return clean;
  }
  return "pro";
}

function sanitizeDbBillingCycle(raw?: unknown): "monthly" | "quarterly" | "yearly" {
  const clean = String(raw || "").toLowerCase().trim();
  if (clean === "monthly" || clean === "quarterly" || clean === "yearly") {
    return clean;
  }
  return "monthly";
}

function daysForRequestedCycle(cycle: string, customPlanDays?: number): number {
  const clean = cycle.toLowerCase().trim();
  if (clean === "yearly") return 365;
  if (clean === "quarterly") return 90;
  if (clean === "custom") return Math.max(1, Number(customPlanDays) || 180);
  return 30;
}

function parseStoreIdFromSaasOrderId(orderId: string): string {
  const match = orderId.match(/^SAAS_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_/i);
  return match ? match[1] : "";
}

function computeExtendedExpiry(
  store: { trial_ends_at?: string | null; subscription_ends_at?: string | null },
  daysToAdd: number
): string {
  const nowMs = Date.now();
  const trialMs = store.trial_ends_at ? new Date(store.trial_ends_at).getTime() : 0;
  const subMs = store.subscription_ends_at ? new Date(store.subscription_ends_at).getTime() : 0;
  const baseMs = Math.max(
    nowMs,
    Number.isFinite(trialMs) ? trialMs : 0,
    Number.isFinite(subMs) ? subMs : 0
  );
  const validDays = Math.max(1, Number(daysToAdd) || 30);
  return new Date(baseMs + validDays * 86400000).toISOString();
}

async function creditPartnerCommission(
  admin: ReturnType<typeof createClient>,
  settings: Record<string, any> | null,
  store: Record<string, any>,
  saasPaymentId: string,
  orderAmount: number
): Promise<void> {
  try {
    let partnerId = store.referred_by_partner_id ? String(store.referred_by_partner_id) : "";

    if (!partnerId && store.referral_code_used) {
      const cleanCode = String(store.referral_code_used).trim().toUpperCase();
      if (cleanCode) {
        const { data: codePartner } = await admin
          .from("partners")
          .select("id")
          .ilike("referral_code", cleanCode)
          .eq("is_active", true)
          .maybeSingle();
        if (codePartner?.id) {
          partnerId = String(codePartner.id);
          await admin
            .from("stores")
            .update({ referred_by_partner_id: partnerId })
            .eq("id", store.id);
        }
      }
    }

    if (!partnerId || !saasPaymentId) return;

    const { data: partnerRow } = await admin
      .from("partners")
      .select("id, is_active, commission_type, commission_value")
      .eq("id", partnerId)
      .maybeSingle();

    if (!partnerRow || partnerRow.is_active === false) return;

    const commType = String(
      partnerRow.commission_type || settings?.default_partner_commission_type || "percent"
    ).toLowerCase();
    const rawVal =
      partnerRow.commission_value !== null && partnerRow.commission_value !== undefined
        ? Number(partnerRow.commission_value)
        : Number(settings?.default_partner_commission_value ?? 20);
    const commissionAmt =
      commType === "flat"
        ? Number(Math.max(0, rawVal).toFixed(2))
        : Number(((orderAmount * Math.min(100, Math.max(0, rawVal))) / 100).toFixed(2));

    const { data: priorComm } = await admin
      .from("partner_commissions")
      .select("id")
      .eq("saas_payment_id", saasPaymentId)
      .limit(1)
      .maybeSingle();

    if (priorComm) return;

    const { error: commErr } = await admin.from("partner_commissions").upsert(
      {
        partner_id: partnerRow.id,
        store_id: store.id,
        store_name_snapshot: store.shop_name || null,
        saas_payment_id: saasPaymentId,
        order_amount: orderAmount,
        commission_amount: commissionAmt,
        status: "approved",
      },
      { onConflict: "saas_payment_id", ignoreDuplicates: true }
    );

    if (commErr) {
      console.error("partner_commissions upsert failed:", JSON.stringify({
        message: commErr.message,
        code: commErr.code,
        details: commErr.details,
        partner_id: partnerRow.id,
        store_id: store.id,
        saas_payment_id: saasPaymentId,
      }));
    }
  } catch (err) {
    console.error("creditPartnerCommission non-fatal error:", err);
  }
}

function resolveCyclePrice(
  cycle: string,
  customMonthlyOverride: number,
  planRow: Record<string, any> | null,
  settings: Record<string, any>
): { amount: number; days: number } {
  const stdMonthly = Number(planRow?.monthly_price || settings?.default_monthly_price || 499);
  const stdQuarterly = Number(planRow?.quarterly_price || stdMonthly * 3);
  const stdYearly = Number(planRow?.yearly_price || settings?.default_yearly_price || stdMonthly * 10);
  const stdCustomDays = Math.max(1, Number(planRow?.custom_days || 180));
  const stdCustomPrice = Number(planRow?.custom_price || stdMonthly * 5);

  const hasOverride = customMonthlyOverride > 0;
  const effectiveMonthly = hasOverride ? customMonthlyOverride : stdMonthly;

  if (cycle === "quarterly") {
    const qRatio = stdMonthly > 0 ? stdQuarterly / stdMonthly : 2.85;
    const amount = hasOverride ? Math.round(effectiveMonthly * qRatio) : stdQuarterly;
    return { amount, days: 90 };
  }
  if (cycle === "yearly") {
    const yRatio = stdMonthly > 0 ? stdYearly / stdMonthly : 10;
    const amount = hasOverride ? Math.round(effectiveMonthly * yRatio) : stdYearly;
    return { amount, days: 365 };
  }
  if (cycle === "custom") {
    const cRatio = stdMonthly > 0 ? stdCustomPrice / stdMonthly : 5;
    const amount = hasOverride ? Math.round(effectiveMonthly * cRatio) : stdCustomPrice;
    return { amount, days: stdCustomDays };
  }
  return { amount: effectiveMonthly, days: 30 };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Missing Authorization token" }, 401);
    }

    const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Invalid or expired user session" }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const action = String(body.action || "create").toLowerCase().trim();
    const orderIdInput = String(body.order_id || "").trim();
    const storeIdInput = String(body.store_id || parseStoreIdFromSaasOrderId(orderIdInput) || "").trim();

    if (!storeIdInput) {
      return jsonResponse({ error: "store_id is required" }, 400);
    }

    const [{ data: memberRow }, { data: adminRow }] = await Promise.all([
      admin
        .from("store_users")
        .select("id, role, store_id")
        .eq("auth_user_id", userData.user.id)
        .eq("store_id", storeIdInput)
        .eq("is_active", true)
        .maybeSingle(),
      admin
        .from("platform_admins")
        .select("id, is_active")
        .eq("auth_user_id", userData.user.id)
        .eq("is_active", true)
        .maybeSingle(),
    ]);

    if (!memberRow && !adminRow) {
      return jsonResponse({ error: "Unauthorized access to store billing" }, 403);
    }

    const { data: settings, error: settingsErr } = await admin
      .from("platform_settings")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (settingsErr || !settings) {
      return jsonResponse({ error: "Platform gateway settings not found" }, 500);
    }

    const rawMode = String(settings.gateway_mode || "test").toLowerCase().trim();
    const isLive = rawMode === "live" || rawMode === "production";
    const cashfreeOrdersUrl = isLive
      ? "https://api.cashfree.com/pg/orders"
      : "https://sandbox.cashfree.com/pg/orders";
    const cashfreeAppId = String(settings.cashfree_app_id || settings.gateway_api_key || "").trim();
    const cashfreeSecretKey = String(settings.cashfree_secret_key || settings.gateway_api_secret || "").trim();

    if (!cashfreeAppId || !cashfreeSecretKey) {
      return jsonResponse(
        { error: "Cashfree App ID / Secret Key are not configured in Admin Platform Settings." },
        400
      );
    }

    const { data: store, error: storeErr } = await admin
      .from("stores")
      .select(
        "id, shop_name, owner_name, phone, store_type, custom_plan_price, plan_name, billing_cycle, subscription_status, is_active, subscription_ends_at, trial_ends_at, referred_by_partner_id, referral_code_used"
      )
      .eq("id", storeIdInput)
      .maybeSingle();

    if (storeErr || !store) {
      return jsonResponse({ error: "Store not found" }, 404);
    }

    // ------------------------------------------------------------------------
    // MODE A: VERIFY ORDER AFTER RETURN REDIRECT (?cf_order_id=...)
    // ------------------------------------------------------------------------
    if (action === "verify" || (orderIdInput && !body.billing_cycle && !body.origin)) {
      if (!orderIdInput) {
        return jsonResponse({ error: "order_id is required to verify Cashfree payment" }, 400);
      }

      const { data: existingPay } = await admin
        .from("saas_payments")
        .select("*")
        .eq("gateway_order_id", orderIdInput)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Already processed once (e.g. webhook landed first): still guarantee partner commission + store active expiry
      if (existingPay?.status === "success") {
        const payCycle = sanitizeDbBillingCycle(existingPay.billing_cycle || store.billing_cycle);
        const payDays = Number(existingPay.days_added || daysForRequestedCycle(payCycle)) || 30;
        const payAmt = Number(existingPay.amount || store.custom_plan_price || 499) || 499;
        const payPlan = sanitizeDbPlanName(existingPay.plan_name || store.plan_name);

        const currentSubEndMs = store.subscription_ends_at
          ? new Date(store.subscription_ends_at).getTime()
          : 0;
        const needsExpiryFix =
          String(store.subscription_status || "").toLowerCase() !== "active" ||
          !store.is_active ||
          !store.subscription_ends_at ||
          currentSubEndMs <= Date.now();

        const resolvedExpiry = needsExpiryFix
          ? computeExtendedExpiry(store, payDays)
          : String(store.subscription_ends_at);

        await admin
          .from("stores")
          .update({
            is_active: true,
            subscription_status: "active",
            plan_name: payPlan,
            billing_cycle: payCycle,
            subscription_ends_at: resolvedExpiry,
          })
          .eq("id", store.id);

        await creditPartnerCommission(admin, settings, store, String(existingPay.id || orderIdInput), payAmt);

        return jsonResponse(
          {
            ok: true,
            unlocked: true,
            status: "PAID",
            order_id: orderIdInput,
            billing_cycle: payCycle,
            utr: existingPay.utr_number,
            new_expiry: resolvedExpiry,
          },
          200
        );
      }

      const cfOrderRes = await fetch(`${cashfreeOrdersUrl}/${encodeURIComponent(orderIdInput)}`, {
        method: "GET",
        headers: {
          "x-client-id": cashfreeAppId,
          "x-client-secret": cashfreeSecretKey,
          "x-api-version": "2023-08-01",
          "Content-Type": "application/json",
        },
      });

      const cfOrder = (await cfOrderRes.json().catch(() => ({}))) as Record<string, any>;
      if (!cfOrderRes.ok) {
        return jsonResponse(
          {
            ok: false,
            unlocked: false,
            error: cfOrder?.message || "Failed to fetch Cashfree order status",
          },
          400
        );
      }

      const orderStatus = String(cfOrder.order_status || "").toUpperCase();
      if (orderStatus !== "PAID") {
        return jsonResponse(
          {
            ok: false,
            unlocked: false,
            status: orderStatus || "PENDING",
            order_id: orderIdInput,
            message: `Cashfree order status is ${orderStatus || "PENDING"}`,
          },
          200
        );
      }

      let utr = "";
      try {
        const cfPaysRes = await fetch(`${cashfreeOrdersUrl}/${encodeURIComponent(orderIdInput)}/payments`, {
          method: "GET",
          headers: {
            "x-client-id": cashfreeAppId,
            "x-client-secret": cashfreeSecretKey,
            "x-api-version": "2023-08-01",
          },
        });
        if (cfPaysRes.ok) {
          const cfPays = (await cfPaysRes.json()) as Array<Record<string, any>>;
          const paidTxn = Array.isArray(cfPays)
            ? cfPays.find((p) => String(p.payment_status || "").toUpperCase() === "SUCCESS") || cfPays[0]
            : null;
          utr = String(paidTxn?.bank_reference || paidTxn?.cf_payment_id || "").trim();
        }
      } catch {
        // non-blocking
      }

      const tags = (cfOrder.order_tags || {}) as Record<string, any>;
      const finalPlanName = sanitizeDbPlanName(existingPay?.plan_name || tags.plan_name || store.plan_name);
      const finalBillingCycle = sanitizeDbBillingCycle(
        existingPay?.billing_cycle || tags.billing_cycle || store.billing_cycle
      );
      const daysToAdd =
        Number(existingPay?.days_added || tags.days_to_add || daysForRequestedCycle(finalBillingCycle)) || 30;
      const finalAmount =
        Number(existingPay?.amount || cfOrder.order_amount || store.custom_plan_price || 499) || 499;
      const appliedPromo = String(existingPay?.applied_promo_code || tags.promo_code || "").trim().toUpperCase() || null;
      const discountAmt = Number(existingPay?.discount_amount || tags.discount_amount || 0) || 0;
      const finalUtr = utr || `CF_${Date.now()}`;
      const nowIso = new Date().toISOString();

      let paymentRecordId = existingPay?.id ? String(existingPay.id) : "";

      if (existingPay) {
        const { error: updErr } = await admin
          .from("saas_payments")
          .update({
            status: "success",
            utr_number: finalUtr,
            verified_at: nowIso,
            amount: finalAmount,
            plan_name: finalPlanName,
            billing_cycle: finalBillingCycle,
            days_added: daysToAdd,
          })
          .eq("id", existingPay.id);
        if (updErr) throw updErr;
      } else {
        const { data: insertedPay, error: insErr } = await admin
          .from("saas_payments")
          .insert({
            store_id: store.id,
            amount: finalAmount,
            plan_name: finalPlanName,
            billing_cycle: finalBillingCycle,
            gateway_order_id: orderIdInput,
            utr_number: finalUtr,
            status: "success",
            days_added: daysToAdd,
            payment_method: "cashfree",
            applied_promo_code: appliedPromo,
            discount_amount: discountAmt,
            notes: appliedPromo
              ? `Verified automatically on Cashfree redirect (Promo: ${appliedPromo})`
              : "Verified automatically on Cashfree return redirect",
            verified_at: nowIso,
          })
          .select("id")
          .single();
        if (insErr) throw insErr;
        paymentRecordId = insertedPay?.id ? String(insertedPay.id) : orderIdInput;
      }

      if (appliedPromo) {
        await admin.rpc("increment_promo_code_usage", { p_code: appliedPromo });
      }

      // Compute expiry cleanly as max(now(), trial_ends_at, subscription_ends_at) + cycle days
      const newSubscriptionEndsAt = computeExtendedExpiry(store, daysToAdd);

      const { error: storeUpdErr } = await admin
        .from("stores")
        .update({
          is_active: true,
          subscription_status: "active",
          plan_name: finalPlanName,
          billing_cycle: finalBillingCycle,
          subscription_ends_at: newSubscriptionEndsAt,
        })
        .eq("id", store.id);
      if (storeUpdErr) throw storeUpdErr;

      // Credit partner commission idempotently
      await creditPartnerCommission(admin, settings, store, paymentRecordId || orderIdInput, finalAmount);

      return jsonResponse(
        {
          ok: true,
          unlocked: true,
          status: "PAID",
          order_id: orderIdInput,
          billing_cycle: finalBillingCycle,
          utr: finalUtr,
          new_expiry: newSubscriptionEndsAt,
        },
        200
      );
    }

    // ------------------------------------------------------------------------
    // MODE B: CREATE CASHFREE PG ORDER WITH SERVER-SIDE PRICING & PROMO CHECK
    // ------------------------------------------------------------------------
    const normalizedType = normalizeStoreType(store.store_type);
    const { data: planRow } = await admin
      .from("pricing_plans")
      .select("*")
      .eq("store_type", normalizedType)
      .maybeSingle();

    const requestedCycle = String(body.billing_cycle || store.billing_cycle || "monthly").toLowerCase().trim();
    const customOverride = Number(store.custom_plan_price || 0);
    const { amount: baseAmount, days: daysToAdd } = resolveCyclePrice(
      requestedCycle,
      customOverride,
      planRow as Record<string, any> | null,
      settings
    );

    let finalAmount = Math.max(1, baseAmount);
    let appliedPromoCode: string | null = null;
    let discountAmount = 0;

    const rawPromo = String(body.promo_code || "").trim().toUpperCase();
    if (rawPromo) {
      const { data: promoRow, error: promoErr } = await admin
        .from("promo_codes")
        .select("*")
        .ilike("code", rawPromo)
        .maybeSingle();

      if (promoErr || !promoRow) {
        return jsonResponse({ error: `Promo code "${rawPromo}" is invalid.` }, 400);
      }
      if (!promoRow.is_active) {
        return jsonResponse({ error: `Promo code "${promoRow.code}" is currently inactive.` }, 400);
      }
      if (promoRow.expires_at && new Date(promoRow.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ error: `Promo code "${promoRow.code}" has expired.` }, 400);
      }
      if (promoRow.max_uses !== null && Number(promoRow.used_count) >= Number(promoRow.max_uses)) {
        return jsonResponse({ error: `Promo code "${promoRow.code}" has reached its usage limit.` }, 400);
      }

      if (promoRow.discount_type === "percent") {
        discountAmount = Math.round((baseAmount * Math.min(100, Number(promoRow.discount_value))) / 100 * 100) / 100;
      } else {
        discountAmount = Math.min(baseAmount, Number(promoRow.discount_value));
      }

      finalAmount = Math.max(1, Number((baseAmount - discountAmount).toFixed(2)));
      discountAmount = Number((baseAmount - finalAmount).toFixed(2));
      appliedPromoCode = promoRow.code;
    } else if (store.referred_by_partner_id && Number(settings.referral_buyer_discount_pct || 0) > 0) {
      const { count: priorPaidCount } = await admin
        .from("saas_payments")
        .select("id", { count: "exact", head: true })
        .eq("store_id", store.id)
        .eq("status", "success");
      if ((priorPaidCount || 0) === 0) {
        const refPct = Math.min(100, Number(settings.referral_buyer_discount_pct || 0));
        discountAmount = Math.round(((baseAmount * refPct) / 100) * 100) / 100;
        finalAmount = Math.max(1, Number((baseAmount - discountAmount).toFixed(2)));
        discountAmount = Number((baseAmount - finalAmount).toFixed(2));
      }
    }

    const orderAmount = Number(Math.max(1, finalAmount).toFixed(2));
    const dbPlanName = sanitizeDbPlanName(store.plan_name);
    const dbBillingCycle = sanitizeDbBillingCycle(requestedCycle);

    const orderId = `SAAS_${store.id}_${Date.now().toString(36)}`;
    const originUrl = String(body.origin || req.headers.get("origin") || "http://localhost:5173").replace(/\/+$/, "");
    const notifyUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/verify-saas-renewal-webhook`;

    const cleanPhone = String(store.phone || "").replace(/\D/g, "").slice(-10);
    const customerPhone = cleanPhone.length === 10 ? cleanPhone : "9999999999";
    const customerName = String(store.shop_name || store.owner_name || "Store Owner").trim().slice(0, 100);

    const cfRes = await fetch(cashfreeOrdersUrl, {
      method: "POST",
      headers: {
        "x-client-id": cashfreeAppId,
        "x-client-secret": cashfreeSecretKey,
        "x-api-version": "2023-08-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: orderAmount,
        order_currency: "INR",
        customer_details: {
          customer_id: store.id,
          customer_phone: customerPhone,
          customer_name: customerName,
        },
        order_tags: {
          store_id: store.id,
          billing_cycle: requestedCycle,
          plan_name: dbPlanName,
          days_to_add: String(daysToAdd),
          ...(appliedPromoCode ? { promo_code: appliedPromoCode, discount_amount: String(discountAmount) } : {}),
        },
        order_meta: {
          return_url: `${originUrl}/?cf_order_id={order_id}`,
          notify_url: notifyUrl,
        },
      }),
    });

    const cfData = (await cfRes.json().catch(() => ({}))) as Record<string, any>;
    if (!cfRes.ok || !cfData?.payment_session_id) {
      return jsonResponse(
        {
          error: cfData?.message || "Cashfree refused order creation. Check Cashfree Mode & Keys in Admin Panel.",
          details: cfData,
        },
        400
      );
    }

    const { data: paymentRow, error: payInsErr } = await admin
      .from("saas_payments")
      .insert({
        store_id: store.id,
        amount: orderAmount,
        plan_name: dbPlanName,
        billing_cycle: dbBillingCycle,
        gateway_order_id: orderId,
        status: "pending",
        days_added: daysToAdd,
        payment_method: "cashfree",
        applied_promo_code: appliedPromoCode,
        discount_amount: discountAmount,
        notes: appliedPromoCode
          ? `Cashfree ${isLive ? "live" : "sandbox"} order (${requestedCycle}, Promo: ${appliedPromoCode}, Saved ₹${discountAmount})`
          : `Cashfree ${isLive ? "live" : "sandbox"} order initiated (${requestedCycle})`,
      })
      .select("id")
      .single();

    if (payInsErr) {
      console.error("Failed to create pending saas_payments row:", payInsErr);
    }

    return jsonResponse(
      {
        ok: true,
        order_id: orderId,
        payment_session_id: cfData.payment_session_id,
        cf_order_id: cfData.cf_order_id,
        amount: orderAmount,
        base_amount: baseAmount,
        discount_amount: discountAmount,
        promo_code: appliedPromoCode,
        currency: "INR",
        billing_cycle: requestedCycle,
        days_to_add: daysToAdd,
        gateway_mode: isLive ? "production" : "sandbox",
        payment_id: paymentRow?.id || null,
      },
      200
    );
  } catch (err: unknown) {
    console.error("create-saas-cashfree-order error:", err);
    return jsonResponse({ error: (err as Error).message || "Internal server error" }, 500);
  }
});
