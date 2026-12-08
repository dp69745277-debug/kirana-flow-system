import { useEffect, useState } from 'react';
import { FileScan, LoaderCircle, Plus, Trash2, Upload } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { supabase } from '@/lib/supabase';
import { queueGoogleSheetSync } from '@/lib/googleSheets';
import { Button, Input, Label, Modal, useToast } from '@/components/ui';

type BillItem = { id: string; name: string; quantity: string; unit: string; rate: string; gstPercent: string };
type ConfirmResult = {
  supplier_name: string;
  invoice_number: string | null;
  supplier_balance_added: number;
  transactions: Array<{ id: string; itemName: string; quantity: number; unit: string; rate: number; gstPercent: number; amount: number }>;
};

const SUPPLIER_HEADERS = ['Record Key', 'Record Type', 'Supplier', 'Phone', 'Current Balance', 'Date', 'Item / Detail', 'Quantity', 'Unit Price', 'GST %', 'Invoice No.', 'Amount', 'Payment Status', 'Notes'];

export function ScanPurchaseBillModal({
  open,
  onClose,
  onConfirmed,
}: {
  open: boolean;
  onClose: () => void;
  onConfirmed: () => void | Promise<void>;
}) {
  const { store, isOwner } = useApp();
  const { show, node: toastNode } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [scanning, setScanning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [lineItems, setLineItems] = useState<BillItem[]>([]);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setSupplierName('');
      setInvoiceNumber('');
      setLineItems([]);
      setScanning(false);
      setConfirming(false);
    }
  }, [open]);

  async function scanBill() {
    if (!store || !file || !isOwner) return;
    if (file.size > 8 * 1024 * 1024) return show('Choose an invoice under 8 MB for a faster scan.', true);
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      return show('Upload a PDF, JPG, PNG or WebP invoice.', true);
    }

    setScanning(true);
    try {
      const formData = new FormData();
      formData.append('file', file, file.name);
      formData.append('storeId', store.id);
      const { data, error } = await supabase.functions.invoke('scan-purchase-bill', { body: formData });
      if (error) throw error;
      if (!data || !Array.isArray(data.items)) throw new Error(data?.error || 'The invoice could not be read. Try a clearer photo.');
      setSupplierName(String(data.supplierName ?? ''));
      setInvoiceNumber(String(data.invoiceNumber ?? ''));
      setLineItems(data.items.map((item: Record<string, unknown>, index: number) => ({
        id: `bill-line-${index}-${crypto.randomUUID()}`,
        name: String(item.name ?? ''),
        quantity: String(item.quantity ?? ''),
        unit: String(item.unit ?? 'Pcs'),
        rate: String(item.rate ?? ''),
        gstPercent: String(item.gstPercent ?? 0),
      })));
      show(`Found ${data.items.length} line item${data.items.length === 1 ? '' : 's'}. Review before adding stock.`);
    } catch (err: unknown) {
      show((err as Error).message || 'Could not scan this purchase bill.', true);
    } finally {
      setScanning(false);
    }
  }

  function updateItem(id: string, field: keyof Omit<BillItem, 'id'>, value: string) {
    setLineItems((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item));
  }

  async function confirmBill() {
    if (!store || !isOwner) return;
    if (!supplierName.trim()) return show('Enter the supplier name from the invoice.', true);
    const cleanItems = lineItems.map((item) => ({
      name: item.name.trim(),
      quantity: Number(item.quantity),
      unit: item.unit.trim(),
      rate: Number(item.rate),
      gstPercent: Number(item.gstPercent),
    }));
    if (cleanItems.length === 0 || cleanItems.some((item) => !item.name || !item.quantity || item.quantity <= 0 || !item.unit || !Number.isFinite(item.rate) || item.rate < 0 || !Number.isFinite(item.gstPercent) || item.gstPercent < 0 || item.gstPercent > 100)) {
      return show('Check every line: item, positive quantity, unit, rate and GST from 0–100%.', true);
    }

    setConfirming(true);
    try {
      const { data, error } = await supabase.rpc('confirm_purchase_bill', {
        p_store_id: store.id,
        p_supplier_name: supplierName.trim(),
        p_invoice_number: invoiceNumber.trim() || null,
        p_items: cleanItems,
      });
      if (error) throw error;
      const result = data as ConfirmResult;
      const recordedAt = new Date().toISOString();
      if (store.google_sheet_webhook_url) {
        for (const transaction of result.transactions ?? []) {
          const rowKey = `SupplierPurchase:${transaction.id}`;
          queueGoogleSheetSync(store.id, 'Suppliers', SUPPLIER_HEADERS, [
            rowKey, 'Stock / Bill', result.supplier_name, '', '', recordedAt,
            transaction.itemName, transaction.quantity, transaction.rate,
            transaction.gstPercent, result.invoice_number ?? '', transaction.amount,
            'Added to Agency Balance', 'AI scanned purchase bill',
          ], rowKey);
        }
      }
      show(`Stock and supplier balance updated by ₹${Number(result.supplier_balance_added).toLocaleString('en-IN')}.`);
      await onConfirmed();
      onClose();
    } catch (err: unknown) {
      show((err as Error).message || 'Could not add this bill to stock.', true);
    } finally {
      setConfirming(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Scan Purchase Bill" wide size="lg">
      {toastNode}
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Upload or photograph the distributor invoice</p>
          <p className="mt-1 text-xs text-slate-500">The image/PDF is processed for this scan and is not saved to your store.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <Upload size={15} />
              <span className="max-w-[230px] truncate">{file?.name ?? 'Choose invoice file'}</span>
              <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </label>
            <Button onClick={() => void scanBill()} disabled={!file || scanning || confirming} loading={scanning} icon={scanning ? <LoaderCircle className="animate-spin" size={15} /> : <FileScan size={15} />}>
              {scanning ? 'Reading invoice…' : 'Scan bill'}
            </Button>
            {file && <span className="text-[11px] text-slate-500">{(file.size / 1024 / 1024).toFixed(1)} MB</span>}
          </div>
        </div>

        {lineItems.length > 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label required>Supplier Name</Label><Input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} /></div>
              <div><Label>Invoice Number</Label><Input value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} /></div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="min-w-[760px] w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-900"><tr><th className="p-2">Item</th><th className="p-2">Qty</th><th className="p-2">Unit</th><th className="p-2">Rate ₹</th><th className="p-2">GST %</th><th className="w-10 p-2" /></tr></thead>
                <tbody>
                  {lineItems.map((item) => (
                    <tr key={item.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="min-w-48 p-2"><Input value={item.name} onChange={(event) => updateItem(item.id, 'name', event.target.value)} /></td>
                      <td className="w-24 p-2"><Input type="number" min="0.001" step="any" value={item.quantity} onChange={(event) => updateItem(item.id, 'quantity', event.target.value)} /></td>
                      <td className="w-28 p-2"><Input value={item.unit} onChange={(event) => updateItem(item.id, 'unit', event.target.value)} /></td>
                      <td className="w-28 p-2"><Input type="number" min="0" step="any" value={item.rate} onChange={(event) => updateItem(item.id, 'rate', event.target.value)} /></td>
                      <td className="w-24 p-2"><Input type="number" min="0" max="100" step="any" value={item.gstPercent} onChange={(event) => updateItem(item.id, 'gstPercent', event.target.value)} /></td>
                      <td className="p-2"><button type="button" aria-label="Remove line item" onClick={() => setLineItems((current) => current.filter((row) => row.id !== item.id))} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"><Trash2 size={15} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="secondary" size="sm" onClick={() => setLineItems((current) => [...current, { id: crypto.randomUUID(), name: '', quantity: '', unit: 'Pcs', rate: '', gstPercent: '0' }])} icon={<Plus size={14} />}>Add line item</Button>
              <Button onClick={() => void confirmBill()} loading={confirming} disabled={scanning || lineItems.length === 0}>Confirm &amp; Add to Inventory + Supplier Ledger</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
