import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

type OtpPurpose = "login" | "signup" | "reset_password";
type OtpProvider = "dev" | "sms_gateway" | "whatsapp_cloud";

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizePurpose(raw?: unknown): OtpPurpose | null {
  const clean = String(raw ?? "login").toLowerCase().trim();
  if (clean === "" || clean === "login" || clean === "signin") return "login";
  if (clean === "signup" || clean === "register") return "signup";
  if (clean === "reset_password" || clean === "reset" || clean === "forgot") {
    return "reset_password";
  }
  return null;
}

function extractTarget(
  rawPhone?: unknown,
  rawEmail?: unknown
): { targetKey: string; smsPhone: string; email: string } | null {
  const rawPhoneStr = String(rawPhone ?? "").trim();
  const rawEmailStr = String(rawEmail ?? "").trim().toLowerCase();

  const email = rawEmailStr || (rawPhoneStr.includes("@") ? rawPhoneStr.toLowerCase() : "");
  const phoneDigitsAll = rawPhoneStr.includes("@") ? "" : rawPhoneStr.replace(/\D/g, "");
  const phone10 = phoneDigitsAll.length >= 10 ? phoneDigitsAll.slice(-10) : "";

  if (phone10.length === 10) {
    return { targetKey: phone10, smsPhone: phone10, email };
  }

  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const derivedMatch = email.match(/^(\d{10})@(?:partner\.)?kirana\.app$/i);
    if (derivedMatch) {
      return { targetKey: derivedMatch[1], smsPhone: derivedMatch[1], email };
    }
    return { targetKey: email, smsPhone: "", email };
  }

  return null;
}

function generateOtp6(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function resolvePhoneByEmail(
  admin: ReturnType<typeof createClient>,
  email: string
): Promise<string> {
  if (!email) return "";

  const cleanPhone = (val: unknown): string => {
    const digits = String(val ?? "").replace(/\D/g, "");
    return digits.length >= 10 ? digits.slice(-10) : "";
  };

  try {
    const { data: pa } = await admin
      .from("platform_admins")
      .select("phone")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();
    const p1 = cleanPhone(pa?.phone);
    if (p1) return p1;
  } catch {
    // ignore lookup error
  }

  try {
    const { data: partner } = await admin
      .from("partners")
      .select("phone")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();
    const p2 = cleanPhone(partner?.phone);
    if (p2) return p2;
  } catch {
    // ignore lookup error
  }

  return "";
}

async function dispatchWhatsAppCloudOtp(options: {
  endpointUrl: string;
  accessToken: string;
  phone10: string;
  otp: string;
  brandName: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { endpointUrl, accessToken, phone10, otp, brandName } = options;
  if (!endpointUrl || !accessToken) {
    return {
      ok: false,
      error: "WhatsApp Cloud API URL and Access Token are not configured in Admin Settings.",
    };
  }

  const whatsappOtpTemplate = (Deno.env.get("WHATSAPP_OTP_TEMPLATE") ?? "").trim();
  const normalizedTemplate = whatsappOtpTemplate.toLowerCase();
  const useDirectText =
    !whatsappOtpTemplate || normalizedTemplate === "text" || normalizedTemplate === "none";
  const langCode = Deno.env.get("WHATSAPP_OTP_LANG") || "en_US";

  const payload = useDirectText
    ? {
        messaging_product: "whatsapp",
        to: `91${phone10}`,
        type: "text",
        text: {
          body: `Your ${brandName} OTP is ${otp}. Valid for 5 minutes.`,
        },
      }
    : {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: `91${phone10}`,
        type: "template",
        template: {
          name: whatsappOtpTemplate,
          language: { code: langCode },
          components: [
            {
              type: "body",
              parameters: [{ type: "text", text: otp }],
            },
            {
              type: "button",
              sub_type: "url",
              index: "0",
              parameters: [{ type: "text", text: otp }],
            },
          ],
        },
      };

  const res = await fetch(endpointUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("WhatsApp Cloud API error:", res.status, errText.slice(0, 240));
    return {
      ok: false,
      error: useDirectText
        ? "WhatsApp Cloud API failed to deliver OTP. Check Meta endpoint URL, Access Token, and recipient number."
        : "WhatsApp Cloud API failed to deliver OTP. Check Meta endpoint URL, token, and approved template.",
    };
  }

  return { ok: true };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON request body" }, 400);
    }

    const purpose = normalizePurpose(body.purpose);
    if (!purpose) {
      return jsonResponse(
        { ok: false, error: "Invalid OTP purpose. Expected 'login', 'signup', or 'reset_password'." },
        400
      );
    }

    const target = extractTarget(body.phone, body.email);
    if (!target) {
      return jsonResponse(
        { ok: false, error: "Please provide a valid 10-digit mobile number or email." },
        400
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    // Opportunistic cleanup of expired rows older than 1 hour
    try {
      const cleanupCutoff = new Date(Date.now() - 3600_000).toISOString();
      await admin.from("otp_verifications").delete().lt("expires_at", cleanupCutoff);
    } catch {
      // non-fatal cleanup error
    }

    const { data: settings } = await admin
      .from("platform_settings")
      .select("app_name, brand_name, otp_provider, otp_gateway_url, otp_gateway_api_key")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const rawProvider = String(settings?.otp_provider || "dev").toLowerCase().trim();
    const provider: OtpProvider =
      rawProvider === "sms_gateway" || rawProvider === "whatsapp_cloud" ? rawProvider : "dev";

    // Basic anti-spam throttling (10-minute window)
    const windowStart = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count: recentCount } = await admin
      .from("otp_verifications")
      .select("id", { count: "exact", head: true })
      .eq("phone", target.targetKey)
      .gte("created_at", windowStart);

    const maxBurst = provider === "dev" ? 25 : 6;
    if ((recentCount ?? 0) >= maxBurst) {
      return jsonResponse(
        { ok: false, mode: provider, error: "Too many OTP requests. Please try again in a few minutes." },
        429
      );
    }

    const otp = generateOtp6();
    const otpHash = await sha256Hex(otp);
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

    const { data: insertedRow, error: insertErr } = await admin
      .from("otp_verifications")
      .insert({
        phone: target.targetKey,
        otp_hash: otpHash,
        purpose,
        attempts: 0,
        verified: false,
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (insertErr || !insertedRow?.id) {
      console.error("otp_verifications insert error:", insertErr?.message);
      return jsonResponse({ ok: false, error: "Could not initialize OTP session." }, 500);
    }

    const deleteCreatedOtp = async () => {
      try {
        await admin.from("otp_verifications").delete().eq("id", insertedRow.id);
      } catch {
        // ignore cleanup failure
      }
    };

    // 1. DEV MODE (In-App Testing)
    if (provider === "dev") {
      return jsonResponse({
        ok: true,
        mode: "dev",
        dev_otp: otp,
        expires_in: 300,
        message: `Dev Mode OTP generated for ${target.smsPhone ? `+91 ${target.smsPhone}` : target.targetKey}`,
      });
    }

    // Resolve mobile number if caller supplied only an email address
    const deliveryPhone =
      target.smsPhone || (target.email ? await resolvePhoneByEmail(admin, target.email) : "");

    if (!/^\d{10}$/.test(deliveryPhone)) {
      await deleteCreatedOtp();
      return jsonResponse(
        {
          ok: false,
          mode: provider,
          error: "A valid 10-digit mobile number is required for live OTP delivery.",
        },
        400
      );
    }

    const brandName =
      String(settings?.app_name || settings?.brand_name || "Business Kick").trim() || "Business Kick";
    const gatewayUrl = String(settings?.otp_gateway_url || "").trim();
    const gatewayApiKey = String(settings?.otp_gateway_api_key || "").trim();

    // 2. CUSTOM SMS GATEWAY (e.g. Free-OTP-Gateway)
    if (provider === "sms_gateway") {
      if (!gatewayUrl || !/^https?:\/\//i.test(gatewayUrl)) {
        await deleteCreatedOtp();
        return jsonResponse(
          {
            ok: false,
            mode: "sms_gateway",
            error: "SMS Gateway Endpoint URL is not configured in Admin Settings.",
          },
          500
        );
      }

      const smsMessage = `Your ${brandName} OTP is ${otp}. Valid for 5 minutes.`;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (gatewayApiKey) {
        headers["Authorization"] = `Bearer ${gatewayApiKey}`;
        headers["x-api-key"] = gatewayApiKey;
      }

      try {
        const gwRes = await fetch(gatewayUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            phone: deliveryPhone,
            message: smsMessage,
          }),
          signal: AbortSignal.timeout(12000),
        });

        if (!gwRes.ok) {
          const gwText = await gwRes.text().catch(() => "");
          console.error("SMS gateway rejected OTP request:", gwRes.status, gwText.slice(0, 240));
          await deleteCreatedOtp();
          return jsonResponse(
            {
              ok: false,
              mode: "sms_gateway",
              error: "SMS Gateway failed to send OTP. Please check gateway URL, API key, and phone bridge.",
            },
            502
          );
        }

        return jsonResponse({
          ok: true,
          mode: "sms_gateway",
          expires_in: 300,
          message: `OTP sent via SMS to +91 ${deliveryPhone}`,
        });
      } catch (gwErr: unknown) {
        console.error("SMS gateway network error:", (gwErr as Error).message);
        await deleteCreatedOtp();
        return jsonResponse(
          {
            ok: false,
            mode: "sms_gateway",
            error: "Could not reach SMS Gateway endpoint. Please verify the tunnel or gateway server is online.",
          },
          502
        );
      }
    }

    // 3. META WHATSAPP CLOUD API
    const waUrl = gatewayUrl || Deno.env.get("WHATSAPP_CLOUD_API_URL") || "";
    const waToken = gatewayApiKey || Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";

    const waResult = await dispatchWhatsAppCloudOtp({
      endpointUrl: waUrl,
      accessToken: waToken,
      phone10: deliveryPhone,
      otp,
      brandName,
    });

    if (!waResult.ok) {
      await deleteCreatedOtp();
      return jsonResponse(
        {
          ok: false,
          mode: "whatsapp_cloud",
          error: waResult.error || "WhatsApp Cloud API failed to deliver OTP.",
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      mode: "whatsapp_cloud",
      expires_in: 300,
      message: `OTP sent via WhatsApp to +91 ${deliveryPhone}`,
    });
  } catch (err: unknown) {
    console.error("send-otp unexpected error:", (err as Error).message);
    return jsonResponse({ ok: false, error: (err as Error).message || "Internal server error" }, 500);
  }
});
