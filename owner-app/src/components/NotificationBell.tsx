import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Volume2,
  VolumeX,
  PackageX,
  Skull,
  ShoppingCart,
  IndianRupee,
  Megaphone,
  Clock,
  Check,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { daysAgo, formatINR } from '@/lib/format';
import {
  fetchStoreBroadcasts,
  fetchStoreNotifications,
  isSoundMuted,
  markAllBroadcastsRead,
  markAllStoreNotificationsRead,
  markBroadcastRead,
  markStoreNotificationRead,
  setSoundMuted,
  subscribeStoreBroadcasts,
  subscribeStoreNotifications,
} from '@/services/notifications';
import type { AdminBroadcast, AppNotification, InventoryItem, PriceAlert } from '@/lib/types';
import { useLanguage } from '@/context/LanguageContext';

type NotifTab = 'stock' | 'orders_payments' | 'announcements';

interface LiveOrderItem {
  id: string;
  order_number: string;
  final_total: number;
  status: string;
  created_at: string;
}

interface OverdueCustomerItem {
  id: string;
  shop_name: string;
  name: string;
  current_khata_balance: number;
  credit_limit: number;
}

interface PendingOtpHandoverItem {
  id: string;
  driver_name: string;
  amount: number;
  created_at: string;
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
    // ignore storage errors
  }
}

function isStockNotif(n: AppNotification): boolean {
  if (n.category === 'stock') return true;
  if (n.category === 'payment' || n.category === 'order' || n.category === 'broadcast') return false;
  const kind = (n.type || '').toLowerCase();
  return kind.includes('stock') || kind.includes('inventory');
}

export function NotificationBell({
  storeId,
  authUserId,
  deadStockDays = 10,
  isOwner = false,
  lowStockItems = [],
  priceAlerts = [],
  pendingHisaabCount = 0,
  onMarkPriceAlertsRead,
  onNavigate,
}: {
  storeId: string;
  authUserId?: string | null;
  deadStockDays?: number;
  isOwner?: boolean;
  lowStockItems?: InventoryItem[];
  priceAlerts?: Array<PriceAlert & { item?: { name: string } }>;
  pendingHisaabCount?: number;
  onMarkPriceAlertsRead?: () => Promise<void> | void;
  onNavigate?: (page: 'inventory' | 'deadstock' | 'orders' | 'dispatches' | 'customers' | 'agencies') => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<NotifTab>('stock');
  const [muted, setMutedState] = useState<boolean>(isSoundMuted);

  const [dbNotifs, setDbNotifs] = useState<AppNotification[]>([]);
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [deadStockItems, setDeadStockItems] = useState<InventoryItem[]>([]);
  const [pendingOrders, setPendingOrders] = useState<LiveOrderItem[]>([]);
  const [overdueCustomers, setOverdueCustomers] = useState<OverdueCustomerItem[]>([]);
  const [pendingHandovers, setPendingHandovers] = useState<PendingOtpHandoverItem[]>([]);

  const stockAckKey = `vf_owner_stock_ack_${storeId}`;
  const opsAckKey = `vf_owner_ops_ack_${storeId}`;
  const [stockAck, setStockAck] = useState<Set<string>>(() => readAckSet(stockAckKey));
  const [opsAck, setOpsAck] = useState<Set<string>>(() => readAckSet(opsAckKey));

  const containerRef = useRef<HTMLDivElement>(null);

  const loadCenterData = useCallback(async () => {
    const [notifRows, broadcastRows, invRes, ordRes, custRes, handoverRes] = await Promise.all([
      fetchStoreNotifications(storeId),
      fetchStoreBroadcasts(authUserId),
      supabase
        .from('inventory_items')
        .select('*')
        .eq('store_id', storeId)
        .gt('current_stock', 0)
        .limit(120),
      supabase
        .from('orders')
        .select('id, order_number, final_total, status, created_at')
        .eq('store_id', storeId)
        .eq('status', 'placed')
        .order('created_at', { ascending: false })
        .limit(15),
      supabase
        .from('wholesale_customers')
        .select('id, shop_name, name, current_khata_balance, credit_limit')
        .eq('store_id', storeId)
        .gt('current_khata_balance', 0)
        .order('current_khata_balance', { ascending: false })
        .limit(30),
      supabase
        .from('cash_handovers')
        .select('id, driver_name, amount, created_at')
        .eq('store_id', storeId)
        .eq('status', 'given_to_driver')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    setDbNotifs(notifRows);
    setBroadcasts(broadcastRows);

    if (Array.isArray(invRes.data)) {
      const dead = (invRes.data as InventoryItem[])
        .filter((i) => daysAgo(i.last_movement_at) >= deadStockDays)
        .sort((a, b) => daysAgo(b.last_movement_at) - daysAgo(a.last_movement_at));
      setDeadStockItems(dead.slice(0, 10));
    }

    if (Array.isArray(ordRes.data)) {
      setPendingOrders(ordRes.data as LiveOrderItem[]);
    }

    if (Array.isArray(custRes.data)) {
      const due = (custRes.data as OverdueCustomerItem[]).filter(
        (c) => c.credit_limit > 0 && c.current_khata_balance >= c.credit_limit
      );
      setOverdueCustomers(due.slice(0, 10));
    }

    if (!handoverRes.error && Array.isArray(handoverRes.data)) {
      setPendingHandovers(handoverRes.data as PendingOtpHandoverItem[]);
    } else {
      setPendingHandovers([]);
    }
  }, [storeId, authUserId, deadStockDays]);

  useEffect(() => {
    setStockAck(readAckSet(stockAckKey));
    setOpsAck(readAckSet(opsAckKey));
    void loadCenterData();

    const unsubNotifs = subscribeStoreNotifications(storeId, (notif) => {
      setDbNotifs((prev) => [notif, ...prev.filter((i) => i.id !== notif.id)].slice(0, 40));
    });
    const unsubBroadcasts = subscribeStoreBroadcasts(() => {
      void fetchStoreBroadcasts(authUserId).then(setBroadcasts);
    });

    const interval = setInterval(() => {
      void loadCenterData();
    }, 30000);

    return () => {
      unsubNotifs();
      unsubBroadcasts();
      clearInterval(interval);
    };
  }, [storeId, authUserId, stockAckKey, opsAckKey, loadCenterData]);

  useEffect(() => {
    if (open) {
      void loadCenterData();
    }
  }, [open, loadCenterData]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const stockNotifs = useMemo(() => dbNotifs.filter((n) => isStockNotif(n)), [dbNotifs]);
  const opsNotifs = useMemo(
    () => dbNotifs.filter((n) => !isStockNotif(n) && n.category !== 'broadcast'),
    [dbNotifs]
  );

  // Stock keys for read tracking
  const lowStockKeys = useMemo(
    () => lowStockItems.map((i) => `low:${i.id}:${i.current_stock}`),
    [lowStockItems]
  );
  const deadStockKeys = useMemo(
    () => deadStockItems.map((i) => `dead:${i.id}`),
    [deadStockItems]
  );

  const unreadStockCount = useMemo(() => {
    const lowUnread = lowStockKeys.filter((k) => !stockAck.has(k)).length;
    const deadUnread = deadStockKeys.filter((k) => !stockAck.has(k)).length;
    const dbUnread = stockNotifs.filter((n) => !n.is_read).length;
    return lowUnread + deadUnread + dbUnread;
  }, [lowStockKeys, deadStockKeys, stockAck, stockNotifs]);

  // Orders & Payments keys for read tracking
  const orderKeys = useMemo(() => pendingOrders.map((o) => `ord:${o.id}`), [pendingOrders]);
  const handoverKeys = useMemo(() => pendingHandovers.map((h) => `otp:${h.id}`), [pendingHandovers]);
  const overdueKeys = useMemo(
    () => overdueCustomers.map((c) => `due:${c.id}:${Math.round(c.current_khata_balance)}`),
    [overdueCustomers]
  );
  const hisaabKey = isOwner && pendingHisaabCount > 0 ? `hisaab:${pendingHisaabCount}` : null;

  const unreadOpsCount = useMemo(() => {
    const ordersUnread = orderKeys.filter((k) => !opsAck.has(k)).length;
    const handoversUnread = handoverKeys.filter((k) => !opsAck.has(k)).length;
    const overdueUnread = overdueKeys.filter((k) => !opsAck.has(k)).length;
    const hisaabUnread = hisaabKey && !opsAck.has(hisaabKey) ? pendingHisaabCount : 0;
    const dbUnread = opsNotifs.filter((n) => !n.is_read).length;
    return ordersUnread + handoversUnread + overdueUnread + hisaabUnread + priceAlerts.length + dbUnread;
  }, [orderKeys, handoverKeys, overdueKeys, hisaabKey, pendingHisaabCount, opsAck, opsNotifs, priceAlerts.length]);

  const unreadBroadcastCount = useMemo(
    () => broadcasts.filter((b) => !b.is_read).length,
    [broadcasts]
  );

  const totalBadge = unreadStockCount + unreadOpsCount + unreadBroadcastCount;

  const toggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setSoundMuted(next);
  };

  const acknowledgeStock = async (keys?: string[]) => {
    const next = new Set(stockAck);
    (keys ?? [...lowStockKeys, ...deadStockKeys]).forEach((k) => next.add(k));
    setStockAck(next);
    writeAckSet(stockAckKey, next);
    const unreadStockDb = stockNotifs.filter((n) => !n.is_read);
    if (!keys && unreadStockDb.length > 0) {
      setDbNotifs((prev) => prev.map((n) => (isStockNotif(n) ? { ...n, is_read: true } : n)));
      await Promise.all(unreadStockDb.map((n) => markStoreNotificationRead(n.id)));
    }
  };

  const acknowledgeOps = async (keys?: string[]) => {
    const next = new Set(opsAck);
    const allOpsKeys = [...orderKeys, ...handoverKeys, ...overdueKeys, ...(hisaabKey ? [hisaabKey] : [])];
    (keys ?? allOpsKeys).forEach((k) => next.add(k));
    setOpsAck(next);
    writeAckSet(opsAckKey, next);

    if (!keys) {
      if (priceAlerts.length > 0 && onMarkPriceAlertsRead) {
        await onMarkPriceAlertsRead();
      }
      const unreadOpsDb = opsNotifs.filter((n) => !n.is_read);
      if (unreadOpsDb.length > 0) {
        setDbNotifs((prev) =>
          prev.map((n) => (!isStockNotif(n) && n.category !== 'broadcast' ? { ...n, is_read: true } : n))
        );
        await Promise.all(unreadOpsDb.map((n) => markStoreNotificationRead(n.id)));
      }
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    setDbNotifs((prev) => prev.map((i) => (i.id === id ? { ...i, is_read: true } : i)));
    await markStoreNotificationRead(id);
  };

  const handleMarkBroadcastRead = async (id: string) => {
    setBroadcasts((prev) => prev.map((b) => (b.id === id ? { ...b, is_read: true } : b)));
    await markBroadcastRead(id, authUserId);
  };

  const handleMarkAllActiveTab = async () => {
    if (activeTab === 'stock') {
      await acknowledgeStock();
    } else if (activeTab === 'orders_payments') {
      await acknowledgeOps();
    } else {
      const unreadIds = broadcasts.filter((b) => !b.is_read).map((b) => b.id);
      if (unreadIds.length > 0) {
        setBroadcasts((prev) => prev.map((b) => ({ ...b, is_read: true })));
        await markAllBroadcastsRead(unreadIds, authUserId);
      }
    }
  };

  const handleMarkAllEverything = async () => {
    await Promise.all([
      acknowledgeStock(),
      acknowledgeOps(),
      (async () => {
        const unreadIds = broadcasts.filter((b) => !b.is_read).map((b) => b.id);
        if (unreadIds.length > 0) {
          setBroadcasts((prev) => prev.map((b) => ({ ...b, is_read: true })));
          await markAllBroadcastsRead(unreadIds, authUserId);
        }
      })(),
      markAllStoreNotificationsRead(storeId),
    ]);
  };

  const jumpTo = (page: 'inventory' | 'deadstock' | 'orders' | 'dispatches' | 'customers' | 'agencies') => {
    setOpen(false);
    onNavigate?.(page);
  };

  const activeTabUnread =
    activeTab === 'stock'
      ? unreadStockCount
      : activeTab === 'orders_payments'
      ? unreadOpsCount
      : unreadBroadcastCount;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('notif.title')}
        title="Notifications"
        className="relative min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 tactile-btn"
      >
        <Bell size={18} />
        {totalBadge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs tabular-nums">
            {totalBadge > 99 ? '99+' : totalBadge}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-12 z-50 w-[min(94vw,410px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
          {/* Header */}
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
                title={muted ? 'Sound Off (click to unmute)' : 'Sound On (click to mute)'}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} className="text-teal-700 dark:text-teal-400" />}
              </button>
              {(activeTabUnread > 0 || totalBadge > 0) && (
                <button
                  type="button"
                  onClick={() => void (activeTabUnread > 0 ? handleMarkAllActiveTab() : handleMarkAllEverything())}
                  className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  <CheckCheck size={14} /> {t('notif.markAllRead')}
                </button>
              )}
            </div>
          </div>

          {/* 3 Clean Section Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 p-1 gap-1">
            {[
              { id: 'stock' as const, label: 'Stock', count: unreadStockCount },
              { id: 'orders_payments' as const, label: 'Orders & Pay', count: unreadOpsCount },
              { id: 'announcements' as const, label: 'Announcements', count: unreadBroadcastCount },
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

          {/* Content Body */}
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {/* TAB 1: STOCK */}
            {activeTab === 'stock' && (
              <>
                {lowStockItems.length === 0 && deadStockItems.length === 0 && stockNotifs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    All inventory levels look healthy.
                  </div>
                ) : (
                  <>
                    {lowStockItems.length > 0 && (
                      <div className="px-4 py-3 space-y-2 bg-amber-50/40 dark:bg-amber-950/15">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <PackageX size={13} /> Low / Out of Stock ({lowStockItems.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => jumpTo('inventory')}
                            className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            Inventory <ChevronRight size={12} />
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {lowStockItems.slice(0, 6).map((item) => {
                            const key = `low:${item.id}:${item.current_stock}`;
                            const isUnread = !stockAck.has(key);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  void acknowledgeStock([key]);
                                  jumpTo('inventory');
                                }}
                                className="w-full flex items-center justify-between gap-2 text-xs text-left rounded-lg px-2 py-1 hover:bg-white/80 dark:hover:bg-slate-800/70"
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  {isUnread && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />}
                                  <span className="text-slate-700 dark:text-slate-200 truncate font-medium">
                                    {item.name}
                                  </span>
                                </span>
                                <span className="font-bold text-rose-600 dark:text-rose-400 shrink-0">
                                  {item.current_stock === 0 ? 'Out of stock' : `${item.current_stock} ${item.unit_type}`}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {deadStockItems.length > 0 && (
                      <div className="px-4 py-3 space-y-2 bg-rose-50/40 dark:bg-rose-950/15">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                            <Skull size={13} /> Slow / Dead Stock ({deadStockItems.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => jumpTo('deadstock')}
                            className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            Dead Stock <ChevronRight size={12} />
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {deadStockItems.slice(0, 5).map((item) => {
                            const key = `dead:${item.id}`;
                            const isUnread = !stockAck.has(key);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  void acknowledgeStock([key]);
                                  jumpTo('deadstock');
                                }}
                                className="w-full flex items-center justify-between gap-2 text-xs text-left rounded-lg px-2 py-1 hover:bg-white/80 dark:hover:bg-slate-800/70"
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  {isUnread && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0" />}
                                  <span className="text-slate-700 dark:text-slate-200 truncate font-medium">
                                    {item.name}
                                  </span>
                                </span>
                                <span className="text-[11px] font-bold text-slate-500 shrink-0">
                                  {daysAgo(item.last_movement_at)}d idle
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {stockNotifs.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => void handleMarkNotifRead(n.id)}
                        className={`w-full text-left px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                          !n.is_read ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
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
                )}
              </>
            )}

            {/* TAB 2: ORDERS & PAYMENTS */}
            {activeTab === 'orders_payments' && (
              <>
                {(!isOwner || pendingHisaabCount === 0) &&
                priceAlerts.length === 0 &&
                pendingOrders.length === 0 &&
                pendingHandovers.length === 0 &&
                overdueCustomers.length === 0 &&
                opsNotifs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No new order, payment, or ledger alerts.
                  </div>
                ) : (
                  <>
                    {isOwner && pendingHisaabCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (hisaabKey) void acknowledgeOps([hisaabKey]);
                          jumpTo('agencies');
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 ${
                          hisaabKey && !opsAck.has(hisaabKey) ? 'bg-teal-50/60 dark:bg-teal-950/20' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Clock size={15} className="text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {pendingHisaabCount} Pending Daily Summary Approval{pendingHisaabCount > 1 ? 's' : ''}
                            </p>
                            <p className="text-[11px] text-slate-500">Tap to review supplier &amp; expense approvals</p>
                          </div>
                        </div>
                        <ChevronRight size={14} className="text-slate-400 shrink-0" />
                      </button>
                    )}

                    {pendingHandovers.map((h) => {
                      const key = `otp:${h.id}`;
                      const isUnread = !opsAck.has(key);
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => {
                            void acknowledgeOps([key]);
                            jumpTo('dispatches');
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                            isUnread ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              Cash OTP Pending · {formatINR(h.amount)}
                            </span>
                            {isUnread && <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 mt-1" />}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Handed to driver {h.driver_name || 'Assigned'} — confirm handover OTP
                          </p>
                        </button>
                      );
                    })}

                    {pendingOrders.map((o) => {
                      const key = `ord:${o.id}`;
                      const isUnread = !opsAck.has(key);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => {
                            void acknowledgeOps([key]);
                            jumpTo('orders');
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                            isUnread ? 'bg-teal-50/40 dark:bg-teal-950/15' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <ShoppingCart size={13} className="text-teal-700 dark:text-teal-400" />
                              New Order #{o.order_number} · {formatINR(o.final_total)}
                            </span>
                            {isUnread && <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0 mt-1" />}
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {new Date(o.created_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                          </p>
                        </button>
                      );
                    })}

                    {priceAlerts.length > 0 && (
                      <div className="px-4 py-3 space-y-2 bg-slate-50/70 dark:bg-slate-800/30">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1">
                            <IndianRupee size={12} className="text-rose-600" /> Price Movements ({priceAlerts.length})
                          </span>
                          {onMarkPriceAlertsRead && (
                            <button
                              type="button"
                              onClick={() => void onMarkPriceAlertsRead()}
                              className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                        {priceAlerts.slice(0, 5).map((a) => (
                          <div key={a.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-700 dark:text-slate-300 truncate">{a.item?.name ?? 'Item'}</span>
                            <span className={`font-bold shrink-0 ${a.diff_amount >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {formatINR(a.old_price)} → {formatINR(a.new_price)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {overdueCustomers.map((c) => {
                      const key = `due:${c.id}:${Math.round(c.current_khata_balance)}`;
                      const isUnread = !opsAck.has(key);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            void acknowledgeOps([key]);
                            jumpTo('customers');
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                            isUnread ? 'bg-amber-50/40 dark:bg-amber-950/15' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                              Credit Limit Reached · {c.shop_name}
                            </span>
                            {isUnread && <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0 mt-1" />}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Due {formatINR(c.current_khata_balance)} (Limit {formatINR(c.credit_limit)})
                          </p>
                        </button>
                      );
                    })}

                    {opsNotifs.map((n) => (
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
                        {n.body && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">{n.body}</p>}
                        <p className="text-[10px] text-slate-400 mt-1">
                          {new Date(n.created_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                        </p>
                      </button>
                    ))}
                  </>
                )}
              </>
            )}

            {/* TAB 3: ANNOUNCEMENTS (Admin Broadcasts) */}
            {activeTab === 'announcements' && (
              <>
                {broadcasts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No platform announcements yet.
                  </div>
                ) : (
                  broadcasts.map((b) => (
                    <div
                      key={b.id}
                      className={`px-4 py-3 transition-colors ${
                        !b.is_read ? 'bg-teal-50/60 dark:bg-teal-950/20' : ''
                      }`}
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
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
