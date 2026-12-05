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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = String(body.name || "").trim();
    const rawPhone = String(body.phone || "").replace(/\D/g, "").slice(-10);
    const emailInput = String(body.email || "").trim().toLowerCase();
    const upiId = String(body.upi_id || "").trim() || null;
    const password = String(body.password || "");
    const customRefCode = String(body.referral_code || "")
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "")
      .trim();

    if (!name) {
      return jsonResponse({ error: "Full name is required" }, 400);
    }
    if (!/^\d{10}$/.test(rawPhone)) {
      return jsonResponse({ error: "Valid 10-digit mobile number is required" }, 400);
    }
    if (password.length < 6) {
      return jsonResponse({ error: "Password must be at least 6 characters long" }, 400);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Check existing partner with phone or referral code
    const { data: dupPhone } = await admin
      .from("partners")
      .select("id")
      .eq("phone", rawPhone)
      .maybeSingle();

    if (dupPhone) {
      return jsonResponse({ error: "A partner account already exists with this mobile number." }, 409);
    }

    if (customRefCode) {
      const { data: dupCode } = await admin
        .from("partners")
        .select("id")
        .eq("referral_code", customRefCode)
        .maybeSingle();
      if (dupCode) {
        return jsonResponse({ error: `Referral code "${customRefCode}" is already taken.` }, 409);
      }
    }

    const authHandle = `${rawPhone}@partner.kirana.app`;
    const { data: authData, error: authErr } = await admin.auth.admin.createUser({
      email: authHandle,
      password,
      email_confirm: true,
      user_metadata: { name, phone: rawPhone, role: "partner" },
    });

    if (authErr || !authData?.user) {
      return jsonResponse({ error: authErr?.message || "Could not create partner login" }, 400);
    }

    const generatedCode =
      customRefCode ||
      `PARTNER${rawPhone.slice(-4)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const { data: partnerRow, error: insertErr } = await admin
      .from("partners")
      .insert({
        auth_user_id: authData.user.id,
        name,
        phone: rawPhone,
        email: emailInput || null,
        upi_id: upiId,
        referral_code: generatedCode,
        is_active: true,
      })
      .select("*")
      .single();

    if (insertErr) {
      await admin.auth.admin.deleteUser(authData.user.id).catch(() => {});
      return jsonResponse({ error: insertErr.message }, 400);
    }

    return jsonResponse({ ok: true, partner: partnerRow }, 200);
  } catch (err: unknown) {
    return jsonResponse({ error: (err as Error).message || "Internal server error" }, 500);
  }
});
