import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method === "PATCH") {
    return handlePatch(req);
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json();
    const action = String(body.action ?? "signup").trim().toLowerCase();
    const phone = (body.phone ?? "").toString().replace(/\D/g, "");
    if (!phone) {
      return jsonResponse({ error: "Missing required field: phone", field: "phone" }, 400);
    }
    if (!/^\d{10}$/.test(phone)) {
      return jsonResponse({ error: "phone must be exactly 10 digits", field: "phone" }, 400);
    }
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    if (action === "otp_login") {
      const ownerUser = await findOwnerAuthUser(admin, phone);
      if (!ownerUser?.email) {
        return jsonResponse({ error: "No owner account is linked to this mobile number." }, 404);
      }

      const { data: consumed, error: consumeError } = await admin.rpc("consume_verified_otp", {
        p_phone: phone,
        p_purpose: "login",
      });
      if (consumeError || !consumed) {
        return jsonResponse({ error: consumeError?.message ?? "Please verify a fresh login OTP first." }, 401);
      }
      const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
        type: "magiclink",
        email: ownerUser.email,
      });
      const tokenHash = linkData?.properties?.hashed_token;
      if (linkError || !tokenHash) {
        return jsonResponse({ error: linkError?.message ?? "Could not create login session." }, 400);
      }
      return jsonResponse({ token_hash: tokenHash, type: "magiclink" }, 200);
    }
    if (action !== "signup") {
      return new Response(JSON.stringify({ error: "Unsupported signup action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const shopName = (body.shopName ?? body.shop_name ?? "").toString().trim();
    const ownerName = (body.ownerName ?? body.owner_name ?? "").toString().trim();
    const password = (body.password ?? "").toString() || randomPassword();
    const city = (body.city ?? "").toString().trim() || null;
    const state = (body.state ?? "").toString().trim() || null;
    const address = (body.address ?? [city, state].filter(Boolean).join(", ")).toString().trim() || null;
    const referralCode = (body.referralCode ?? body.referral_code ?? "").toString().trim().toUpperCase();
    const rawType = (body.storeType ?? body.store_type ?? body.type ?? "").toString().trim().toLowerCase();
    const requiredFields: Array<[string, unknown]> = [
      ["phone", phone],
      ["owner_name", ownerName],
      ["shop_name", shopName],
      ["store_type", rawType],
      ["city", city],
      ["state", state],
    ];
    const missingField = requiredFields.find(([, value]) => !String(value ?? "").trim())?.[0];
    if (missingField) {
      return jsonResponse({ error: `Missing required field: ${missingField}`, field: missingField }, 400);
    }
    if (!["retail", "wholesale", "mix", "hybrid", "mandi"].includes(rawType)) {
      return jsonResponse({ error: `Invalid store_type: "${rawType}"`, field: "store_type" }, 400);
    }
    const storeType = rawType === "hybrid" ? "mix" : rawType;
    const rawModulesInput = body.enabledModules ?? body.enabled_modules;
    const enabledModules =
      rawModulesInput && typeof rawModulesInput === "object"
        ? normalizeModules(rawModulesInput, storeType)
        : null;
    const language = ["en", "mr", "hi", "hinglish"].includes(String(body.language ?? "")) ? String(body.language) : "en";
    const marketYard = (body.marketYard ?? "").toString().trim() || null;
    const galaNumber = (body.galaNumber ?? "").toString().trim() || null;
    const upiId = (body.upiId ?? "").toString().trim() || null;
    const gstin = (body.gstin ?? "").toString().trim() || null;
    const whatsappNumber = (body.whatsappNumber ?? "").toString().trim() || phone;

    if (body.password && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
      return new Response(JSON.stringify({ error: "Password must be at least 8 characters, with a letter and a number" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (referralCode) {
      const { data: referral, error: referralError } = await admin.rpc("validate_referral_code", { p_code: referralCode });
      if (referralError || !referral?.valid) {
        return new Response(JSON.stringify({ error: referral?.reason ?? "Referral code is invalid or inactive." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // One auth user per store phone. Email is a derived login handle.
    const email = `${phone}@kirana.app`;
    const { data: existing } = await admin
      .from("stores")
      .select("id")
      .eq("phone", phone)
      .maybeSingle();
    if (existing) {
      return new Response(JSON.stringify({ error: "This mobile number is already registered" }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: consumed, error: consumeError } = await admin.rpc("consume_verified_otp", {
      p_phone: phone,
      p_purpose: "signup",
    });
    if (consumeError || !consumed) {
      return new Response(JSON.stringify({ error: "Please verify a fresh signup OTP before continuing." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: authData, error: authError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name: ownerName, phone },
    });
    if (authError) {
      // Only a genuine duplicate maps to "already registered"; everything else
      // surfaces its real message so the user is never misled.
      const genuineDuplicate = authError.message.toLowerCase().includes("already registered");
      if (genuineDuplicate) {
        // Orphan from a previous partial signup? Clean it up and retry once.
        const { data: dupList } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
        const dup = dupList?.users?.find((u) => u.email === email);
        if (dup) await admin.auth.admin.deleteUser(dup.id);
        const retry = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { name: ownerName, phone },
        });
        if (retry.error) {
          return new Response(JSON.stringify({ error: "This mobile number is already registered" }), {
            status: 409,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        return continueSignup(admin, retry.data.user!, {
          shopName,
          ownerName,
          phone,
          address,
          storeType,
          password,
          enabledModules,
          language,
          marketYard,
          galaNumber,
          city,
          state,
          upiId,
          gstin,
          whatsappNumber,
        });
      }
      return new Response(JSON.stringify({ error: authError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return continueSignup(admin, authData.user, {
      shopName,
      ownerName,
      phone,
      address,
      storeType,
      password,
      enabledModules,
      language,
      marketYard,
      galaNumber,
      city,
      state,
      upiId,
      gstin,
      whatsappNumber,
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err || "Unexpected signup error") }, 500);
  }
});

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("") + "A7";
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function findOwnerAuthUser(admin: ReturnType<typeof createClient>, phone: string) {
  const derivedEmail = `${phone}@kirana.app`;

  // The store record is the canonical phone link for owner accounts. Resolve its active
  // store_users row first so older auth accounts with a different email still work.
  const { data: storeRow } = await admin
    .from("stores")
    .select("id")
    .in("phone", [phone, `+91${phone}`, `91${phone}`, `0${phone}`])
    .limit(1)
    .maybeSingle();
  if (storeRow?.id) {
    const { data: storeUser } = await admin
      .from("store_users")
      .select("auth_user_id")
      .eq("store_id", storeRow.id)
      .eq("is_active", true)
      .not("auth_user_id", "is", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (storeUser?.auth_user_id) {
      const { data } = await admin.auth.admin.getUserById(storeUser.auth_user_id);
      if (data.user?.email) return data.user;
    }
  }

  // Auth Admin does not expose a phone filter, so page through users as a fallback.
  // This also finds accounts created with phone auth or with the derived mobile email.
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data.users ?? [];
    const match = users.find((candidate) => {
      const candidateEmail = (candidate.email ?? "").toLowerCase();
      const phoneValues = [candidate.phone, candidate.user_metadata?.phone]
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.replace(/\D/g, ""));
      return candidateEmail === derivedEmail || phoneValues.some((value) => value.slice(-10) === phone);
    });
    if (match?.email) return match;
    if (users.length < 1000) break;
  }

  return null;
}

function defaultModulesForStoreType(storeType: string): Record<string, boolean> {
  const isMandi = storeType === "mandi";
  return {
    billing: true,
    khata: true,
    godown: true,
    truck_dispatch: isMandi,
    customer_catalog: storeType !== "retail",
    voice_order: true,
  };
}

function normalizeModules(raw: unknown, storeType = "retail"): Record<string, boolean> {
  const defaults = defaultModulesForStoreType(storeType);
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    billing: typeof input.billing === "boolean" ? input.billing : defaults.billing,
    khata: typeof input.khata === "boolean" ? input.khata : defaults.khata,
    godown: typeof input.godown === "boolean" ? input.godown : defaults.godown,
    truck_dispatch:
      storeType === "mandi"
        ? typeof input.truck_dispatch === "boolean"
          ? input.truck_dispatch
          : true
        : false,
    customer_catalog:
      typeof input.customer_catalog === "boolean" ? input.customer_catalog : defaults.customer_catalog,
    voice_order: typeof input.voice_order === "boolean" ? input.voice_order : defaults.voice_order,
  };
}

function buildFeatureFlags(storeType: string): Record<string, boolean | number> {
  const isWholesaleCapable = storeType === "wholesale" || storeType === "mix" || storeType === "mandi";
  return {
    retail_module: true,
    godown_inventory: true,
    daily_hisaab: true,
    agencies: true,
    dead_stock_tracker: true,
    reports: true,
    staff_module: true,
    wholesale_module: isWholesaleCapable,
    wholesale_orders: isWholesaleCapable,
    customer_directory: isWholesaleCapable,
    khata_ledger: isWholesaleCapable,
    whatsapp_reminders: isWholesaleCapable,
    customer_app_accounts: isWholesaleCapable,
    pdf_exports: true,
    max_staff_limit: 10,
  };
}

async function continueSignup(
  admin: ReturnType<typeof createClient>,
  authUser: { id: string },
  opts: {
    shopName: string;
    ownerName: string;
    phone: string;
    address: string | null;
    storeType: string;
    password: string;
    enabledModules: Record<string, boolean> | null;
    language: string;
    marketYard: string | null;
    galaNumber: string | null;
    city: string | null;
    state: string | null;
    upiId: string | null;
    gstin: string | null;
    whatsappNumber: string | null;
  }
): Promise<Response> {
  try {
    const storeType = opts.storeType;
    const planType = storeType === "mix" ? "hybrid" : storeType;
    const featureFlags = buildFeatureFlags(storeType);

    let adminTemplateModules = defaultModulesForStoreType(storeType);
    try {
      const { data: planRow } = await admin
        .from("pricing_plans")
        .select("default_modules")
        .eq("store_type", planType)
        .maybeSingle();
      if (planRow?.default_modules && typeof planRow.default_modules === "object") {
        adminTemplateModules = normalizeModules(planRow.default_modules, storeType);
      } else {
        const { data: settingsRow } = await admin
          .from("platform_settings")
          .select("default_modules")
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const map = settingsRow?.default_modules as Record<string, unknown> | undefined;
        if (map?.[planType]) {
          adminTemplateModules = normalizeModules(map[planType], storeType);
        }
      }
    } catch {
      // fall back cleanly to built-in storeType defaults
    }

    const resolvedModules = opts.enabledModules
      ? normalizeModules({ ...adminTemplateModules, ...opts.enabledModules }, storeType)
      : adminTemplateModules;

    const { data: store, error: storeError } = await admin
      .from("stores")
      .insert({
        shop_name: opts.shopName,
        owner_name: opts.ownerName,
        phone: opts.phone,
        address: opts.address,
        store_type: storeType,
        feature_flags: featureFlags,
        enabled_modules: resolvedModules,
        language: opts.language ?? "en",
        market_yard: opts.marketYard,
        gala_number: opts.galaNumber,
        city: opts.city,
        state: opts.state,
        upi_id: opts.upiId,
        gstin: opts.gstin,
        whatsapp_number: opts.whatsappNumber,
      })
      .select("id, store_code")
      .single();
    if (storeError || !store) {
      await admin.auth.admin.deleteUser(authUser.id);
      return new Response(JSON.stringify({ error: storeError?.message ?? "Store creation failed" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: userRowError } = await admin.from("store_users").insert({
      auth_user_id: authUser.id,
      store_id: store.id,
      name: opts.ownerName,
      phone: opts.phone,
      role: "owner",
      permissions: { all: true },
    });
    if (userRowError) {
      await admin.from("stores").delete().eq("id", store.id);
      await admin.auth.admin.deleteUser(authUser.id);
      return new Response(JSON.stringify({ error: userRowError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: sessionData, error: sessionError } = await admin.auth.signInWithPassword({
      email: `${opts.phone}@kirana.app`,
      password: opts.password,
    });
    if (sessionError || !sessionData?.session) {
      return new Response(
        JSON.stringify({ error: "Account created but sign-in failed. Please log in.", storeCode: store.store_code }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        storeCode: store.store_code,
        session: {
          access_token: sessionData.session.access_token,
          refresh_token: sessionData.session.refresh_token,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}

async function handlePatch(req: Request): Promise<Response> {
  try {
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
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
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const body = await req.json();
    const rawPatchType = (body.storeType ?? "").toString().trim().toLowerCase();
    const storeType = ["retail", "wholesale", "mix", "mandi"].includes(rawPatchType) ? rawPatchType : null;
    if (!storeType && !body.enabledModules) {
      return new Response(JSON.stringify({ error: "Invalid store update payload" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: ownerRow } = await admin
      .from("store_users")
      .select("store_id, role")
      .eq("auth_user_id", userData.user.id)
      .eq("role", "owner")
      .maybeSingle();
    if (!ownerRow) {
      return new Response(JSON.stringify({ error: "Owner not found" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const updatePayload: Record<string, unknown> = {};
    if (storeType) {
      updatePayload.store_type = storeType;
      updatePayload.feature_flags = buildFeatureFlags(storeType);
    }
    if (body.enabledModules) {
      updatePayload.enabled_modules = normalizeModules(body.enabledModules, storeType ?? "mandi");
    }
    const { error: updErr } = await admin
      .from("stores")
      .update(updatePayload)
      .eq("id", ownerRow.store_id);
    if (updErr) {
      return new Response(JSON.stringify({ error: updErr.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}
