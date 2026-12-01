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
    const storeUserId = (body.storeUserId ?? body.staffId ?? "").toString().trim();
    const targetAuthUserId = (body.targetUserId ?? body.authUserId ?? "").toString().trim();

    if (!storeUserId && !targetAuthUserId) {
      return new Response(JSON.stringify({ error: "storeUserId or targetUserId is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Lookup target store_users row
    let query = admin.from("store_users").select("id, auth_user_id, store_id, name, phone, role");
    query = storeUserId ? query.eq("id", storeUserId) : query.eq("auth_user_id", targetAuthUserId);
    const { data: targetRow, error: targetErr } = await query.maybeSingle();

    if (targetErr) {
      return new Response(JSON.stringify({ error: targetErr.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check caller authorization: Super Admin OR Store Owner for the target staff's store
    const { data: adminRow } = await admin
      .from("platform_admins")
      .select("id, role, is_super_admin, is_active")
      .eq("auth_user_id", callerUid)
      .maybeSingle();

    const isSuperAdmin =
      !!adminRow &&
      adminRow.is_active !== false &&
      (adminRow.role === "super_admin" || adminRow.is_super_admin === true);

    let isStoreOwnerForTarget = false;
    let ownerStoreUserId: string | null = null;

    if (targetRow) {
      const { data: callerOwner } = await admin
        .from("store_users")
        .select("id, store_id, role, is_active")
        .eq("auth_user_id", callerUid)
        .eq("store_id", targetRow.store_id)
        .eq("role", "owner")
        .eq("is_active", true)
        .maybeSingle();

      if (callerOwner) {
        isStoreOwnerForTarget = true;
        ownerStoreUserId = callerOwner.id;
      }
    }

    if (!isSuperAdmin && !isStoreOwnerForTarget) {
      return new Response(JSON.stringify({ error: "Forbidden: Only Store Owner or Super Admin can delete this account" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (targetRow && targetRow.role === "owner" && !isSuperAdmin) {
      return new Response(JSON.stringify({ error: "Use Store Permanent Delete to remove the store owner" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const uidToDelete = targetRow?.auth_user_id || targetAuthUserId || null;

    if (targetRow) {
      await admin.from("staff_agency_permissions").delete().eq("staff_user_id", targetRow.id);
      await admin.from("staff_customer_permissions").delete().eq("staff_user_id", targetRow.id);
      const { error: delRowErr } = await admin.from("store_users").delete().eq("id", targetRow.id);
      if (delRowErr) {
        return new Response(JSON.stringify({ error: delRowErr.message }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await admin.from("audit_logs").insert({
        store_id: targetRow.store_id,
        actor_user_id: ownerStoreUserId,
        actor_id: callerUid,
        action: `Deleted account ${targetRow.name} (+91 ${targetRow.phone})`,
        entity_type: "store_user",
        entity_id: targetRow.id,
        old_value: targetRow,
      });
    }

    // Purge from Supabase auth.users if not linked to any other active store/admin
    let authDeleted = false;
    if (uidToDelete) {
      const [{ count: otherStores }, { count: adminCount }] = await Promise.all([
        admin.from("store_users").select("id", { count: "exact", head: true }).eq("auth_user_id", uidToDelete),
        admin.from("platform_admins").select("id", { count: "exact", head: true }).eq("auth_user_id", uidToDelete),
      ]);

      if ((otherStores ?? 0) === 0 && (adminCount ?? 0) === 0) {
        const { error: authDelErr } = await admin.auth.admin.deleteUser(uidToDelete);
        if (authDelErr && !authDelErr.message.toLowerCase().includes("not found")) {
          return new Response(JSON.stringify({ error: `Staff removed, but auth cleanup failed: ${authDelErr.message}` }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        authDeleted = true;
      }
    }

    return new Response(JSON.stringify({ ok: true, authDeleted }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
