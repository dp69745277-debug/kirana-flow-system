import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const SHEETS = new Set(["Inventory", "Orders", "Customer Ledger", "Suppliers", "Daily Summary", "Staff"]);

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return respond({ error: "Sign in to sync a business row." }, 401);
    const body = await req.json();
    const { storeId, sheet, headers, values, rowKey } = body ?? {};
    if (typeof storeId !== "string" || !/^[0-9a-f-]{36}$/i.test(storeId)) return respond({ error: "Invalid store." }, 400);
    if (!SHEETS.has(sheet) || !Array.isArray(headers) || !Array.isArray(values) || headers.length < 2 || headers.length > 40 || headers.length !== values.length) {
      return respond({ error: "Invalid sheet row." }, 400);
    }
    if (typeof rowKey !== "string" || !rowKey || rowKey.length > 200 || values[0] !== rowKey) return respond({ error: "Invalid row key." }, 400);
    if (headers.some((value: unknown) => typeof value !== "string" || value.length > 80)) return respond({ error: "Invalid sheet headers." }, 400);
    if (values.some((value: unknown) => !(value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))))) {
      return respond({ error: "Invalid sheet values." }, 400);
    }
    if (values.some((value: unknown) => typeof value === "string" && value.length > 5000)) return respond({ error: "A sheet cell is too long." }, 413);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData.user) return respond({ error: "Your session expired. Sign in again." }, 401);
    const { data: owner } = await admin.from("store_users").select("id")
      .eq("store_id", storeId).eq("auth_user_id", userData.user.id).eq("role", "owner").eq("is_active", true).maybeSingle();
    if (!owner) return respond({ error: "Only the active store owner can sync this sheet." }, 403);

    const [{ data: store, error: storeError }, { data: secret, error: secretError }] = await Promise.all([
      admin.from("stores").select("google_sheet_webhook_url").eq("id", storeId).maybeSingle(),
      admin.from("store_google_sheet_sync_secrets").select("sync_token").eq("store_id", storeId).maybeSingle(),
    ]);
    if (storeError || secretError) return respond({ error: "Google Sheets settings could not be loaded." }, 503);
    if (!store?.google_sheet_webhook_url || !secret?.sync_token) return respond({ ok: false, configured: false });
    const endpoint = new URL(store.google_sheet_webhook_url);
    if (endpoint.protocol !== "https:" || endpoint.hostname !== "script.google.com" || !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(endpoint.pathname)) {
      return respond({ error: "The saved Google Sheets URL is invalid. Reconnect it in Backup & Export." }, 400);
    }

    const payload = JSON.stringify({ token: secret.sync_token, sheet, headers, values, rowKey });
    const scriptResponse = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, redirect: "follow" });
    if (!scriptResponse.ok) return respond({ error: "Google Sheets could not accept this row." }, 502);
    let result: { ok?: boolean } | null = null;
    try { result = await scriptResponse.json(); } catch { /* Google Apps Script may return JSON with a text content type. */ }
    if (!result?.ok) return respond({ error: "Google Sheets did not confirm this row." }, 502);

    const { error: updateError } = await admin.from("stores").update({ google_sheet_last_synced_at: new Date().toISOString() }).eq("id", storeId);
    if (updateError) return respond({ error: "The row synced, but its status could not be updated." }, 503);
    return respond({ ok: true, synced_at: new Date().toISOString() });
  } catch {
    return respond({ error: "Google Sheets sync failed. Your saved business data is unaffected." }, 502);
  }
});
