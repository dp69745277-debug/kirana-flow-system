import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Store,
  CreditCard,
  Wallet,
  Megaphone,
  ArrowRight,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/format';
import type { AdminBroadcast } from '@/lib/types';
import type { NavTab } from '@/components/Navbar';

type AdminNotifTab = 'alerts' | 'broadcasts';

interface PlatformAlertItem {
  id: string;
  ackKey: string;
  kind: 'payout' | 'store' | 'payment';
  title: string;
  body: string;
  createdAt: string;
  targetTab: NavTab;
}

const ACK_KEY = 'vf_admin_notif_ack_v1';

function readAckSet(): Set<string> {
  try {
    const raw = localStorage.getItem(ACK_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeAckSet(set: Set<string>) {
  try {
    localStorage.setItem(ACK_KEY, JSON.stringify(Array.from(set).slice(-120)));
  } catch {
    // ignore
  }
}

export const AdminNotificationBell: React.FC<{
  onNavigate?: (tab: NavTab) => void;
}> = ({ onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminNotifTab>('alerts');
  const [alerts, setAlerts] = useState<PlatformAlertItem[]>([]);
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(readAckSet);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    const [payoutRes, storeRes, payRes, bRes] = await Promise.all([
      supabase
        .from('partner_payouts')
        .select('id, amount, upi_id, requested_at, partner:partners(name)')
        .eq('status', 'requested')
        .order('requested_at', { ascending: false })
        .limit(10),
      supabase
        .from('stores')
        .select('id, shop_name, store_code, store_type, created_at')
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('saas_payments')
        .select('id, amount, status, created_at, store:stores(shop_name)')
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('admin_broadcasts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(12),
    ]);

    const items: PlatformAlertItem[] = [];

    if (!payoutRes.error && Array.isArray(payoutRes.data)) {
      for (const row of payoutRes.data as Array<{
        id: string;
        amount: number;
        upi_id: string;
        requested_at: string;
        partner?: { name?: string } | Array<{ name?: string }> | null;
      }>) {
        const partnerName = Array.isArray(row.partner) ? row.partner[0]?.name : row.partner?.name;
        items.push({
          id: `payout-${row.id}`,
          ackKey: `payout:${row.id}`,
          kind: 'payout',
          title: `Payout Request · ${formatCurrency(Number(row.amount))}`,
          body: `${partnerName || 'Partner'} · UPI ${row.upi_id}`,
          createdAt: row.requested_at,
          targetTab: 'partners',
        });
      }
    }

    if (!payRes.error && Array.isArray(payRes.data)) {
      for (const row of payRes.data as Array<{
        id: string;
        amount: number;
        status: string;
        created_at: string;
        store?: { shop_name?: string } | Array<{ shop_name?: string }> | null;
      }>) {
        const storeName = Array.isArray(row.store) ? row.store[0]?.shop_name : row.store?.shop_name;
        items.push({
          id: `pay-${row.id}`,
          ackKey: `pay:${row.id}:${row.status}`,
          kind: 'payment',
          title: `SaaS Payment (${row.status}) · ${formatCurrency(Number(row.amount))}`,
          body: storeName || 'Store Subscription',
          createdAt: row.created_at,
          targetTab: 'payments',
        });
      }
    }

    if (!storeRes.error && Array.isArray(storeRes.data)) {
      for (const s of storeRes.data as Array<{
        id: string;
        shop_name: string;
        store_code: string;
        store_type: string;
        created_at: string;
      }>) {
        items.push({
          id: `store-${s.id}`,
          ackKey: `store:${s.id}`,
          kind: 'store',
          title: `New Store · ${s.shop_name}`,
          body: `${s.store_code} · ${s.store_type === 'mix' ? 'hybrid' : s.store_type}`,
          createdAt: s.created_at,
          targetTab: 'stores',
        });
      }
    }

    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setAlerts(items.slice(0, 20));

    if (!bRes.error && Array.isArray(bRes.data)) {
      setBroadcasts(bRes.data as AdminBroadcast[]);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const channelName = `admin-notif-bell-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'saas_payments' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'partner_payouts' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_broadcasts' }, () => void loadData())
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  useEffect(() => {
    if (open) void loadData();
  }, [open, loadData]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const unreadAlerts = useMemo(
    () => alerts.filter((a) => !seenIds.has(a.ackKey)).length,
    [alerts, seenIds]
  );

  const markAlertsSeen = (keys?: string[]) => {
    const next = new Set(seenIds);
    (keys ?? alerts.map((a) => a.ackKey)).forEach((k) => next.add(k));
    setSeenIds(next);
    writeAckSet(next);
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Platform Notifications"
        title="Platform Alerts & Broadcasts"
        className="relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadAlerts > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
            {unreadAlerts > 99 ? '99+' : unreadAlerts}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-11 z-50 w-[min(94vw,390px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950">
            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
              Notifications
            </span>
            {activeTab === 'alerts' && unreadAlerts > 0 && (
              <button
                type="button"
                onClick={() => markAlertsSeen()}
                className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 p-1 gap-1">
            {[
              { id: 'alerts' as const, label: 'Platform Alerts', count: unreadAlerts },
              { id: 'broadcasts' as const, label: 'Sent Broadcasts', count: 0 },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-teal-800 dark:text-teal-300 shadow-xs border border-slate-200/80 dark:border-slate-700'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {tab.count > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                      {tab.count > 99 ? '99+' : tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {activeTab === 'alerts' ? (
              alerts.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No recent platform activity.
                </div>
              ) : (
                alerts.map((a) => {
                  const unread = !seenIds.has(a.ackKey);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        markAlertsSeen([a.ackKey]);
                        setOpen(false);
                        onNavigate?.(a.targetTab);
                      }}
                      className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        unread ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          {a.kind === 'payout' ? (
                            <Wallet className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          ) : a.kind === 'payment' ? (
                            <CreditCard className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <Store className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          )}
                          {a.title}
                        </span>
                        {unread && <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 mt-1" />}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{a.body}</p>
                      <p className="text-[10px] text-slate-400 mt-1">
                        {new Date(a.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                      </p>
                    </button>
                  );
                })
              )
            ) : (
              <>
                <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">Announcements sent to apps</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigate?.('broadcasts');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    New Broadcast <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                {broadcasts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">No broadcasts sent yet.</div>
                ) : (
                  broadcasts.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onNavigate?.('broadcasts');
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                          <Megaphone className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                          {b.title}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                          {b.target_audience}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{b.message}</p>
                    </button>
                  ))
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
