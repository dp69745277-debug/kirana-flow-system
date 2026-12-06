import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabase';
import type { Lang, Order, OrderItem, Store, TruckDispatch, WholesaleCustomer } from '../lib/types';

export type ServiceMode = 'dev' | 'live';
export const MODE: ServiceMode = import.meta.env.VITE_PAYMENTS_MODE === 'live' ? 'live' : 'dev';

export type InvoiceFormat = 'thermal_3inch' | 'a4_gst' | 'kacha_estimate';

export function buildUpiPaymentUri(params: {
  upiId?: string | null;
  payeeName?: string | null;
  amount?: number;
  note?: string;
}): string {
  const pa = (params.upiId || '').trim();
  if (!pa) return '';
  const pn = encodeURIComponent((params.payeeName || 'Wholesale Distributor').slice(0, 40));
  const am = params.amount && params.amount > 0 ? `&am=${params.amount.toFixed(2)}` : '';
  const tn = params.note ? `&tn=${encodeURIComponent(params.note.slice(0, 40))}` : '';
  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${pn}${am}&cu=INR${tn}`;
}

export async function generateQrDataUrl(payload: string): Promise<string> {
  if (!payload) return '';
  try {
    return await QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    return '';
  }
}

export async function createGatewayPaymentOrder(params: {
  storeId: string;
  amount: number;
  purpose: 'order_delivery' | 'khata_payment' | 'saas_renewal';
  orderId?: string;
  customerId?: string;
}) {
  return supabase.functions.invoke('create-payment-order', {
    body: {
      store_id: params.storeId,
      amount: params.amount,
      purpose: params.purpose,
      order_id: params.orderId,
      customer_id: params.customerId,
      mode: MODE,
    },
  });
}

function pdfRupee(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function generateFormattedInvoicePdf(params: {
  format: InvoiceFormat;
  brandName: string;
  store: Store;
  order: Order;
  items: OrderItem[];
  customer?: Partial<WholesaleCustomer> | null;
  dispatch?: TruckDispatch | null;
  lang?: Lang;
}): Promise<void> {
  const { format, brandName, store, order, items, customer, dispatch } = params;
  const dueAmount = Math.max(0, Number(order.final_total) - Number(order.paid_amount || 0));
  const upiUri = buildUpiPaymentUri({
    upiId: store.upi_id,
    payeeName: store.shop_name,
    amount: dueAmount > 0 ? dueAmount : Number(order.final_total),
    note: `Bill ${order.order_number}`,
  });
  const qrUrl = upiUri ? await generateQrDataUrl(upiUri) : '';

  const isMandi = store.store_type?.toLowerCase() === 'mandi';
  const locationLine = [
    isMandi && store.gala_number ? `Unit ${store.gala_number}` : '',
    isMandi ? store.market_yard : '',
    store.city,
  ]
    .filter(Boolean)
    .join(', ');

  if (format === 'thermal_3inch') {
    const estHeight = Math.max(150, 95 + items.length * 10 + (qrUrl ? 42 : 0));
    const doc = new jsPDF({ unit: 'mm', format: [80, estHeight] });
    let y = 7;
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(store.shop_name.slice(0, 30), 40, y, { align: 'center' });
    y += 4;
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    if (locationLine) {
      doc.text(locationLine.slice(0, 42), 40, y, { align: 'center' });
      y += 3.5;
    }
    doc.text(`Ph: ${store.whatsapp_number || store.phone}`, 40, y, { align: 'center' });
    y += 4;
    doc.line(4, y, 76, y);
    y += 4;
    doc.text(`Bill: #${order.order_number}`, 4, y);
    doc.text(new Date(order.created_at).toLocaleDateString('en-IN'), 76, y, { align: 'right' });
    y += 4;
    doc.text(`Buyer: ${(customer?.shop_name || customer?.name || 'Customer').slice(0, 32)}`, 4, y);
    y += 3.5;
    if (dispatch && dispatch.bora_count > 0) {
      doc.text(`Units: ${dispatch.bora_count} | Freight: ${pdfRupee(dispatch.total_bhada)}`, 4, y);
      y += 3.5;
    }

    autoTable(doc, {
      startY: y + 1,
      margin: { left: 3, right: 3 },
      tableWidth: 74,
      styles: { fontSize: 7, cellPadding: 1.2 },
      headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      head: [['Item', 'Qty', 'Amt']],
      body: items.map((it) => [
        it.item_name_snapshot.slice(0, 18),
        `${it.quantity}`,
        `${Number(it.line_total).toFixed(0)}`,
      ]),
    });

    const tableEnd = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total: ${pdfRupee(order.final_total)}`, 76, tableEnd, { align: 'right' });
    let nextY = tableEnd + 4;
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    if (order.khata_amount > 0) {
      doc.text(`Paid: ${pdfRupee(order.paid_amount)} | Ledger: ${pdfRupee(order.khata_amount)}`, 76, nextY, { align: 'right' });
      nextY += 4;
    }

    if (qrUrl) {
      doc.addImage(qrUrl, 'PNG', 25, nextY + 1, 30, 30);
      nextY += 34;
      doc.text(`Scan UPI (${store.upi_id})`, 40, nextY, { align: 'center' });
      nextY += 4;
    }
    doc.text(`Powered by ${brandName}`, 40, nextY + 2, { align: 'center' });
    doc.save(`${order.order_number}-3inch-thermal.pdf`);
    return;
  }

  if (format === 'kacha_estimate') {
    const doc = new jsPDF({ unit: 'mm', format: 'a5' });
    doc.setFillColor(250, 249, 246);
    doc.rect(0, 0, 148, 28, 'F');
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('QUICK ESTIMATE', 10, 11);
    doc.setFontSize(10);
    doc.text(store.shop_name, 10, 17);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text([locationLine, `Mob: ${store.whatsapp_number || store.phone}`].filter(Boolean).join(' • '), 10, 22);

    doc.text(`Ref: #${order.order_number}`, 138, 11, { align: 'right' });
    doc.text(`Date: ${new Date(order.created_at).toLocaleDateString('en-IN')}`, 138, 16, { align: 'right' });

    doc.setFontSize(9);
    doc.text(`Party: ${customer?.shop_name || customer?.name || 'Walk-in Buyer'} (${customer?.phone || '-'})`, 10, 34);
    if (dispatch) {
      doc.text(
        `Dispatch: ${dispatch.driver_name || '-'} | Bags/Units: ${dispatch.bora_count} | Wt: ${dispatch.weight_kg} kg | Freight: ${pdfRupee(dispatch.total_bhada)}`,
        10,
        39
      );
    }

    autoTable(doc, {
      startY: dispatch ? 43 : 38,
      margin: { left: 10, right: 10 },
      headStyles: { fillColor: [217, 119, 6], textColor: 255, fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2 },
      head: [['#', 'Particulars', 'Qty', 'Rate', 'Amount']],
      body: items.map((it, idx) => [
        String(idx + 1),
        it.item_name_snapshot,
        `${it.quantity}`,
        pdfRupee(it.final_unit_price),
        pdfRupee(it.line_total),
      ]),
    });

    const endY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`Net Estimate Total: ${pdfRupee(order.final_total)}`, 10, endY);
    if (qrUrl) {
      doc.addImage(qrUrl, 'PNG', 108, endY - 4, 28, 28);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text('Scan to Pay UPI', 122, endY + 27, { align: 'center' });
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`Note: Quick estimate only • Generated by ${brandName}`, 10, 200);
    doc.save(`${order.order_number}-quick-estimate.pdf`);
    return;
  }

  // Default: A4 GST Invoice PDF
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.text(store.shop_name, 14, 14);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text([locationLine || store.address, `Ph: ${store.whatsapp_number || store.phone}`].filter(Boolean).join(' | '), 14, 21);
  if (store.gstin) {
    doc.text(`GSTIN: ${store.gstin}`, 14, 27);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('TAX INVOICE', 196, 14, { align: 'right' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Invoice #: ${order.order_number}`, 196, 21, { align: 'right' });
  doc.text(`Date: ${new Date(order.created_at).toLocaleDateString('en-IN')}`, 196, 27, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Billed To:', 14, 44);
  doc.setFont('helvetica', 'normal');
  doc.text(`${customer?.shop_name || customer?.name || 'Customer'} (${customer?.name || ''})`, 14, 50);
  doc.text(`Phone: ${customer?.phone || '-'} | ${customer?.address || ''}`, 14, 55);

  if (dispatch) {
    doc.setFont('helvetica', 'bold');
    doc.text('Dispatch Details:', 120, 44);
    doc.setFont('helvetica', 'normal');
    doc.text(`Driver: ${dispatch.driver_name || '-'} (${dispatch.driver_phone || '-'})`, 120, 50);
    doc.text(`Bags/Units: ${dispatch.bora_count} | Weight: ${dispatch.weight_kg} kg | Freight: ${pdfRupee(dispatch.total_bhada)}`, 120, 55);
  }

  autoTable(doc, {
    startY: 63,
    margin: { left: 14, right: 14 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    styles: { fontSize: 9, cellPadding: 2.8 },
    head: [['#', 'Item Description', 'Qty', 'Rate', 'Amount']],
    body: items.map((it, idx) => [
      String(idx + 1),
      it.item_name_snapshot,
      `${it.quantity}`,
      pdfRupee(it.final_unit_price),
      pdfRupee(it.line_total),
    ]),
  });

  const endY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFontSize(10);
  doc.text(`Subtotal: ${pdfRupee(order.subtotal)}`, 14, endY);
  if (order.discount_amount > 0) {
    doc.text(`Discount: -${pdfRupee(order.discount_amount)}`, 14, endY + 6);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Grand Total: ${pdfRupee(order.final_total)}`, 14, endY + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Paid: ${pdfRupee(order.paid_amount)} | Ledger Due: ${pdfRupee(order.khata_amount)}`, 14, endY + 20);

  if (qrUrl) {
    doc.addImage(qrUrl, 'PNG', 162, endY - 2, 34, 34);
    doc.setFontSize(8);
    doc.text(`Pay via UPI (${store.upi_id})`, 179, endY + 36, { align: 'center' });
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Powered by ${brandName} • Authorized Digital Invoice`, 14, 285);
  doc.save(`${order.order_number}-a4-invoice.pdf`);
}
