import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Volume2, VolumeX } from 'lucide-react';
import {
  fetchStoreNotifications,
  isSoundMuted,
  markAllStoreNotificationsRead,
  markStoreNotificationRead,
  setSoundMuted,
  subscribeStoreNotifications,
} from '../services/notifications';
import type { AppNotification } from '../lib/types';
import { useLanguage } from '../context/LanguageContext';

export function NotificationBell({ storeId }: { storeId: string }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [muted, setMutedState] = useState<boolean>(isSoundMuted);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void fetchStoreNotifications(storeId).then((rows) => {
      if (active) setItems(rows);
    });
    const unsub = subscribeStoreNotifications(storeId, (notif) => {
      setItems((prev) => [notif, ...prev.filter((i) => i.id !== notif.id)].slice(0, 40));
    });
    return () => {
      active = false;
      unsub();
    };
  }, [storeId]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const unreadCount = items.filter((n) => !n.is_read).length;

  const toggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setSoundMuted(next);
  };

  const handleMarkRead = async (id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, is_read: true } : i)));
    await markStoreNotificationRead(id);
  };

  const handleMarkAll = async () => {
    setItems((prev) => prev.map((i) => ({ ...i, is_read: true })));
    await markAllStoreNotificationsRead(storeId);
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
        title={muted ? 'Sound Off' : 'Sound On'}
        className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 tactile-btn"
      >
        {muted ? <VolumeX size={16} className="text-slate-400" /> : <Volume2 size={16} className="text-teal-700 dark:text-teal-400" />}
      </button>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('notif.title')}
        className="relative min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 tactile-btn"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-12 z-50 w-[min(92vw,360px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-[#FAF9F6] dark:bg-slate-950">
            <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              {t('notif.title')} ({unreadCount})
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
              >
                <CheckCheck size={14} /> {t('notif.markAllRead')}
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">{t('notif.empty')}</div>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void handleMarkRead(n.id)}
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
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
