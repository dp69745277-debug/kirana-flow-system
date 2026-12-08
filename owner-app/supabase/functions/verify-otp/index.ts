import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

type OtpPurpose = "login" | "signup" | "reset_password";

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

function extractTargetKey(rawPhone?: unknown, rawEmail?: unknown): string | null {
  const rawPhoneStr = String(rawPhone ?? "").trim();
  const rawEmailStr = String(rawEmail ?? "").trim().toLowerCase();

  const email = rawEmailStr || (rawPhoneStr.includes("@") ? rawPhoneStr.toLowerCase() : "");
  const phoneDigitsAll = rawPhoneStr.includes("@") ? "" : rawPhoneStr.replace(/\D/g, "");
  const phone10 = phoneDigitsAll.length >= 10 ? phoneDigitsAll.slice(-10) : "";

  if (phone10.length === 10) {
    return phone10;
  }

  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const derivedMatch = email.match(/^(\d{10})@(?:partner\.)?kirana\.app$/i);
    if (derivedMatch) {
      return derivedMatch[1];
    }
    return email;
  }

  return null;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ verified: false, valid: false, error: "Method not allowed" }, 405);
  }

  try {
    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ verified: false, valid: false, error: "Invalid JSON request body" }, 400);
    }

    const purpose = normalizePurpose(body.purpose);
    if (!purpose) {
      return jsonResponse({ verified: false, valid: false, error: "Invalid OTP purpose." }, 400);
    }

    const targetKey = extractTargetKey(body.phone, body.email);
    const otp = String(body.otp ?? body.code ?? "").trim();

    if (!targetKey || !otp) {
      return jsonResponse(
        {
          verified: false,
          valid: false,
          message: "Phone/email and 6-digit OTP are required.",
        },
        400
      );
    }
    if (!/^\d{6}$/.test(otp)) {
      return jsonResponse({ verified: false, valid: false, error: "OTP must be exactly 6 digits." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey);

    const { data: row, error: fetchErr } = await admin
      .from("otp_verifications")
      .select("id, otp_hash, attempts, verified, expires_at")
      .eq("phone", targetKey)
      .eq("purpose", purpose)
      .eq("verified", false)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (fetchErr) {
      console.error("otp_verifications lookup error:", fetchErr.message);
      return jsonResponse({ verified: false, valid: false, error: "OTP verification lookup failed." }, 500);
    }

    if (!row) {
      return jsonResponse({
        verified: false,
        valid: false,
        message: "No active OTP found for this account. Please request a new OTP.",
      });
    }

    const expiresMs = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      return jsonResponse({
        verified: false,
        valid: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    const currentAttempts = Number(row.attempts ?? 0);
    if (currentAttempts >= 5) {
      return jsonResponse({
        verified: false,
        valid: false,
        attempts_remaining: 0,
        message: "Too many incorrect attempts (5/5). Please request a new OTP.",
      });
    }

    const candidateHash = await sha256Hex(otp);
    const matched = timingSafeEqual(candidateHash, String(row.otp_hash || ""));

    if (!matched) {
      const nextAttempts = currentAttempts + 1;
      await admin
        .from("otp_verifications")
        .update({ attempts: nextAttempts })
        .eq("id", row.id);

      const remaining = Math.max(0, 5 - nextAttempts);
      return jsonResponse({
        verified: false,
        valid: false,
        attempts_remaining: remaining,
        message:
          remaining === 0
            ? "Maximum OTP attempts exceeded. Please request a new OTP."
            : `Invalid OTP. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
      });
    }

    const { error: verifyErr } = await admin
      .from("otp_verifications")
      .update({
        verified: true,
        ...(purpose === "signup" ? { expires_at: new Date(Date.now() + 30 * 60_000).toISOString() } : {}),
      })
      .eq("id", row.id);

    if (verifyErr) {
      console.error("otp_verifications update error:", verifyErr.message);
      return jsonResponse({ verified: false, valid: false, error: "Could not mark OTP verified." }, 500);
    }

    return jsonResponse({
      verified: true,
      valid: true,
      message: "OTP verified successfully",
    });
  } catch (err: unknown) {
    console.error("verify-otp unexpected error:", (err as Error).message);
    return jsonResponse(
      { verified: false, valid: false, error: (err as Error).message || "Internal server error" },
      500
    );
  }
});
