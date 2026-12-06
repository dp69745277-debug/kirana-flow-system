import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  IndianRupee,
  Wallet,
  Megaphone,
  Check,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/format';
import { usePartnerAuth } from '@/context/PartnerAuthContext';
import type { AdminBroadcast } from '@/lib/types';

type PartnerNotifTab = 'activity' | 'announcements';

interface ActivityItem {
  id: string;
  ackKey: string;
  kind: 'commission' | 'payout';
  title: string;
  body: string;
  createdAt: string;
  targetTab: 'referrals' | 'wallet';
}

function readAckSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeAckSet(key: string, set: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-120)));
  } catch {
    // ignore
  }
}

export const PartnerNotificationBell: React.FC<{
  onNavigate?: (tab: 'overview' | 'referrals' | 'wallet') => void;
}> = ({ onNavigate }) => {
  const { user, partner, commissions, payouts } = usePartnerAuth();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PartnerNotifTab>('activity');
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const ackKey = partner ? `vf_partner_notif_ack_${partner.id}` : 'vf_partner_notif_ack';
  const [seenIds, setSeenIds] = useState<Set<string>>(() => readAckSet(ackKey));

  const fetchBroadcasts = useCallback(async () => {
    if (!user?.id) {
      setBroadcasts([]);
      return;
    }
    const [{ data: bRows }, { data: rRows }] = await Promise.all([
      supabase
        .from('admin_broadcasts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('broadcast_reads')
        .select('broadcast_id, read_at')
        .eq('user_id', user.id),
    ]);

    const readMap = new Map<string, string>(
      Array.isArray(rRows)
        ? rRows.map((r: { broadcast_id: string; read_at: string }) => [r.broadcast_id, r.read_at])
        : []
    );

    if (Array.isArray(bRows)) {
      setBroadcasts(
        (bRows as AdminBroadcast[]).map((b) => ({
          ...b,
          is_read: readMap.has(b.id),
          read_at: readMap.get(b.id) ?? null,
        }))
      );
    }
  }, [user?.id]);

  useEffect(() => {
    setSeenIds(readAckSet(ackKey));
  }, [ackKey]);

  useEffect(() => {
    void fetchBroadcasts();
    if (!user?.id) return;

    const channelName = `partner-admin-broadcasts-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_broadcasts' }, () => {
        void fetchBroadcasts();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, fetchBroadcasts]);

  useEffect(() => {
    if (open) void fetchBroadcasts();
  }, [open, fetchBroadcasts]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activityItems = useMemo<ActivityItem[]>(() => {
    const commItems: ActivityItem[] = commissions.slice(0, 15).map((c) => ({
      id: `comm-${c.id}`,
      ackKey: `comm:${c.id}:${c.status}`,
      kind: 'commission',
      title: `Commission Earned · ${formatCurrency(Number(c.commission_amount))}`,
      body: `${c.store_name_snapshot || 'Referred Store'} · Order ${formatCurrency(Number(c.order_amount))} (${c.status})`,
      createdAt: c.created_at,
      targetTab: 'referrals',
    }));

    const payoutItems: ActivityItem[] = payouts.slice(0, 15).map((p) => ({
      id: `pay-${p.id}`,
      ackKey: `pay:${p.id}:${p.status}`,
      kind: 'payout',
      title:
        p.status === 'paid'
          ? `Payout Paid · ${formatCurrency(Number(p.amount))}`
          : p.status === 'rejected'
          ? `Payout Rejected · ${formatCurrency(Number(p.amount))}`
          : `Payout Requested · ${formatCurrency(Number(p.amount))}`,
      body: `UPI: ${p.upi_id}${p.transaction_ref ? ` • Ref ${p.transaction_ref}` : ''}`,
      createdAt: p.paid_at || p.requested_at,
      targetTab: 'wallet',
    }));

    return [...commItems, ...payoutItems]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 20);
  }, [commissions, payouts]);

  const unreadActivity = useMemo(
    () => activityItems.filter((item) => !seenIds.has(item.ackKey)).length,
    [activityItems, seenIds]
  );

  const unreadBroadcasts = useMemo(
    () => broadcasts.filter((b) => !b.is_read).length,
    [broadcasts]
  );

  const totalBadge = unreadActivity + unreadBroadcasts;

  const markActivitySeen = (keys?: string[]) => {
    const next = new Set(seenIds);
    (keys ?? activityItems.map((a) => a.ackKey)).forEach((k) => next.add(k));
    setSeenIds(next);
    writeAckSet(ackKey, next);
  };

  const markBroadcastRead = async (id: string) => {
    if (!user?.id) return;
    setBroadcasts((prev) => prev.map((b) => (b.id === id ? { ...b, is_read: true } : b)));
    await supabase
      .from('broadcast_reads')
      .upsert({ broadcast_id: id, user_id: user.id }, { onConflict: 'broadcast_id,user_id' });
  };

  const markAllBroadcastsRead = async () => {
    if (!user?.id) return;
    const unread = broadcasts.filter((b) => !b.is_read).map((b) => b.id);
    if (unread.length === 0) return;
    setBroadcasts((prev) => prev.map((b) => ({ ...b, is_read: true })));
    await supabase
      .from('broadcast_reads')
      .upsert(
        unread.map((broadcast_id) => ({ broadcast_id, user_id: user.id })),
        { onConflict: 'broadcast_id,user_id' }
      );
  };

  const activeUnread = activeTab === 'activity' ? unreadActivity : unreadBroadcasts;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Notifications"
        title="Notifications"
        className="relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {totalBadge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
            {totalBadge > 99 ? '99+' : totalBadge}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-11 z-50 w-[min(94vw,380px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                Notifications
              </span>
              {totalBadge > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold tabular-nums">
                  {totalBadge}
                </span>
              )}
            </div>
            {activeUnread > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (activeTab === 'activity') markActivitySeen();
                  else void markAllBroadcastsRead();
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>

          {/* 2 Tabs: Commissions & Payouts | Announcements */}
          <div className="grid grid-cols-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 p-1 gap-1">
            {[
              { id: 'activity' as const, label: 'Commissions & Payouts', count: unreadActivity },
              { id: 'announcements' as const, label: 'Announcements', count: unreadBroadcasts },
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
                    <span
                      className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums ${
                        active ? 'bg-brand text-white' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      }`}
                    >
                      {tab.count > 99 ? '99+' : tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {activeTab === 'activity' ? (
              activityItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No commissions or payouts recorded yet.
                </div>
              ) : (
                activityItems.map((item) => {
                  const unread = !seenIds.has(item.ackKey);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        markActivitySeen([item.ackKey]);
                        setOpen(false);
                        onNavigate?.(item.targetTab);
                      }}
                      className={`w-full text-left px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        unread ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          {item.kind === 'commission' ? (
                            <IndianRupee className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <Wallet className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          )}
                          {item.title}
                        </span>
                        {unread && <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 mt-1" />}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{item.body}</p>
                      <p className="text-[10px] text-slate-400 mt-1">
                        {new Date(item.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                      </p>
                    </button>
                  );
                })
              )
            ) : broadcasts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No announcements from Super Admin yet.
              </div>
            ) : (
              broadcasts.map((b) => (
                <div
                  key={b.id}
                  className={`px-4 py-3 ${!b.is_read ? 'bg-teal-50/60 dark:bg-teal-950/20' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Megaphone className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {b.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {b.priority !== 'normal' && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                            b.priority === 'urgent'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {b.priority}
                        </span>
                      )}
                      {!b.is_read && <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0" />}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-line">
                    {b.message}
                  </p>
                  <div className="flex items-center justify-between gap-2 mt-2">
                    <span className="text-[10px] text-slate-400">
                      {new Date(b.created_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                    </span>
                    {!b.is_read ? (
                      <button
                        type="button"
                        onClick={() => void markBroadcastRead(b.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        <Check className="w-3 h-3" /> Mark as read
                      </button>
                    ) : (
                      <span className="text-[10px] text-slate-400 font-medium">Read</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
