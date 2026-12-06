import React, { useCallback, useEffect, useState } from 'react';
import {
  Megaphone,
  Send,
  Trash2,
  RefreshCw,
  Users,
  Clock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import type { AdminBroadcast, BroadcastAudience, BroadcastPriority } from '@/lib/types';
import {
  Card,
  Button,
  Input,
  Label,
  Textarea,
  Select,
  Badge,
  ClickSpark,
  useToast,
} from '@/components/ui';
import { formatDateTime } from '@/lib/format';

export const AUDIENCE_OPTIONS: Array<{
  value: BroadcastAudience;
  label: string;
  badgeVariant: 'emerald' | 'blue' | 'purple' | 'amber' | 'slate';
}> = [
  { value: 'all', label: 'All Users', badgeVariant: 'emerald' },
  { value: 'owner_all', label: 'All Store Owners', badgeVariant: 'blue' },
  { value: 'retail', label: 'Retail Only', badgeVariant: 'emerald' },
  { value: 'wholesale', label: 'Wholesale Only', badgeVariant: 'blue' },
  { value: 'hybrid', label: 'Hybrid Only', badgeVariant: 'purple' },
  { value: 'mandi', label: 'Mandi Only', badgeVariant: 'amber' },
  { value: 'customer', label: 'Customers', badgeVariant: 'slate' },
  { value: 'partner', label: 'Partners', badgeVariant: 'purple' },
];

export const AUDIENCE_LABEL: Record<BroadcastAudience, { label: string; variant: 'emerald' | 'blue' | 'purple' | 'amber' | 'slate' }> =
  AUDIENCE_OPTIONS.reduce(
    (acc, opt) => ({ ...acc, [opt.value]: { label: opt.label, variant: opt.badgeVariant } }),
    {} as Record<BroadcastAudience, { label: string; variant: 'emerald' | 'blue' | 'purple' | 'amber' | 'slate' }>
  );

export const BroadcastsScreen: React.FC = () => {
  const { toast } = useToast();
  const { user, admin } = useAdminAuth();

  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetAudience, setTargetAudience] = useState<BroadcastAudience>('all');
  const [priority, setPriority] = useState<BroadcastPriority>('normal');

  const fetchBroadcasts = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('admin_broadcasts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      setBroadcasts((data as AdminBroadcast[]) || []);
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to load broadcasts', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchBroadcasts();
  }, [fetchBroadcasts]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast('Enter both title and message', 'error');
      return;
    }
    if (!admin) {
      toast('Admin access required', 'error');
      return;
    }

    try {
      setSending(true);
      const { data, error } = await supabase
        .from('admin_broadcasts')
        .insert({
          title: title.trim(),
          message: message.trim(),
          target_audience: targetAudience,
          priority,
          created_by: user?.id ?? null,
        })
        .select('*')
        .single();

      if (error) throw error;

      if (data) {
        setBroadcasts((prev) => [data as AdminBroadcast, ...prev]);
      }
      setTitle('');
      setMessage('');
      setTargetAudience('all');
      setPriority('normal');
      toast('Broadcast sent live!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to send broadcast', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setDeletingId(id);
      const { error } = await supabase.from('admin_broadcasts').delete().eq('id', id);
      if (error) throw error;
      setBroadcasts((prev) => prev.filter((b) => b.id !== id));
      toast('Broadcast deleted', 'info');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to delete broadcast', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <span>Broadcasts</span>
            <Badge variant="emerald" size="sm">
              {broadcasts.length} Sent
            </Badge>
          </h1>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void fetchBroadcasts()}
          loading={loading}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh
        </Button>
      </div>

      {/* Broadcast Composer */}
      <Card className="p-5 sm:p-6">
        <div className="flex items-center gap-2.5 pb-3 mb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
            <Megaphone className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Send Announcement
            </h2>
          </div>
        </div>

        <form onSubmit={handleSend} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lg:col-span-2">
              <Label required>Title</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Scheduled Update / New Wholesale Feature"
                maxLength={120}
                required
              />
            </div>

            <div>
              <Label required>Target Audience</Label>
              <Select
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value as BroadcastAudience)}
              >
                {AUDIENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label>Priority</Label>
              <Select
                value={priority}
                onChange={(e) => setPriority(e.target.value as BroadcastPriority)}
              >
                <option value="normal">Normal</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </Select>
            </div>
          </div>

          <div>
            <Label required>Message</Label>
            <Textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your clear announcement message..."
              maxLength={1000}
              required
            />
          </div>

          <div className="flex justify-end">
            <ClickSpark>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={sending}
                icon={<Send className="w-4 h-4" />}
              >
                Send Broadcast
              </Button>
            </ClickSpark>
          </div>
        </form>
      </Card>

      {/* Sent History */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-400" />
            Broadcast History
          </h2>
        </div>

        {loading ? (
          <p className="text-xs text-slate-400 py-6 text-center">Loading broadcasts...</p>
        ) : broadcasts.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            No broadcasts sent yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {broadcasts.map((b) => {
              const aud = AUDIENCE_LABEL[b.target_audience] ?? { label: b.target_audience, variant: 'slate' as const };
              return (
                <div key={b.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">{b.title}</span>
                      <Badge variant={aud.variant} size="xs">
                        {aud.label}
                      </Badge>
                      {b.priority !== 'normal' && (
                        <Badge variant={b.priority === 'urgent' ? 'rose' : 'amber'} size="xs">
                          {b.priority.toUpperCase()}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {b.message}
                    </p>
                    <p className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatDateTime(b.created_at)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === b.id}
                    onClick={() => void handleDelete(b.id)}
                    title="Delete Broadcast"
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};
