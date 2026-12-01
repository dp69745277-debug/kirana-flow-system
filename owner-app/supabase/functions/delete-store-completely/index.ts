import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
    if (!token) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: callerAuth, error: callerErr } = await admin.auth.getUser(token);
    if (callerErr || !callerAuth?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const callerUid = callerAuth.user.id;
    const body = await req.json().catch(() => ({}));
    const storeId = (body.storeId ?? body.store_id ?? "").toString().trim();
    const confirmShopName = (body.confirmShopName ?? "").toString().trim();

    if (!storeId) {
      return new Response(JSON.stringify({ error: "storeId is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check caller privileges: Super Admin OR Store Owner of storeId
    const [{ data: adminRow }, { data: ownerRow }, { data: storeRow }] = await Promise.all([
      admin.from("platform_admins").select("id, role, is_super_admin, is_active").eq("auth_user_id", callerUid).maybeSingle(),
      admin
        .from("store_users")
        .select("id")
        .eq("auth_user_id", callerUid)
        .eq("store_id", storeId)
        .eq("role", "owner")
        .eq("is_active", true)
        .maybeSingle(),
      admin.from("stores").select("id, shop_name").eq("id", storeId).maybeSingle(),
    ]);

    if (!storeRow) {
      return new Response(JSON.stringify({ error: "Store not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const isSuperAdmin =
      !!adminRow &&
      adminRow.is_active !== false &&
      (adminRow.role === "super_admin" || adminRow.is_super_admin === true);

    if (!isSuperAdmin && !ownerRow) {
      return new Response(JSON.stringify({ error: "Forbidden: Only Store Owner or Super Admin can delete this store" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (confirmShopName && confirmShopName.toLowerCase() !== storeRow.shop_name.trim().toLowerCase()) {
      return new Response(JSON.stringify({ error: "Confirmation shop name did not match" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Execute database cascade cleanup + retrieve eligible auth_user_ids
    const { data: cascadeRes, error: cascadeErr } = await admin.rpc("delete_store_cascade", {
      p_store_id: storeId,
    });

    if (cascadeErr) {
      return new Response(JSON.stringify({ error: cascadeErr.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authUserIds: string[] = Array.isArray(cascadeRes?.auth_user_ids)
      ? cascadeRes.auth_user_ids
      : [];

    const deletedAuthIds: string[] = [];
    for (const uid of authUserIds) {
      const { error: delAuthErr } = await admin.auth.admin.deleteUser(uid);
      if (!delAuthErr) {
        deletedAuthIds.push(uid);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        store_id: storeId,
        shop_name: storeRow.shop_name,
        deleted_auth_users: deletedAuthIds.length,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
