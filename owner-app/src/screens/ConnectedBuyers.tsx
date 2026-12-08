import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Handshake,
  Plus,
  Copy,
  Check,
  Phone,
  MessageCircle,
  Search,
  MapPin,
  CheckCircle2,
  XCircle,
  Trash2,
  Clock,
  Store as StoreIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import {
  Button,
  Input,
  Label,
  Card,
  Badge,
  Modal,
  ConfirmDialog,
  EmptyState,
  Spinner,
  useToast,
  AnimatedContent,
  ClickSpark,
} from '@/components/ui';
import { formatINR, formatDateTime, waLink } from '@/lib/format';
import type { ConnectedStoreSummary, StoreConnection } from '@/lib/types';

export default function ConnectedBuyers() {
  const { store, isOwner } = useApp();
  const { show, node: toastNode } = useToast();

  const [loading, setLoading] = useState(true);
  const [connections, setConnections] = useState<StoreConnection[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<Array<{ id: string; buyer_store_id: string; amount: number; payment_method: 'cash' | 'bank'; notes: string | null; requested_at: string }>>([]);
  const [reviewingPaymentId, setReviewingPaymentId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  // Add Wholesaler modal state
  const [addOpen, setAddOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [previewStore, setPreviewStore] = useState<ConnectedStoreSummary | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);

  const [actingId, setActingId] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<StoreConnection | null>(null);

  const loadConnections = useCallback(async () => {
    if (!store) return;
    setLoading(true);
    const [{ data, error }, requests] = await Promise.all([
      supabase.rpc('get_store_connections', { p_store_id: store.id }),
      supabase.from('buyer_payment_requests').select('id,buyer_store_id,amount,payment_method,notes,requested_at')
        .eq('mandi_store_id', store.id).eq('status', 'pending').order('requested_at', { ascending: false }),
    ]);
    setLoading(false);
    if (error) {
      show(error.message, true);
      return;
    }
    setConnections(Array.isArray(data) ? (data as StoreConnection[]) : []);
    setPaymentRequests((requests.data ?? []) as typeof paymentRequests);
  }, [store]);

  useEffect(() => {
    void loadConnections();
    if (!store) return;
    const ch = supabase
      .channel(`mandi-connections-${store.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_connections', filter: `mandi_store_id=eq.${store.id}` },
        () => void loadConnections()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'buyer_payment_requests', filter: `mandi_store_id=eq.${store.id}` },
        () => void loadConnections()
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [store, loadConnections]);

  const incomingPending = useMemo(
    () => connections.filter((c) => c.status === 'pending' && c.initiated_by === 'buyer'),
    [connections]
  );
  const sentPending = useMemo(
    () => connections.filter((c) => c.status === 'pending' && c.initiated_by === 'mandi'),
    [connections]
  );
  const approved = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((c) => {
      if (c.status !== 'approved') return false;
      if (!q) return true;
      const b = c.buyer_store;
      return (
        b?.shop_name?.toLowerCase().includes(q) ||
        b?.owner_name?.toLowerCase().includes(q) ||
        b?.store_code?.toLowerCase().includes(q) ||
        b?.city?.toLowerCase().includes(q) ||
        b?.phone?.includes(q)
      );
    });
  }, [connections, search]);

  if (!store) return null;

  async function handleLookupCode() {
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return;
    setLookupBusy(true);
    setLookupError('');
    setPreviewStore(null);
    const { data, error } = await supabase.rpc('find_store_by_code', {
      p_store_code: clean,
    });
    setLookupBusy(false);
    if (error) {
      setLookupError(error.message);
      return;
    }
    if (!data) {
      setLookupError(`No active store found with ID "${clean}".`);
      return;
    }
    const found = data as ConnectedStoreSummary;
    if (found.id === store!.id) {
      setLookupError('You cannot link your own store ID.');
      return;
    }
    const foundType = found.store_type?.toLowerCase();
    if (!['retail', 'wholesale', 'mix', 'hybrid'].includes(foundType)) {
      setLookupError(`"${found.shop_name}" is a ${found.store_type.toUpperCase()} store. Only Retail, Wholesale, or Hybrid buyers can be linked.`);
      return;
    }
    setPreviewStore(found);
  }

  async function handleSendRequest() {
    if (!store) return;
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return show('Enter buyer Store ID', true);
    setRequestBusy(true);
    const { error } = await supabase.rpc('request_store_connection', {
      p_caller_store_id: store.id,
      p_target_store_code: clean,
    });
    setRequestBusy(false);
    if (error) return show(error.message, true);
    show('Connection request sent!');
    setAddOpen(false);
    setCodeInput('');
    setPreviewStore(null);
    setLookupError('');
    await loadConnections();
  }

  async function handleRespond(connectionId: string, action: 'approved' | 'rejected') {
    if (!store) return;
    setActingId(connectionId);
    const { error } = await supabase.rpc('respond_store_connection', {
      p_caller_store_id: store.id,
      p_connection_id: connectionId,
      p_action: action,
    });
    setActingId(null);
    if (error) return show(error.message, true);
    show(action === 'approved' ? 'Buyer linked & ledger synced!' : 'Connection updated');
    setDisconnectTarget(null);
    await loadConnections();
  }

  async function reviewDirectPayment(requestId: string, action: 'confirmed' | 'rejected') {
    setReviewingPaymentId(requestId);
    const { error } = await supabase.rpc('review_buyer_direct_payment', { p_request_id: requestId, p_action: action });
    setReviewingPaymentId(null);
    if (error) return show(error.message, true);
    show(action === 'confirmed' ? 'Payment confirmed and buyer Khata credited.' : 'Payment report declined.');
    await loadConnections();
  }

  function copyOwnId() {
    void navigator.clipboard.writeText(store!.store_code);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
    show('Store ID copied!');
  }

  return (
    <div className="space-y-4">
      {toastNode}

      {isOwner && paymentRequests.length > 0 && (
        <Card className="space-y-3 border-amber-300/70 bg-amber-50/50 p-4 dark:border-amber-900 dark:bg-amber-950/20">
          <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-extrabold text-slate-900 dark:text-white">Direct Payment Reports</h2><Badge variant="amber" size="xs">{paymentRequests.length} pending</Badge></div>
          {paymentRequests.map((request) => {
            const buyer = connections.find((connection) => connection.buyer_store_id === request.buyer_store_id)?.buyer_store;
            return <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 dark:border-amber-900 dark:bg-slate-900">
              <div><p className="text-xs font-bold text-slate-900 dark:text-white">{buyer?.shop_name || 'Connected buyer'} · {formatINR(Number(request.amount))} · {request.payment_method.toUpperCase()}</p><p className="text-[11px] text-slate-500">{request.notes || 'Payment reported by buyer'} · {formatDateTime(request.requested_at)}</p></div>
              <div className="flex gap-2"><Button size="sm" onClick={() => void reviewDirectPayment(request.id, 'confirmed')} disabled={reviewingPaymentId === request.id} loading={reviewingPaymentId === request.id}>Confirm &amp; Credit</Button><Button size="sm" variant="outline" onClick={() => void reviewDirectPayment(request.id, 'rejected')} disabled={reviewingPaymentId === request.id}>Decline</Button></div>
            </div>;
          })}
        </Card>
      )}

      {/* Top Store ID Share + Primary CTA */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Your Store ID</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xl font-extrabold font-mono text-slate-900 dark:text-slate-100 tracking-wide">
              {store.store_code}
            </span>
            <button
              type="button"
              onClick={copyOwnId}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-teal-700"
              title="Copy Store ID"
            >
              {copiedId ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
            </button>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Share this ID with buyers to connect and place orders.
          </p>
        </div>
        <Button
          onClick={() => {
            setCodeInput('');
            setPreviewStore(null);
            setLookupError('');
            setAddOpen(true);
          }}
          className="min-h-[48px] px-4 bg-brand text-white font-bold shadow-sm tactile-btn"
        >
          <Plus size={17} /> Add Wholesaler
        </Button>
      </Card>

      {loading ? (
        <Spinner label="Loading connected buyers…" />
      ) : (
        <>
          {/* Incoming Buyer Link Requests */}
          {incomingPending.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Incoming Buyer Requests ({incomingPending.length})
              </h3>
              {incomingPending.map((c) => {
                const b = c.buyer_store;
                return (
                  <Card
                    key={c.id}
                    className="p-4 border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{b?.shop_name}</span>
                        <Badge tone="blue">{b?.store_type === 'mix' ? 'Hybrid' : 'Wholesale'}</Badge>
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          {b?.store_code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        {b?.owner_name} · +91 {b?.phone}
                        {b?.city ? ` · ${b.city}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => void handleRespond(c.id, 'rejected')}
                        disabled={actingId === c.id}
                        className="min-h-[44px] text-rose-700"
                      >
                        <XCircle size={15} /> Decline
                      </Button>
                      <ClickSpark sparkColor="#10b981">
                        <Button
                          onClick={() => void handleRespond(c.id, 'approved')}
                          disabled={actingId === c.id}
                          className="min-h-[44px] bg-brand text-white font-bold"
                        >
                          <CheckCircle2 size={15} /> Approve
                        </Button>
                      </ClickSpark>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Sent Pending Invites */}
          {sentPending.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Pending Sent Invites ({sentPending.length})
              </h3>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {sentPending.map((c) => {
                  const b = c.buyer_store;
                  return (
                    <Card key={c.id} className="p-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {b?.shop_name}
                          </span>
                          <Badge tone="amber">
                            <Clock size={11} className="mr-1" /> Pending
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          {b?.store_code} · +91 {b?.phone}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        onClick={() => void handleRespond(c.id, 'rejected')}
                        disabled={actingId === c.id}
                        className="text-xs text-slate-500 hover:text-rose-600"
                      >
                        Cancel
                      </Button>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}

          {/* Search & Approved List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Approved Buyers ({approved.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search buyer name or ID…"
                  className="pl-9"
                />
              </div>
            </div>

            {approved.length === 0 ? (
              <EmptyState
                icon={<Handshake size={34} />}
                title="No connected buyers yet"
                message='Click "+ Add Wholesaler" and enter a Wholesaler or Hybrid Store ID (e.g. KRN-XXXXXX) to link them.'
              />
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {approved.map((c, idx) => {
                  const b = c.buyer_store;
                  if (!b) return null;
                  return (
                    <AnimatedContent key={c.id} index={idx}>
                      <Card className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            {b.photo_url ? (
                              <img
                                src={b.photo_url}
                                alt={b.shop_name}
                                className="h-11 w-11 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="h-11 w-11 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                                <StoreIcon size={20} />
                              </div>
                            )}
                            <div className="min-w-0">
                              <h4 className="font-bold text-slate-900 dark:text-slate-100 truncate">{b.shop_name}</h4>
                              <p className="text-xs text-slate-500 truncate">{b.owner_name}</p>
                            </div>
                          </div>
                          <Badge tone="green">
                            {b.store_type === 'mix' ? 'Hybrid' : b.store_type === 'retail' ? 'Retail' : 'Wholesale'}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                            {b.store_code}
                          </span>
                          {(b.city || b.state) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} className="text-slate-400" />
                              {[b.city, b.state].filter(Boolean).join(', ')}
                            </span>
                          )}
                          <span className="text-slate-400">· Linked {formatDateTime(c.created_at)}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <a href={`tel:+91${b.phone}`}>
                            <Button variant="secondary" className="!py-1.5 !px-3 text-xs">
                              <Phone size={13} /> Call
                            </Button>
                          </a>
                          <a
                            href={waLink(
                              b.whatsapp_number || b.phone,
                              `Namaste ${b.owner_name} ji! Connected via ${store.shop_name} (${store.store_code}).`
                            )}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Button variant="secondary" className="!py-1.5 !px-3 text-xs text-emerald-700 dark:text-emerald-300">
                              <MessageCircle size={13} /> WhatsApp
                            </Button>
                          </a>
                          <Button
                            variant="ghost"
                            onClick={() => setDisconnectTarget(c)}
                            className="ml-auto !py-1.5 !px-2.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 size={13} /> Disconnect
                          </Button>
                        </div>
                      </Card>
                    </AnimatedContent>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add Wholesaler Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Buyer Store"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Enter the Store ID of a registered Retail, Wholesale, or Hybrid store (e.g., <span className="font-mono font-bold">KRN-102945</span>).
          </p>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label required>Buyer Store ID</Label>
              <Input
                placeholder="e.g. KRN-XXXXXX"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  setPreviewStore(null);
                  setLookupError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && void handleLookupCode()}
                className="font-mono uppercase"
              />
            </div>
            <div className="pt-6">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleLookupCode()}
                disabled={lookupBusy || !codeInput.trim()}
                className="min-h-[42px]"
              >
                {lookupBusy ? 'Finding…' : 'Lookup'}
              </Button>
            </div>
          </div>

          {lookupError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {lookupError}
            </div>
          )}

          {previewStore && (
            <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-slate-100">{previewStore.shop_name}</span>
                <Badge tone="teal">
                  {previewStore.store_type === 'mix' ? 'Hybrid' : previewStore.store_type === 'retail' ? 'Retail' : 'Wholesale'}
                </Badge>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Owner: {previewStore.owner_name} · Code: <span className="font-mono font-bold">{previewStore.store_code}</span>
              </p>
              {(previewStore.city || previewStore.state) && (
                <p className="text-xs text-slate-500">
                  {[previewStore.city, previewStore.state].filter(Boolean).join(', ')}
                </p>
              )}
            </div>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <ClickSpark sparkColor="#10b981">
              <Button
                onClick={() => void handleSendRequest()}
                disabled={requestBusy || !codeInput.trim()}
                className="min-h-[48px] px-5 bg-brand text-white font-bold"
              >
                {requestBusy ? 'Connecting…' : 'Send Connection Invite'}
              </Button>
            </ClickSpark>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!disconnectTarget}
        onClose={() => setDisconnectTarget(null)}
        onConfirm={() => {
          if (disconnectTarget) void handleRespond(disconnectTarget.id, 'rejected');
        }}
        title="Disconnect Buyer?"
        message={`Remove B2B link with ${disconnectTarget?.buyer_store?.shop_name ?? 'this buyer'}? Past orders & Ledger balances remain untouched.`}
        confirmLabel="Disconnect"
      />
    </div>
  );
}
