import { supabase } from '../lib/supabase';
import type { AdminBroadcast, AppNotification } from '../lib/types';

export type ServiceMode = 'dev' | 'live';
export const MODE: ServiceMode = import.meta.env.VITE_PUSH_MODE === 'live' ? 'live' : 'dev';

const MUTE_KEY = 'vf_sound_muted';

export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function playNotificationChime(kind: 'alert' | 'success' | 'tap' = 'alert'): void {
  if (isSoundMuted()) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (kind === 'tap') {
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (kind === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.09);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.26);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(987.77, now + 0.11);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.31);
    }
  } catch {
    // ignore browser audio restriction errors
  }
}

export async function fetchStoreNotifications(storeId: string): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('store_id', storeId)
    .in('recipient_role', ['owner', 'staff'])
    .order('created_at', { ascending: false })
    .limit(40);
  if (error || !data) return [];
  return data as AppNotification[];
}

export async function markStoreNotificationRead(notificationId: string): Promise<void> {
  await supabase.from('notifications').update({ is_read: true }).eq('id', notificationId);
}

export async function markAllStoreNotificationsRead(storeId: string): Promise<void> {
  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('store_id', storeId)
    .eq('is_read', false);
}

export function subscribeStoreNotifications(
  storeId: string,
  onNewNotification: (notif: AppNotification) => void
): () => void {
  const channel = supabase
    .channel(`store-notif-${storeId}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `store_id=eq.${storeId}`,
      },
      (payload) => {
        const row = payload.new as AppNotification;
        if (row.recipient_role === 'owner' || row.recipient_role === 'staff') {
          playNotificationChime(row.type === 'cash_otp' ? 'alert' : 'success');
          onNewNotification(row);
        }
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export async function fetchStoreBroadcasts(userId?: string | null): Promise<AdminBroadcast[]> {
  const { data: broadcasts, error } = await supabase
    .from('admin_broadcasts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(40);
  if (error || !broadcasts) return [];

  let readMap = new Map<string, string>();
  if (userId) {
    const { data: reads } = await supabase
      .from('broadcast_reads')
      .select('broadcast_id, read_at')
      .eq('user_id', userId);
    if (Array.isArray(reads)) {
      readMap = new Map(reads.map((r: { broadcast_id: string; read_at: string }) => [r.broadcast_id, r.read_at]));
    }
  }

  return (broadcasts as AdminBroadcast[]).map((b) => ({
    ...b,
    is_read: readMap.has(b.id),
    read_at: readMap.get(b.id) ?? null,
  }));
}

export async function markBroadcastRead(broadcastId: string, userId?: string | null): Promise<void> {
  if (!userId) return;
  await supabase
    .from('broadcast_reads')
    .upsert({ broadcast_id: broadcastId, user_id: userId }, { onConflict: 'broadcast_id,user_id' });
}

export async function markAllBroadcastsRead(broadcastIds: string[], userId?: string | null): Promise<void> {
  if (!userId || broadcastIds.length === 0) return;
  const rows = broadcastIds.map((broadcast_id) => ({ broadcast_id, user_id: userId }));
  await supabase.from('broadcast_reads').upsert(rows, { onConflict: 'broadcast_id,user_id' });
}

export function subscribeStoreBroadcasts(onBroadcastChange: () => void): () => void {
  const channel = supabase
    .channel(`owner-admin-broadcasts-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_broadcasts' }, (payload) => {
      if (payload.eventType === 'INSERT') {
        playNotificationChime('alert');
      }
      onBroadcastChange();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Plug-and-play FCM / Capacitor Push Token registration hook.
 * Safe in Web dev mode; automatically stores tokens for push workers in live mode.
 */
export async function registerPushToken(params: {
  storeId: string;
  userId?: string | null;
  token: string;
  platform?: 'web' | 'android' | 'ios';
}): Promise<void> {
  if (!params.token) return;
  await supabase.from('push_tokens').upsert(
    {
      store_id: params.storeId,
      user_id: params.userId ?? null,
      platform: params.platform ?? 'web',
      token: params.token,
      is_active: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'token' }
  );
}
