import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Volume2,
  VolumeX,
  Megaphone,
  Package,
  CreditCard,
  Check,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR } from '@/lib/format';
import {
  fetchCustomerBroadcasts,
  fetchCustomerNotifications,
  isSoundMuted,
  markCustomerBroadcastsRead,
  markCustomerNotificationsRead,
  playNotificationChime,
  setSoundMuted,
} from '@/services/notifications';
import type { AdminBroadcast, AppNotification } from '@/lib/types';
import { useLanguage } from '@/context/LanguageContext';

type CustomerNotifTab = 'orders_payments' | 'announcements';

interface CustomerOrderAlert {
  id: string;
  order_number: string;
  status: string;
  final_total: number;
  updated_at: string;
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
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-100)));
  } catch {
    // ignore
  }
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  placed: 'Order Placed',
  seen: 'Confirmed by Supplier',
  packed: 'Packed & Ready',
  out_for_delivery: 'Out for Delivery',
  ready_for_pickup: 'Ready for Pickup',
  delivered: 'Delivered',
};

export function CustomerNotificationBell({
  storeId,
  customerId,
  phone,
  khataBalance = 0,
  onNavigateTab,
}: {
  storeId: string;
  customerId: string;
  phone: string;
  khataBalance?: number;
  onNavigateTab?: (tab: string) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<CustomerNotifTab>('orders_payments');
  const [items, setItems] = useState<AppNotification[]>([]);
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [recentOrders, setRecentOrders] = useState<CustomerOrderAlert[]>([]);
  const [muted, setMutedState] = useState<boolean>(isSoundMuted);

  const ackKey = `vf_cust_ops_ack_${customerId}`;
  const [opsAck, setOpsAck] = useState<Set<string>>(() => readAckSet(ackKey));

  const lastUnreadRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadAll = useCallback(async () => {
    const [notifRows, broadcastRows, ordRes] = await Promise.all([
      fetchCustomerNotifications(storeId, customerId, phone),
      fetchCustomerBroadcasts(storeId, customerId, phone),
      supabase
        .from('orders')
        .select('id, order_number, status, final_total, updated_at')
        .eq('customer_id', customerId)
        .in('status', ['seen', 'packed', 'out_for_delivery', 'ready_for_pickup', 'delivered'])
        .order('updated_at', { ascending: false })
        .limit(8),
    ]);

    setItems(notifRows);
    setBroadcasts(broadcastRows);
    if (!ordRes.error && Array.isArray(ordRes.data)) {
      setRecentOrders(ordRes.data as CustomerOrderAlert[]);
    }

    const totalNow =
      notifRows.filter((r) => !r.is_read).length +
      broadcastRows.filter((b) => !b.is_read).length;
    if (totalNow > lastUnreadRef.current && lastUnreadRef.current !== 0) {
      playNotificationChime('alert');
    }
    lastUnreadRef.current = totalNow;
  }, [storeId, customerId, phone]);

  useEffect(() => {
    setOpsAck(readAckSet(ackKey));
    void loadAll();
    const timer = setInterval(() => void loadAll(), 25000);
    return () => clearInterval(timer);
  }, [ackKey, loadAll]);

  useEffect(() => {
    if (open) {
      void loadAll();
    }
  }, [open, loadAll]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const orderKeys = useMemo(
    () => recentOrders.map((o) => `ord:${o.id}:${o.status}`),
    [recentOrders]
  );
  const balanceKey = khataBalance > 0 ? `khata:${Math.round(khataBalance)}` : null;

  const unreadOrdersPay = useMemo(() => {
    const dbUnread = items.filter((n) => !n.is_read && n.category !== 'broadcast').length;
    const ordUnread = orderKeys.filter((k) => !opsAck.has(k)).length;
    const balUnread = balanceKey && !opsAck.has(balanceKey) ? 1 : 0;
    return dbUnread + ordUnread + balUnread;
  }, [items, orderKeys, balanceKey, opsAck]);

  const unreadBroadcasts = useMemo(
    () => broadcasts.filter((b) => !b.is_read).length,
    [broadcasts]
  );

  const totalBadge = unreadOrdersPay + unreadBroadcasts;

  const toggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setSoundMuted(next);
  };

  const acknowledgeOps = (keys?: string[]) => {
    const next = new Set(opsAck);
    const all = [...orderKeys, ...(balanceKey ? [balanceKey] : [])];
    (keys ?? all).forEach((k) => next.add(k));
    setOpsAck(next);
    writeAckSet(ackKey, next);
  };

  const handleMarkNotifRead = async (id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, is_read: true } : i)));
    await markCustomerNotificationsRead(storeId, customerId, phone, id);
  };

  const handleMarkBroadcastRead = async (id: string) => {
    setBroadcasts((prev) => prev.map((b) => (b.id === id ? { ...b, is_read: true } : b)));
    await markCustomerBroadcastsRead(storeId, customerId, phone, id);
  };

  const handleMarkAllActiveTab = async () => {
    if (activeTab === 'orders_payments') {
      acknowledgeOps();
      setItems((prev) => prev.map((i) => ({ ...i, is_read: true })));
      await markCustomerNotificationsRead(storeId, customerId, phone);
    } else {
      setBroadcasts((prev) => prev.map((b) => ({ ...b, is_read: true })));
      await markCustomerBroadcastsRead(storeId, customerId, phone);
    }
  };

  const activeTabUnread = activeTab === 'orders_payments' ? unreadOrdersPay : unreadBroadcasts;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('notif.title')}
        title="Notifications"
        className="relative min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 tactile-btn"
      >
        <Bell size={17} />
        {totalBadge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
            {totalBadge > 99 ? '99+' : totalBadge}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-12 z-50 w-[min(94vw,380px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-[#FAF9F6] dark:bg-slate-950">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {t('notif.title')}
              </span>
              {totalBadge > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold tabular-nums">
                  {totalBadge}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute alerts' : 'Mute alerts'}
                title={muted ? 'Sound Off' : 'Sound On'}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500"
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} className="text-teal-700 dark:text-teal-400" />}
              </button>
              {activeTabUnread > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllActiveTab()}
                  className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  <CheckCheck size={14} /> {t('notif.markAllRead')}
                </button>
              )}
            </div>
          </div>

          {/* 2 Clean Section Tabs */}
          <div className="grid grid-cols-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 p-1 gap-1">
            {[
              { id: 'orders_payments' as const, label: 'Orders & Payments', count: unreadOrdersPay },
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
            {activeTab === 'orders_payments' ? (
              items.length === 0 && recentOrders.length === 0 && khataBalance <= 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">{t('notif.empty')}</div>
              ) : (
                <>
                  {khataBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (balanceKey) acknowledgeOps([balanceKey]);
                        setOpen(false);
                        onNavigateTab?.('khata');
                      }}
                      className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        balanceKey && !opsAck.has(balanceKey) ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <CreditCard size={13} className="text-amber-600" />
                          Credit Ledger Due · {formatINR(khataBalance)}
                        </span>
                        {balanceKey && !opsAck.has(balanceKey) && (
                          <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 mt-1" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Tap to view statement or settle via UPI</p>
                    </button>
                  )}

                  {recentOrders.map((o) => {
                    const key = `ord:${o.id}:${o.status}`;
                    const unread = !opsAck.has(key);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          acknowledgeOps([key]);
                          setOpen(false);
                          onNavigateTab?.('orders');
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                          unread ? 'bg-teal-50/50 dark:bg-teal-950/20' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <Package size={13} className="text-teal-700 dark:text-teal-400" />
                            Order #{o.order_number} · {ORDER_STATUS_LABEL[o.status] ?? o.status}
                          </span>
                          {unread && <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0 mt-1" />}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Total {formatINR(o.final_total)} ·{' '}
                          {new Date(o.updated_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                        </p>
                      </button>
                    );
                  })}

                  {items.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => void handleMarkNotifRead(n.id)}
                      className={`w-full text-left px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        !n.is_read ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{n.title}</span>
                        {!n.is_read && <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 mt-1" />}
                      </div>
                      {n.body && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.body}</p>}
                      <p className="text-[10px] text-slate-400 mt-1">
                        {new Date(n.created_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                      </p>
                    </button>
                  ))}
                </>
              )
            ) : broadcasts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No announcements yet.
              </div>
            ) : (
              broadcasts.map((b) => (
                <div
                  key={b.id}
                  className={`px-4 py-3 ${!b.is_read ? 'bg-teal-50/60 dark:bg-teal-950/20' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Megaphone size={13} className="text-teal-700 dark:text-teal-400 shrink-0" />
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
                        onClick={() => void handleMarkBroadcastRead(b.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        <Check size={12} /> Mark as read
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
}
