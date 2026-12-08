import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { normalizePhone10 } from '@/lib/format';
import type {
  Partner,
  PartnerCommission,
  PartnerPayout,
  PartnerProgramDefaults,
  ReferredStoreRow,
} from '@/lib/types';

interface PartnerMetrics {
  totalReferred: number;
  paidStores: number;
  totalEarned: number;
  paidOrRequested: number;
  availableBalance: number;
  totalPaidOut: number;
  pendingPayoutsTotal: number;
}

interface SignupPayload {
  name: string;
  phone: string;
  email?: string;
  upiId?: string;
  referralCode?: string;
  password: string;
}

interface PartnerAuthContextValue {
  session: Session | null;
  user: User | null;
  partner: Partner | null;
  commissions: PartnerCommission[];
  payouts: PartnerPayout[];
  referredStores: ReferredStoreRow[];
  defaults: PartnerProgramDefaults;
  metrics: PartnerMetrics;
  loading: boolean;
  dataLoading: boolean;
  error: string | null;
  login: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signup: (payload: SignupPayload) => Promise<{ ok: boolean; error?: string }>;
  refreshData: () => Promise<void>;
  updatePartnerUpi: (upiId: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
}

const DEFAULT_PROGRAM: PartnerProgramDefaults = {
  default_partner_commission_type: 'percent',
  default_partner_commission_value: 20,
  referral_buyer_discount_pct: 0,
};

const PartnerAuthContext = createContext<PartnerAuthContextValue | null>(null);

export const PartnerAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [partner, setPartner] = useState<Partner | null>(null);
  const [commissions, setCommissions] = useState<PartnerCommission[]>([]);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [referredStores, setReferredStores] = useState<ReferredStoreRow[]>([]);
  const [defaults, setDefaults] = useState<PartnerProgramDefaults>(DEFAULT_PROGRAM);
  const [authLoading, setAuthLoading] = useState(true);
  const [storeLoading, setStoreLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadSequenceRef = useRef(0);
  const initializedRef = useRef(false);
  const authUserIdRef = useRef<string | null>(null);
  const activeWorkspaceLoadUserRef = useRef<string | null>(null);

  const clearPartnerState = useCallback(() => {
    setPartner(null);
    setCommissions([]);
    setPayouts([]);
    setReferredStores([]);
  }, []);

  const loadPartnerWorkspace = useCallback(async (uid: string, showWorkspaceLoading = true) => {
    const sequence = ++loadSequenceRef.current;
    activeWorkspaceLoadUserRef.current = uid;
    if (showWorkspaceLoading) setStoreLoading(true);
    setDataLoading(true);
    setError(null);
    try {
      const [pRes, defRes] = await Promise.all([
        supabase.from('partners').select('*').eq('auth_user_id', uid).maybeSingle(),
        supabase.rpc('get_partner_program_defaults'),
      ]);
      if (sequence !== loadSequenceRef.current) return;

      if (!defRes.error && defRes.data && typeof defRes.data === 'object') {
        const d = defRes.data as Partial<PartnerProgramDefaults>;
        setDefaults({
          default_partner_commission_type:
            d.default_partner_commission_type === 'flat' ? 'flat' : 'percent',
          default_partner_commission_value: Number(d.default_partner_commission_value ?? 20),
          referral_buyer_discount_pct: Number(d.referral_buyer_discount_pct ?? 0),
        });
      }

      if (pRes.error) {
        setError(pRes.error.message);
        clearPartnerState();
        return;
      }

      const partnerRow = pRes.data as Partner | null;
      if (!partnerRow) {
        clearPartnerState();
        setError('This account is not registered in the Partner Program.');
        return;
      }

      setPartner(partnerRow);

      const [cRes, payRes, storesRes] = await Promise.all([
        supabase
          .from('partner_commissions')
          .select('*')
          .eq('partner_id', partnerRow.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('partner_payouts')
          .select('*')
          .eq('partner_id', partnerRow.id)
          .order('requested_at', { ascending: false }),
        supabase.rpc('get_partner_referred_stores'),
      ]);
      if (sequence !== loadSequenceRef.current) return;

      if (!cRes.error && cRes.data) {
        setCommissions(cRes.data as PartnerCommission[]);
      }
      if (!payRes.error && payRes.data) {
        setPayouts(payRes.data as PartnerPayout[]);
      }
      if (!storesRes.error && Array.isArray(storesRes.data)) {
        setReferredStores(storesRes.data as ReferredStoreRow[]);
      }
    } catch (err: unknown) {
      if (sequence === loadSequenceRef.current) {
        setError((err as Error).message || 'Failed to load partner dashboard data');
      }
    } finally {
      if (sequence === loadSequenceRef.current) {
        activeWorkspaceLoadUserRef.current = null;
        setDataLoading(false);
        if (showWorkspaceLoading) {
          setStoreLoading(false);
          setAuthLoading(false);
        }
      }
    }
  }, [clearPartnerState]);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      try {
        const {
          data: { session: current },
        } = await supabase.auth.getSession();

        if (!mounted) return;
        setSession(current);
        setUser(current?.user ?? null);
        authUserIdRef.current = current?.user.id ?? null;

        if (current?.user) {
          await loadPartnerWorkspace(current.user.id);
        } else {
          clearPartnerState();
          setStoreLoading(false);
        }
      } finally {
        if (mounted) {
          initializedRef.current = true;
          setAuthLoading(false);
        }
      }
    };

    void init();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      const nextUserId = nextSession?.user.id ?? null;
      const authUserChanged = nextUserId !== authUserIdRef.current;
      authUserIdRef.current = nextUserId;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (nextSession?.user) {
        if (authUserChanged || (initializedRef.current && activeWorkspaceLoadUserRef.current !== nextUserId)) {
          void loadPartnerWorkspace(nextSession.user.id, authUserChanged);
        }
      } else {
        loadSequenceRef.current += 1;
        activeWorkspaceLoadUserRef.current = null;
        clearPartnerState();
        setError(null);
        setDataLoading(false);
        setStoreLoading(false);
        if (initializedRef.current) setAuthLoading(false);
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadPartnerWorkspace, clearPartnerState]);

  const refreshData = useCallback(async () => {
    if (!user?.id) return;
    await loadPartnerWorkspace(user.id, false);
  }, [user?.id, loadPartnerWorkspace]);

  const login = async (identifier: string, password: string) => {
    const trimmed = identifier.trim();
    const authEmail = trimmed.includes('@')
      ? trimmed.toLowerCase()
      : `${normalizePhone10(trimmed)}@partner.kirana.app`;

    if (!trimmed.includes('@') && normalizePhone10(trimmed).length !== 10) {
      return { ok: false, error: 'Enter your registered 10-digit mobile number or partner handle' };
    }

    const { data, error: signInErr } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password,
    });

    if (signInErr) {
      return { ok: false, error: signInErr.message };
    }

    if (data.user) {
      const { data: partnerCheck } = await supabase
        .from('partners')
        .select('id')
        .eq('auth_user_id', data.user.id)
        .maybeSingle();

      if (!partnerCheck) {
        await supabase.auth.signOut();
        clearPartnerState();
        return {
          ok: false,
          error: 'No Partner profile is linked to this login. Please register as a Partner first.',
        };
      }
    }

    return { ok: true };
  };

  const signup = async (payload: SignupPayload) => {
    const digits = normalizePhone10(payload.phone);
    if (digits.length !== 10) {
      return { ok: false, error: 'Enter a valid 10-digit mobile number' };
    }
    if (payload.password.length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters' };
    }

    try {
      const { data, error: fnErr } = await supabase.functions.invoke('register-partner', {
        body: {
          name: payload.name.trim(),
          phone: digits,
          email: payload.email?.trim() || null,
          upi_id: payload.upiId?.trim() || null,
          referral_code: payload.referralCode?.trim() || null,
          password: payload.password,
        },
      });

      if (fnErr) {
        let serverMsg = '';
        const ctx = (fnErr as unknown as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          try {
            const parsed = (await ctx.json()) as { error?: string };
            serverMsg = parsed?.error || '';
          } catch {
            // ignore non-json body
          }
        }

        const msg = serverMsg || fnErr.message || 'Partner registration failed';
        const isNotDeployed =
          ctx?.status === 404 ||
          msg.toLowerCase().includes('failed to send a request to the edge function');

        if (!isNotDeployed) {
          return { ok: false, error: msg };
        }

        // Fallback when register-partner Edge Function isn't deployed yet
        const derivedEmail = `${digits}@partner.kirana.app`;
        const { data: suData, error: suErr } = await supabase.auth.signUp({
          email: derivedEmail,
          password: payload.password,
          options: {
            data: { role: 'partner', name: payload.name.trim(), phone: digits },
          },
        });
        if (suErr) {
          return { ok: false, error: suErr.message };
        }
        if (!suData.session || !suData.user) {
          return {
            ok: false,
            error:
              'Please deploy the register-partner Edge Function so Partner accounts activate immediately without email confirmation.',
          };
        }

        const cleanCode = (payload.referralCode || '')
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, '');

        const { error: insertErr } = await supabase.from('partners').insert({
          auth_user_id: suData.user.id,
          name: payload.name.trim(),
          phone: digits,
          email: payload.email?.trim() || null,
          upi_id: payload.upiId?.trim() || null,
          referral_code: cleanCode || undefined,
        });
        if (insertErr) {
          return { ok: false, error: insertErr.message };
        }
        await loadPartnerWorkspace(suData.user.id);
        return { ok: true };
      }

      if (data?.error) {
        return { ok: false, error: String(data.error) };
      }

      const { error: loginErr } = await supabase.auth.signInWithPassword({
        email: `${digits}@partner.kirana.app`,
        password: payload.password,
      });
      if (loginErr) {
        return { ok: false, error: loginErr.message };
      }
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: (err as Error).message || 'Registration failed' };
    }
  };

  const updatePartnerUpi = async (upiId: string) => {
    if (!partner) return { ok: false, error: 'Partner profile not loaded' };
    const cleaned = upiId.trim();
    if (cleaned.length < 3) {
      return { ok: false, error: 'Enter a valid UPI ID (e.g. name@okaxis)' };
    }
    const { error: updErr } = await supabase
      .from('partners')
      .update({ upi_id: cleaned })
      .eq('id', partner.id);

    if (updErr) {
      return { ok: false, error: updErr.message };
    }
    setPartner((prev) => (prev ? { ...prev, upi_id: cleaned } : prev));
    return { ok: true };
  };

  const logout = async () => {
    await supabase.auth.signOut();
    clearPartnerState();
  };

  const metrics = useMemo<PartnerMetrics>(() => {
    const totalReferred = referredStores.length;
    const paidStores = referredStores.filter(
      (s) => s.subscription_status === 'active' && s.is_active
    ).length;

    const totalEarned = commissions.reduce(
      (acc, c) => (c.status === 'approved' || c.status === 'paid' ? acc + Number(c.commission_amount || 0) : acc),
      0
    );

    let paidOrRequested = 0;
    let totalPaidOut = 0;
    let pendingPayoutsTotal = 0;

    for (const po of payouts) {
      const amt = Number(po.amount || 0);
      if (po.status === 'paid') {
        paidOrRequested += amt;
        totalPaidOut += amt;
      } else if (po.status === 'requested') {
        paidOrRequested += amt;
        pendingPayoutsTotal += amt;
      }
    }

    const availableBalance = Math.max(0, totalEarned - paidOrRequested);
    return {
      totalReferred,
      paidStores,
      totalEarned,
      paidOrRequested,
      availableBalance,
      totalPaidOut,
      pendingPayoutsTotal,
    };
  }, [referredStores, commissions, payouts]);

  return (
    <PartnerAuthContext.Provider
      value={{
        session,
        user,
        partner,
        commissions,
        payouts,
        referredStores,
        defaults,
        metrics,
        loading: authLoading || storeLoading,
        dataLoading,
        error,
        login,
        signup,
        refreshData,
        updatePartnerUpi,
        logout,
      }}
    >
      {children}
    </PartnerAuthContext.Provider>
  );
};

export function usePartnerAuth() {
  const ctx = useContext(PartnerAuthContext);
  if (!ctx) throw new Error('usePartnerAuth must be used inside PartnerAuthProvider');
  return ctx;
}
