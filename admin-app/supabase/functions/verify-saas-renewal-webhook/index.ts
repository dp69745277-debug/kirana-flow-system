import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey, X-Razorpay-Signature, X-Gateway-Signature, x-webhook-signature, x-webhook-timestamp, x-webhook-version",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function computeHmacSha256Base64(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  const bytes = new Uint8Array(signatureBuffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizePlanName(raw?: unknown): "trial" | "basic" | "pro" | "enterprise" {
  const clean = String(raw || "").toLowerCase().trim();
  if (clean === "trial" || clean === "basic" || clean === "pro" || clean === "enterprise") {
    return clean;
  }
  return "pro";
}

function sanitizeBillingCycle(raw?: unknown): "monthly" | "quarterly" | "yearly" {
  const clean = String(raw || "").toLowerCase().trim();
  if (clean === "monthly" || clean === "quarterly" || clean === "yearly") {
    return clean;
  }
  return "monthly";
}

function defaultDaysForCycle(cycle: "monthly" | "quarterly" | "yearly"): number {
  if (cycle === "yearly") return 365;
  if (cycle === "quarterly") return 90;
  return 30;
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

function parseStoreIdFromOrderId(orderId: string): string {
  const hyphenated = orderId.match(/^SAAS_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_/i);
  if (hyphenated) return hyphenated[1];

  const compact = orderId.match(/^SAAS_([0-9a-f]{32})_/i);
  if (compact) {
    const h = compact[1].toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return "";
}

function computeExtendedExpiry(
  store: { trial_ends_at?: string | null; subscription_ends_at?: string | null } | null,
  daysToAdd: number
): string {
  const nowMs = Date.now();
  const trialMs = store?.trial_ends_at ? new Date(store.trial_ends_at).getTime() : 0;
  const subMs = store?.subscription_ends_at ? new Date(store.subscription_ends_at).getTime() : 0;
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
  store: Record<string, any> | null,
  saasPaymentId: string,
  orderAmount: number
): Promise<void> {
  try {
    if (!store?.id || !saasPaymentId) return;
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

    if (!partnerId) return;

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

const STORE_SELECT =
  "id, shop_name, phone, store_code, custom_plan_price, plan_name, billing_cycle, subscription_status, is_active, subscription_ends_at, trial_ends_at, referred_by_partner_id, referral_code_used";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method === "GET" || req.method === "HEAD") {
    return jsonResponse({ ok: true, status: "ready" }, 200);
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const rawBody = await req.text();
    let payload: Record<string, any> = {};
    if (rawBody.trim()) {
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: "Invalid JSON payload" }, 400);
      }
    }

    console.log("verify-saas-renewal-webhook payload:", payload);

    const cfSignature = req.headers.get("x-webhook-signature")?.trim() || "";
    const cfTimestamp = req.headers.get("x-webhook-timestamp")?.trim() || "";
    const eventType = String(payload?.type || payload?.event || "").toUpperCase();

    const dataObj = (payload?.data && typeof payload.data === "object" ? payload.data : {}) as Record<string, any>;
    const linkId = String(dataObj.link_id || payload?.link_id || "").trim();
    const cfOrderObj = (dataObj.order && typeof dataObj.order === "object" ? dataObj.order : {}) as Record<string, any>;
    const cfPaymentObj = (dataObj.payment && typeof dataObj.payment === "object" ? dataObj.payment : {}) as Record<string, any>;
    const cfCustomerObj = (dataObj.customer_details && typeof dataObj.customer_details === "object"
      ? dataObj.customer_details
      : {}) as Record<string, any>;

    const rawCfOrderId = String(cfOrderObj.order_id || payload?.order_id || "").trim();

    const isCashfree = Boolean(
      cfSignature ||
        cfTimestamp ||
        eventType === "PAYMENT_LINK_EVENT" ||
        eventType === "PAYMENT_SUCCESS_WEBHOOK" ||
        eventType === "PAYMENT_FAILED_WEBHOOK" ||
        eventType === "PAYMENT_USER_DROPPED_WEBHOOK" ||
        eventType.startsWith("PAYMENT_") ||
        linkId ||
        rawCfOrderId.startsWith("CFPay_") ||
        cfOrderObj.order_status ||
        cfPaymentObj.cf_payment_id
    );

    let gatewayOrderId = "";
    let utr = "";
    let isSuccess = false;
    let isFailure = false;
    let paidAmount = 0;
    let paymentMethod = "gateway";
    let meta: Record<string, any> = {};
    const customerPhone = String(cfCustomerObj.customer_phone || "").replace(/\D/g, "").slice(-10);

    // 1. Cashfree Payment Links & PG Order Webhooks
    if (isCashfree) {
      paymentMethod = "cashfree";
      gatewayOrderId = rawCfOrderId || linkId;

      if (eventType === "PAYMENT_LINK_EVENT" || linkId) {
        const linkStatus = String(
          dataObj.link_status || cfOrderObj.transaction_status || cfOrderObj.order_status || payload?.status || ""
        ).toUpperCase();
        isSuccess = linkStatus === "PAID" || linkStatus === "SUCCESS" || linkStatus === "CAPTURED";
        isFailure = linkStatus === "FAILED" || linkStatus === "CANCELLED" || linkStatus === "EXPIRED";
        utr = String(
          cfOrderObj.transaction_id || cfPaymentObj.bank_reference || cfPaymentObj.cf_payment_id || dataObj.cf_link_id || ""
        ).trim();
        paidAmount = Number(dataObj.link_amount_paid || cfOrderObj.transaction_amount || dataObj.link_amount || 0);
        meta = (dataObj.link_notes || cfOrderObj.order_tags || payload?.notes || {}) as Record<string, any>;
      } else {
        const payStatus = String(cfPaymentObj.payment_status || "").toUpperCase();
        const orderStatus = String(cfOrderObj.order_status || "").toUpperCase();
        isSuccess = eventType === "PAYMENT_SUCCESS_WEBHOOK" || payStatus === "SUCCESS" || orderStatus === "PAID";
        isFailure =
          eventType === "PAYMENT_FAILED_WEBHOOK" ||
          eventType === "PAYMENT_USER_DROPPED_WEBHOOK" ||
          payStatus === "FAILED" ||
          payStatus === "USER_DROPPED";
        utr = String(cfPaymentObj.bank_reference || cfPaymentObj.cf_payment_id || "").trim();
        paidAmount = Number(cfPaymentObj.payment_amount || cfOrderObj.order_amount || 0);
        meta = (cfOrderObj.order_tags || cfPaymentObj.payment_notes || payload?.notes || {}) as Record<string, any>;
      }
    }
    // 2. Razorpay webhook format
    else if (payload.event === "payment.captured" || payload.event === "order.paid") {
      paymentMethod = "razorpay";
      const payment = payload.payload?.payment?.entity;
      const order = payload.payload?.order?.entity;
      gatewayOrderId = order?.id || payment?.order_id || "";
      utr = payment?.acquirer_data?.rrn || payment?.acquirer_data?.upi_transaction_id || payment?.id || "";
      paidAmount = Number(payment?.amount || order?.amount || 0) / 100;
      meta = (order?.notes || payment?.notes || {}) as Record<string, any>;
      isSuccess = true;
    }
    // 3. Custom UPI / Direct format
    else if (payload.gateway_order_id || payload.order_id) {
      paymentMethod = "custom_upi";
      gatewayOrderId = String(payload.gateway_order_id || payload.order_id).trim();
      utr = String(payload.utr || payload.rrn || payload.bank_ref_num || payload.txn_id || "").trim();
      const statusStr = String(payload.status || "").toLowerCase();
      isSuccess = statusStr === "success" || statusStr === "paid" || statusStr === "captured" || payload.success === true;
      isFailure = statusStr === "failed" || statusStr === "cancelled";
      paidAmount = Number(payload.amount || 0);
      meta = (payload.notes || {}) as Record<string, any>;
    }
    // 4. Fallback direct payment_id parameter
    else if (payload.payment_id) {
      const { data: p } = await admin
        .from("saas_payments")
        .select("*")
        .eq("id", payload.payment_id)
        .maybeSingle();
      if (p) {
        gatewayOrderId = p.gateway_order_id || "";
        utr = payload.utr || `UTR${Date.now()}`;
        isSuccess = true;
      }
    }

    // Explicit Cashfree / Dashboard Test Ping check
    const isExplicitDummyTest =
      payload?.test === true ||
      !rawBody.trim() ||
      Object.keys(payload).length === 0 ||
      linkId === "payment_ps11" ||
      rawCfOrderId.startsWith("CFPay_payment_ps11") ||
      rawCfOrderId.startsWith("order_test_") ||
      eventType === "TEST_WEBHOOK";

    if (isExplicitDummyTest) {
      return jsonResponse({ ok: true, test: true }, 200);
    }

    // Lookup existing payment row by order_id / link_id
    const candidateOrderIds = Array.from(new Set([gatewayOrderId, rawCfOrderId, linkId].filter(Boolean)));

    let existingPayment: Record<string, any> | null = null;
    if (candidateOrderIds.length > 0) {
      const { data: pRow } = await admin
        .from("saas_payments")
        .select("*")
        .in("gateway_order_id", candidateOrderIds)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      existingPayment = pRow;
    }

    // Extract store_id from existing payment, order_tags/link_notes, order_id (SAAS_{store_id}_...), or store_code
    let matchedStore: Record<string, any> | null = null;
    const parsedFromOrderId = parseStoreIdFromOrderId(gatewayOrderId) || parseStoreIdFromOrderId(rawCfOrderId);
    const targetStoreIdHint = String(meta?.store_id || payload?.store_id || parsedFromOrderId || "").trim();
    const targetStoreCodeHint = String(meta?.store_code || payload?.store_code || "").trim();

    if (existingPayment?.store_id) {
      const { data: sRow } = await admin
        .from("stores")
        .select(STORE_SELECT)
        .eq("id", existingPayment.store_id)
        .maybeSingle();
      matchedStore = sRow;
    } else if (targetStoreIdHint && isUuid(targetStoreIdHint)) {
      const { data: sRow } = await admin
        .from("stores")
        .select(STORE_SELECT)
        .eq("id", targetStoreIdHint)
        .maybeSingle();
      matchedStore = sRow;
    } else if (targetStoreCodeHint) {
      const { data: sRow } = await admin
        .from("stores")
        .select(STORE_SELECT)
        .eq("store_code", targetStoreCodeHint)
        .maybeSingle();
      matchedStore = sRow;
    }

    const { data: settings } = await admin
      .from("platform_settings")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Cashfree Test / Unlinked Webhook check when no matching payment or store exists
    if (
      isCashfree &&
      !existingPayment &&
      !matchedStore &&
      (eventType === "PAYMENT_LINK_EVENT" || rawCfOrderId.startsWith("CFPay_") || linkId !== "" || (!cfSignature && !cfTimestamp))
    ) {
      return jsonResponse({ ok: true, test: true }, 200);
    }

    // Verify Cashfree HMAC-SHA256 signature for live events
    if (isCashfree) {
      const candidateSecrets = Array.from(
        new Set(
          [
            settings?.gateway_webhook_secret,
            settings?.webhook_secret,
            settings?.cashfree_secret_key,
            settings?.gateway_api_secret,
            Deno.env.get("CASHFREE_WEBHOOK_SECRET"),
          ]
            .map((s) => String(s || "").trim())
            .filter(Boolean)
        )
      );

      if (!cfSignature || !cfTimestamp) {
        return jsonResponse({ error: "Missing Cashfree webhook signature headers" }, 401);
      }
      if (candidateSecrets.length === 0) {
        return jsonResponse({ error: "Cashfree webhook secret not configured in platform_settings" }, 401);
      }

      const signedPayload = `${cfTimestamp}${rawBody}`;
      let verifiedSig = false;
      for (const secret of candidateSecrets) {
        const expected = await computeHmacSha256Base64(secret, signedPayload);
        if (timingSafeEqual(cfSignature, expected)) {
          verifiedSig = true;
          break;
        }
      }

      if (!verifiedSig) {
        console.warn("Cashfree signature mismatch for order:", gatewayOrderId);
        return jsonResponse({ error: "Invalid Cashfree webhook signature" }, 401);
      }

      if (!existingPayment && !matchedStore && customerPhone.length === 10) {
        const { data: phoneMatches } = await admin
          .from("stores")
          .select(STORE_SELECT)
          .in("phone", [customerPhone, `91${customerPhone}`, `+91${customerPhone}`])
          .limit(2);
        if (phoneMatches && phoneMatches.length === 1) {
          matchedStore = phoneMatches[0];
        }
      }

      if (!existingPayment && !matchedStore) {
        return jsonResponse({ ok: true, test: true }, 200);
      }
    }

    if (!gatewayOrderId && !matchedStore) {
      return jsonResponse({ error: "Missing gateway order identifier" }, 400);
    }

    if (!existingPayment && !matchedStore) {
      return jsonResponse({ error: `SaaS Payment not found for order: ${gatewayOrderId}` }, 404);
    }

    // Idempotent duplicate check (never double-extend expiry, but ensure store unlock & partner commission exist)
    if (existingPayment?.status === "success") {
      if (matchedStore) {
        const payCycle = sanitizeBillingCycle(existingPayment.billing_cycle || matchedStore.billing_cycle);
        const payDays = Number(existingPayment.days_added || defaultDaysForCycle(payCycle)) || 30;
        const payPlan = sanitizePlanName(existingPayment.plan_name || matchedStore.plan_name);
        const payAmt = Number(existingPayment.amount || paidAmount || matchedStore.custom_plan_price || 499) || 499;

        const currentSubEndMs = matchedStore.subscription_ends_at
          ? new Date(matchedStore.subscription_ends_at).getTime()
          : 0;
        const needsExpiryFix =
          String(matchedStore.subscription_status || "").toLowerCase() !== "active" ||
          !matchedStore.is_active ||
          !matchedStore.subscription_ends_at ||
          currentSubEndMs <= Date.now();

        if (needsExpiryFix) {
          const repairedExpiry = computeExtendedExpiry(matchedStore, payDays);
          await admin
            .from("stores")
            .update({
              is_active: true,
              subscription_status: "active",
              plan_name: payPlan,
              billing_cycle: payCycle,
              subscription_ends_at: repairedExpiry,
            })
            .eq("id", matchedStore.id);
        }

        await creditPartnerCommission(admin, settings, matchedStore, String(existingPayment.id), payAmt);
      }

      return jsonResponse(
        {
          ok: true,
          message: "Payment already verified and store activated",
          utr: existingPayment.utr_number,
        },
        200
      );
    }

    if (!existingPayment && utr) {
      const { data: dupByUtr } = await admin
        .from("saas_payments")
        .select("id, utr_number, amount")
        .eq("status", "success")
        .eq("utr_number", utr)
        .limit(1)
        .maybeSingle();
      if (dupByUtr) {
        if (matchedStore) {
          await creditPartnerCommission(
            admin,
            settings,
            matchedStore,
            String(dupByUtr.id),
            Number(dupByUtr.amount || paidAmount || 499)
          );
        }
        return jsonResponse(
          {
            ok: true,
            message: "Payment already verified and store activated",
            utr: dupByUtr.utr_number,
          },
          200
        );
      }
    }

    if (!isSuccess) {
      if (existingPayment && isFailure) {
        await admin.from("saas_payments").update({ status: "failed" }).eq("id", existingPayment.id);
      }
      return jsonResponse({ ok: true, status: isFailure ? "failed" : "ignored" }, 200);
    }

    const storeId = existingPayment?.store_id || matchedStore?.id;
    if (!storeId) {
      return jsonResponse({ error: "Unable to resolve store for verified payment" }, 404);
    }

    if (!matchedStore) {
      const { data: sRow } = await admin
        .from("stores")
        .select(STORE_SELECT)
        .eq("id", storeId)
        .maybeSingle();
      matchedStore = sRow;
    }

    const finalPlanName = sanitizePlanName(existingPayment?.plan_name || meta?.plan_name || matchedStore?.plan_name);
    const finalBillingCycle = sanitizeBillingCycle(
      existingPayment?.billing_cycle || meta?.billing_cycle || matchedStore?.billing_cycle
    );
    const daysToAdd =
      Number(
        existingPayment?.days_added ||
          meta?.days_to_add ||
          meta?.days_added ||
          defaultDaysForCycle(finalBillingCycle)
      ) || 30;
    const finalAmount =
      Number(
        existingPayment?.amount ||
          paidAmount ||
          matchedStore?.custom_plan_price ||
          settings?.default_monthly_price ||
          499
      ) || 499;
    const finalUtr = utr || `UTR${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const appliedPromo = String(existingPayment?.applied_promo_code || meta?.promo_code || "").trim().toUpperCase() || null;
    const discountAmt = Number(existingPayment?.discount_amount || meta?.discount_amount || 0) || 0;
    const nowIso = new Date().toISOString();

    let paymentRecordId = existingPayment?.id ? String(existingPayment.id) : "";

    if (existingPayment) {
      const { error: updErr } = await admin
        .from("saas_payments")
        .update({
          status: "success",
          utr_number: finalUtr,
          verified_at: nowIso,
          plan_name: finalPlanName,
          billing_cycle: finalBillingCycle,
          days_added: daysToAdd,
          ...(paidAmount > 0 && !existingPayment.amount ? { amount: paidAmount } : {}),
        })
        .eq("id", existingPayment.id);
      if (updErr) throw updErr;
    } else {
      const { data: insertedPay, error: insErr } = await admin
        .from("saas_payments")
        .insert({
          store_id: storeId,
          amount: finalAmount,
          plan_name: finalPlanName,
          billing_cycle: finalBillingCycle,
          gateway_order_id: gatewayOrderId || finalUtr,
          utr_number: finalUtr,
          status: "success",
          days_added: daysToAdd,
          payment_method: paymentMethod,
          applied_promo_code: appliedPromo,
          discount_amount: discountAmt,
          notes: appliedPromo
            ? `Verified via Cashfree webhook (${eventType || "PAYMENT_SUCCESS"}, Promo: ${appliedPromo})`
            : `Verified via Cashfree webhook (${eventType || "PAYMENT_SUCCESS"})`,
          verified_at: nowIso,
        })
        .select("id")
        .single();
      if (insErr) throw insErr;
      paymentRecordId = insertedPay?.id ? String(insertedPay.id) : gatewayOrderId || finalUtr;
    }

    if (appliedPromo) {
      await admin.rpc("increment_promo_code_usage", { p_code: appliedPromo });
    }

    const newSubscriptionEndsAt = computeExtendedExpiry(matchedStore, daysToAdd);

    const { error: storeUpdErr } = await admin
      .from("stores")
      .update({
        is_active: true,
        subscription_status: "active",
        plan_name: finalPlanName,
        billing_cycle: finalBillingCycle,
        subscription_ends_at: newSubscriptionEndsAt,
      })
      .eq("id", storeId);

    if (storeUpdErr) throw storeUpdErr;

    // Auto-credit partner commission idempotently if store joined via referral
    await creditPartnerCommission(admin, settings, matchedStore, paymentRecordId, finalAmount);

    return jsonResponse(
      {
        ok: true,
        message: "Store subscription activated and renewed successfully",
        store_id: storeId,
        billing_cycle: finalBillingCycle,
        new_expiry: newSubscriptionEndsAt,
        utr: finalUtr,
      },
      200
    );
  } catch (err: unknown) {
    console.error("verify-saas-renewal-webhook error:", err);
    return jsonResponse({ error: (err as Error).message || "Internal server error" }, 500);
  }
});
