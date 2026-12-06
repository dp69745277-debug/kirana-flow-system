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
    // ignore audio block
  }
}

export async function fetchCustomerNotifications(
  storeId: string,
  customerId: string,
  phone: string
): Promise<AppNotification[]> {
  const { data, error } = await supabase.rpc('get_customer_notifications', {
    p_store_id: storeId,
    p_customer_id: customerId,
    p_phone: phone,
  });
  if (error || !Array.isArray(data)) return [];
  return data as AppNotification[];
}

export async function markCustomerNotificationsRead(
  storeId: string,
  customerId: string,
  phone: string,
  notificationId?: string
): Promise<void> {
  await supabase.rpc('mark_customer_notifications_read', {
    p_store_id: storeId,
    p_customer_id: customerId,
    p_phone: phone,
    p_notification_id: notificationId ?? null,
  });
}

export async function fetchCustomerBroadcasts(
  storeId: string,
  customerId: string,
  phone: string
): Promise<AdminBroadcast[]> {
  const { data, error } = await supabase.rpc('get_customer_broadcasts', {
    p_store_id: storeId,
    p_customer_id: customerId,
    p_phone: phone,
  });
  if (error || !Array.isArray(data)) return [];
  return data as AdminBroadcast[];
}

export async function markCustomerBroadcastsRead(
  storeId: string,
  customerId: string,
  phone: string,
  broadcastId?: string
): Promise<void> {
  await supabase.rpc('mark_customer_broadcasts_read', {
    p_store_id: storeId,
    p_customer_id: customerId,
    p_phone: phone,
    p_broadcast_id: broadcastId ?? null,
  });
}
