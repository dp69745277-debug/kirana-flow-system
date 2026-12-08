import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function extractJsonText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const parts = (value as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
    .candidates?.[0]?.content?.parts ?? [];
  return parts.map((part) => part.text ?? "").join("").trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return respond({ error: "Sign in as the store owner to scan a purchase bill." }, 401);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData.user) return respond({ error: "Your session expired. Sign in again." }, 401);

    const form = await req.formData();
    const storeId = String(form.get("storeId") ?? "");
    const file = form.get("file");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(storeId)) {
      return respond({ error: "Choose a valid store before scanning." }, 400);
    }
    if (!(file instanceof File)) return respond({ error: "Choose an invoice image or PDF first." }, 400);
    if (file.size <= 0 || file.size > 8 * 1024 * 1024) return respond({ error: "Choose an invoice file under 8 MB." }, 413);
    const allowedTypes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
    if (!allowedTypes.has(file.type)) return respond({ error: "Supported files are PDF, JPG, PNG and WebP." }, 415);

    const { data: owner } = await admin.from("store_users")
      .select("id")
      .eq("store_id", storeId)
      .eq("auth_user_id", userData.user.id)
      .eq("role", "owner")
      .eq("is_active", true)
      .maybeSingle();
    if (!owner) return respond({ error: "Only the active store owner can scan purchase bills." }, 403);

    let apiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
    if (!apiKey) {
      const { data: settings, error: settingsError } = await admin.from("platform_secret_settings")
        .select("gemini_api_key")
        .not("gemini_api_key", "is", null)
        .eq("id", 1)
        .maybeSingle();
      if (settingsError) return respond({ error: "Scanner settings could not be loaded. Please retry shortly." }, 503);
      apiKey = settings?.gemini_api_key ?? "";
    }
    if (!apiKey) return respond({ error: "AI bill scanning is not configured yet. Ask your platform administrator to add the Gemini API key in Admin → System & Brand." }, 503);

    const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash";
    const modelUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const geminiResponse = await fetch(modelUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: "Read this Indian distributor purchase invoice. Return only JSON with keys supplierName (string or empty), invoiceNumber (string or empty), and items (array). Each item must have name (string), quantity (number), unit (short string such as Kg, Pcs, Bag, Box, Ltr), rate (unit rate before GST as a number), and gstPercent (number 0-100). Do not invent unreadable values. Include every legible product line, maximum 100. Ignore totals and tax summary rows." },
            { inline_data: { mime_type: file.type, data: bytesToBase64(new Uint8Array(await file.arrayBuffer())) } },
          ],
        }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }),
    });
    if (!geminiResponse.ok) {
      // Keep provider diagnostics and invoice contents out of client-visible logs.
      return respond({ error: geminiResponse.status === 429 ? "The scanner is busy. Wait a moment and retry." : "The invoice could not be read. Try a clearer photo or PDF." }, 502);
    }

    const answer = extractJsonText(await geminiResponse.json());
    let parsed: unknown;
    try { parsed = JSON.parse(answer); } catch { return respond({ error: "The invoice scan returned an unreadable result. Try a clearer image." }, 422); }
    if (!parsed || typeof parsed !== "object") return respond({ error: "The invoice could not be read. Try a clearer image." }, 422);
    const data = parsed as { supplierName?: unknown; invoiceNumber?: unknown; items?: unknown };
    const items = Array.isArray(data.items) ? data.items.slice(0, 100).map((raw) => {
      const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      return {
        name: String(item.name ?? "").trim().slice(0, 180),
        quantity: Number(item.quantity),
        unit: String(item.unit ?? "Pcs").trim().slice(0, 24) || "Pcs",
        rate: Number(item.rate),
        gstPercent: Number(item.gstPercent ?? 0),
      };
    }).filter((item) => item.name && Number.isFinite(item.quantity) && item.quantity > 0 && Number.isFinite(item.rate) && item.rate >= 0 && Number.isFinite(item.gstPercent) && item.gstPercent >= 0 && item.gstPercent <= 100) : [];
    if (items.length === 0) return respond({ error: "No valid product lines were found. Try a clearer photo, or enter the items manually." }, 422);

    return respond({
      supplierName: String(data.supplierName ?? "").trim().slice(0, 200),
      invoiceNumber: String(data.invoiceNumber ?? "").trim().slice(0, 120),
      items,
    });
  } catch {
    return respond({ error: "The invoice scan failed. Please try again." }, 500);
  }
});
