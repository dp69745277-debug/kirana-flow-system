import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Apikey, Content-Type, X-Client-Info",
};
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Sign in to use Kiku." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Kiku is temporarily unavailable." }, 503);
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Your session expired. Sign in again." }, 401);

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const storeId = String(body?.store_id ?? "");
    const transcript = String(body?.transcript ?? "").trim().slice(0, 1200);
    const contextSummary = String(body?.context_summary ?? "").slice(0, 10000);
    if (!uuidPattern.test(storeId) || transcript.length < 2) return json({ error: "A store and voice command are required." }, 400);
    const { data: actor } = await admin.from("store_users").select("id,name,role,permissions")
      .eq("store_id", storeId).eq("auth_user_id", authData.user.id).eq("is_active", true).maybeSingle();
    if (!actor) return json({ error: "You are not an active member of this store." }, 403);
    if (actor.role !== "owner" && actor.permissions?.can_view_khata !== true) return json({ error: "Khata access is required to use Kiku." }, 403);
    const [{ data: store }, { data: settings }, { data: legacySecrets }, { data: customers }] = await Promise.all([
      admin.from("stores").select("id,shop_name,store_type,enabled_modules").eq("id", storeId).maybeSingle(),
      admin.from("platform_settings").select("gemini_api_key").not("gemini_api_key", "is", null).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("platform_secret_settings").select("gemini_api_key").eq("id", 1).maybeSingle(),
      admin.from("wholesale_customers").select("id,name,shop_name").eq("store_id", storeId).eq("is_active", true).limit(500),
    ]);
    if (!store) return json({ error: "Store not found." }, 404);
    if (store.enabled_modules?.kiku_voice === false) return json({ error: "Kiku Voice is disabled for this store." }, 403);
    const apiKey = settings?.gemini_api_key || legacySecrets?.gemini_api_key || Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return json({ error: "Kiku AI is not configured yet. Ask your platform administrator to add a Gemini key." }, 503);
    const customerContext = (customers ?? []).map((c) => ({ id: c.id, name: c.name, shop_name: c.shop_name }));
    const schema = {
      type: "OBJECT",
      properties: {
        intent: { type: "STRING", enum: ["khata_debit", "khata_credit", "business_answer", "unsupported"] },
        customer_id: { type: "STRING", nullable: true },
        amount: { type: "NUMBER", nullable: true },
        notes: { type: "STRING", nullable: true },
        answer: { type: "STRING" },
      },
      required: ["intent", "customer_id", "amount", "notes", "answer"],
    };
    const prompt = [
      "You are Kiku, a concise and careful Hindi, Marathi, Hinglish and English assistant for an Indian kirana/wholesale store.",
      "Interpret only the user's spoken request. Never claim an action was completed. The calling app must confirm and execute ledger actions.",
      "For a customer owing more money, return intent khata_debit. For money received/paid/jama, return khata_credit.",
      "Use only an exact customer id from the provided customer list. If the name is ambiguous or absent, return unsupported and ask a short clarification in the user's language.",
      "For questions about today's sales, low stock, account balances, or other live business facts, answer only from context_summary. If the fact is absent, say you cannot see that figure yet; never invent numbers.",
      "For app help/how-to questions, give short practical steps in the user's language.",
      `Store: ${store.shop_name} (${store.store_type}). Actor: ${String(body?.actor_name ?? actor.name).slice(0, 80)}. Mode: ${String(body?.mode ?? "voice").slice(0, 30)}.`,
      `Customers (IDs are trusted choices only): ${JSON.stringify(customerContext)}`,
      `Business context: ${contextSummary || "No current business statistics provided."}`,
      `Transcript: ${transcript}`,
    ].join("\n\n");

    let result: Record<string, unknown> | null = null;
    let lastStatus = 502;
    for (const model of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.15, maxOutputTokens: 500 } }),
      });
      lastStatus = response.status;
      if (!response.ok) continue;
      const payload = await response.json();
      const raw = payload?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      try { result = JSON.parse(raw); } catch { result = null; }
      if (result) break;
    }
    if (!result) return json({ error: lastStatus === 429 ? "Kiku is busy. Please try again shortly." : "Kiku could not understand that right now." }, 502);
    const intent = result.intent;
    if (intent === "khata_debit" || intent === "khata_credit") {
      const customer = customerContext.find((c) => c.id === result?.customer_id);
      const amount = Number(result.amount);
      if (!customer || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
        return json({ intent: "unsupported", answer: "Customer ya amount clear nahi hua. Kripya phir se bolein." });
      }
      return json({ intent, customer_id: customer.id, amount, notes: String(result.notes ?? "").slice(0, 500), answer: String(result.answer ?? "") });
    }
    return json({ intent: intent === "business_answer" ? intent : "unsupported", answer: String(result.answer ?? "Kripya thoda alag tarike se bolein.").slice(0, 1000) });
  } catch {
    return json({ error: "Kiku could not process the request. Please try again." }, 500);
  }
});
