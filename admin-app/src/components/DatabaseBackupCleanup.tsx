import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Database, Download, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Badge, Button, Card, ConfirmDialog, useToast } from '@/components/ui';

type CleanupStats = {
  notifications_total: number;
  old_read_notifications: number;
  audit_logs_total: number;
  old_audit_logs: number;
  otp_verifications_total: number;
  expired_otps: number;
  saas_payments_archived_only: number;
  old_closed_orders_archived_only: number;
  old_closed_order_items_archived_only: number;
  active_stores_protected: number;
  inventory_rows_protected: number;
  customers_with_open_ledger_protected: number;
};
type ArchiveRow = Record<string, string | number | boolean | null>;
type ArchiveSection = { key: string; label: string; headers: string[] };

const ARCHIVE_SECTIONS: ArchiveSection[] = [
  { key: 'notifications', label: 'Notifications', headers: ['id', 'store_id', 'user_id', 'title', 'message', 'is_read', 'created_at'] },
  { key: 'audit_logs', label: 'Audit Logs', headers: ['id', 'store_id', 'actor_user_id', 'actor_id', 'action', 'entity_type', 'entity_id', 'created_at'] },
  { key: 'expired_otps', label: 'Expired OTPs', headers: ['id', 'phone', 'purpose', 'attempts', 'verified', 'expires_at', 'created_at', 'consumed_at'] },
  { key: 'saas_payments', label: 'SaaS Payments', headers: ['id', 'store_id', 'amount', 'status', 'created_at'] },
  { key: 'closed_orders', label: 'Closed Orders', headers: ['id', 'store_id', 'customer_id', 'order_number', 'status', 'final_total', 'created_at'] },
  { key: 'closed_order_items', label: 'Closed Order Items', headers: ['id', 'order_id', 'item_id', 'item_name_snapshot', 'quantity', 'line_total', 'created_at'] },
];

function safeCell(value: unknown): string | number | boolean | null {
  const serialized = value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
  if (typeof serialized === 'string' && /^[=+\-@]/.test(serialized)) return `'${serialized}`;
  if (typeof serialized === 'string' || typeof serialized === 'number' || typeof serialized === 'boolean' || serialized === null) return serialized;
  return String(serialized ?? '');
}

export function DatabaseBackupCleanup({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [stats, setStats] = useState<CleanupStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [purging, setPurging] = useState(false);
  const [archiveDownloaded, setArchiveDownloaded] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);

  const loadStats = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_storage_cleanup_stats');
    setLoading(false);
    if (error) return toastRef.current(error.message, 'error');
    setStats(data as CleanupStats);
    setArchiveDownloaded(false);
  }, [isSuperAdmin]);

  useEffect(() => { void loadStats(); }, [loadStats]);

  async function exportArchive() {
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.utils.book_new();
      for (const section of ARCHIVE_SECTIONS) {
        const records: ArchiveRow[] = [];
        const pageSize = 500;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.rpc('admin_export_archive_page', {
            p_section: section.key,
            p_offset: offset,
            p_limit: pageSize,
          });
          if (error) throw new Error(error.message);
          const page = (Array.isArray(data) ? data : []) as ArchiveRow[];
          records.push(...page);
          if (page.length < pageSize) break;
        }
        const keys = [...new Set([...section.headers, ...records.flatMap((record) => Object.keys(record))])];
        const rows = [keys, ...records.map((record) => keys.map((key) => safeCell(record[key])))];
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        sheet['!cols'] = keys.map((key) => ({ wch: Math.min(48, Math.max(14, key.length + 2)) }));
        XLSX.utils.book_append_sheet(workbook, sheet, section.label);
      }
      const date = new Date().toISOString().slice(0, 10);
      XLSX.writeFileXLSX(workbook, `KiranaFlow_Storage_Archive_${date}.xlsx`, { compression: true });
      setArchiveDownloaded(true);
      toastRef.current('Archive workbook downloaded. You can now purge eligible old logs.', 'success');
    } catch (err: unknown) {
      toastRef.current((err as Error).message || 'Could not export the archive.', 'error');
    } finally {
      setExporting(false);
    }
  }

  async function purgeOldLogs() {
    setPurging(true);
    const { data, error } = await supabase.rpc('admin_purge_old_logs');
    setPurging(false);
    setConfirmPurge(false);
    if (error) return toastRef.current(error.message, 'error');
    const result = data as { notifications_deleted?: number; audit_logs_deleted?: number; expired_otps_deleted?: number };
    toastRef.current(`Purged ${Number(result.notifications_deleted) || 0} old notifications, ${Number(result.audit_logs_deleted) || 0} audit logs and ${Number(result.expired_otps_deleted) || 0} expired OTP records.`, 'success');
    await loadStats();
  }

  if (!isSuperAdmin) return null;
  const statRows = [
    ['Notifications (all rows)', stats?.notifications_total],
    ['Read notifications eligible for purge (> 90 days)', stats?.old_read_notifications],
    ['Audit logs (all rows)', stats?.audit_logs_total],
    ['Audit logs eligible for purge (> 90 days)', stats?.old_audit_logs],
    ['OTP verification records (all rows)', stats?.otp_verifications_total],
    ['Expired OTP records eligible for purge', stats?.expired_otps],
    ['SaaS payments (archive only)', stats?.saas_payments_archived_only],
    ['Closed orders older than 90 days (archive only)', stats?.old_closed_orders_archived_only],
    ['Items from those closed orders (archive only)', stats?.old_closed_order_items_archived_only],
  ] as const;

  return (
    <>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"><Database size={19} /></div>
            <div><h2 className="font-bold text-slate-900 dark:text-white">Database Backup &amp; Cleanup</h2><p className="mt-1 text-xs text-slate-500">Export a dated archive before removing eligible old logs.</p></div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadStats()} loading={loading} icon={<RefreshCw size={14} />}>Refresh counts</Button>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {statRows.map(([label, count]) => (
            <div key={label} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <span className="text-xs text-slate-600 dark:text-slate-300">{label}</span>
              <Badge variant="slate">{loading ? '…' : Number(count ?? 0).toLocaleString()}</Badge>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
          <p className="flex items-center gap-1.5 font-semibold"><ShieldCheck size={14} /> Protected records</p>
          <p className="mt-1">Active stores: {Number(stats?.active_stores_protected ?? 0).toLocaleString()} · Inventory rows: {Number(stats?.inventory_rows_protected ?? 0).toLocaleString()} · Customers with open ledger balance: {Number(stats?.customers_with_open_ledger_protected ?? 0).toLocaleString()}</p>
          <p className="mt-1">Payments and closed orders are included in the archive and are never purged. Current inventory, stores, customer khata and supplier balances are preserved.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void exportArchive()} disabled={loading} loading={exporting} icon={<Download size={15} />}>Export Archive to Excel</Button>
          <Button variant="danger" onClick={() => setConfirmPurge(true)} disabled={!archiveDownloaded || loading || exporting || purging} loading={purging} icon={<Trash2 size={15} />}>Purge Old Logs (&gt; 90 Days / Expired OTPs)</Button>
          {archiveDownloaded && <Badge variant="emerald"><Archive size={12} /> Archive downloaded</Badge>}
        </div>
        {!archiveDownloaded && <p className="text-[11px] text-slate-500">Download the archive workbook to enable cleanup. Cleanup only removes read notifications, audit logs older than 90 days, and expired OTP records.</p>}
      </Card>
      <ConfirmDialog
        isOpen={confirmPurge}
        onClose={() => setConfirmPurge(false)}
        onConfirm={() => void purgeOldLogs()}
        title="Purge eligible old logs?"
        message="This permanently deletes only read notifications and audit logs older than 90 days, plus expired OTP records. The archive was exported first. Payments, orders, stores, inventory, customer ledger balances and supplier balances are preserved."
        confirmText="Purge old logs"
        variant="danger"
        loading={purging}
        requiredConfirmInput="PURGE"
        confirmInputPlaceholder="Type PURGE to continue"
      />
    </>
  );
}
