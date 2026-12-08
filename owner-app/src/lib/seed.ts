import { supabase } from '@/lib/supabase';
import type { Store, Category, Agency, InventoryItem, WholesaleCustomer, StoreUser } from '@/lib/types';

const DEMO_ITEMS: Array<{ name: string; brand: string; cat: string; unit: string; unitValue: number; metric: string; stock: number; wPrice: number; rPrice: number; base: number; agencyIdx: number; low: number }> = [
  { name: 'Chawal', brand: 'India Gate', cat: '30 kg / Pota', unit: 'Pota', unitValue: 30, metric: 'kg', stock: 42, wPrice: 2100, rPrice: 2240, base: 1980, agencyIdx: 0, low: 10 },
  { name: 'Chana Dal', brand: 'Futana', cat: '50 kg / Pota', unit: 'Pota', unitValue: 50, metric: 'kg', stock: 18, wPrice: 3400, rPrice: 3600, base: 3250, agencyIdx: 0, low: 8 },
  { name: 'Soyabean Oil', brand: 'Fortune', cat: 'Oil & Ghee', unit: 'Box', unitValue: 15, metric: 'L', stock: 9, wPrice: 2250, rPrice: 2370, base: 2150, agencyIdx: 1, low: 10 },
  { name: 'Maida', brand: 'Shakti Bhog', cat: '50 kg / Pota', unit: 'Pota', unitValue: 50, metric: 'kg', stock: 24, wPrice: 1900, rPrice: 2050, base: 1820, agencyIdx: 0, low: 10 },
  { name: 'Sugar', brand: 'Madhur', cat: '50 kg / Pota', unit: 'Pota', unitValue: 50, metric: 'kg', stock: 6, wPrice: 2450, rPrice: 2600, base: 2380, agencyIdx: 0, low: 10 },
];

async function rollbackDemoData(storeId: string) {
  const { data: demoOrders } = await supabase.from('orders').select('id').eq('store_id', storeId).eq('is_demo', true);
  const orderIds = (demoOrders ?? []).map((order) => order.id);
  if (orderIds.length) await supabase.from('order_items').delete().in('order_id', orderIds).eq('is_demo', true);
  await supabase.from('orders').delete().eq('store_id', storeId).eq('is_demo', true);
  await supabase.from('khata_transactions').delete().eq('store_id', storeId).eq('is_demo', true);
  await supabase.from('stock_transactions').delete().eq('store_id', storeId).eq('is_demo', true);
  await supabase.from('inventory_items').delete().eq('store_id', storeId).eq('is_demo', true);
  await supabase.from('wholesale_customers').delete().eq('store_id', storeId).eq('is_demo', true);
  await supabase.from('categories').delete().eq('store_id', storeId).eq('is_demo', true);
  await supabase.from('agencies').delete().eq('store_id', storeId).eq('is_demo', true);
}

export async function seedDemoData(store: Store): Promise<{ ok: boolean; error?: string }> {
  try {
    const storeId = store.id;

    const { data: existing } = await supabase.from('inventory_items').select('id').eq('store_id', storeId).limit(1);
    if (existing && existing.length > 0) {
      return { ok: false, error: 'Demo data can only be loaded into an empty store' };
    }

    const catNames = ['30 kg / Pota', '50 kg / Pota', 'Biscuit', 'Kardani', 'Oil & Ghee'];
    const { data: cats, error: catErr } = await supabase
      .from('categories')
      .insert(catNames.map((name) => ({ store_id: storeId, name, is_demo: true })))
      .select();
    if (catErr) return { ok: false, error: catErr.message };
    const categories = cats as Category[];

    const { data: agenciesData, error: agErr } = await supabase
      .from('agencies')
      .insert([
        { store_id: storeId, name: 'Shri Balaji Traders', phone: '9876543210', balance: 48500, is_demo: true },
        { store_id: storeId, name: 'Gupta Oil Mills', phone: '9812345678', balance: 22400, is_demo: true },
      ])
      .select();
    if (agErr) {
      await rollbackDemoData(storeId);
      return { ok: false, error: agErr.message };
    }
    const agencies = agenciesData as Agency[];

    const itemsToInsert = DEMO_ITEMS.map((it) => ({
      store_id: storeId,
      category_id: categories.find((c) => c.name === it.cat)?.id ?? null,
      default_agency_id: agencies[it.agencyIdx]?.id ?? null,
      name: it.name,
      brand: it.brand,
      unit_type: it.unit,
      unit_value: it.unitValue,
      metric: it.metric,
      current_stock: it.stock,
      low_stock_threshold: it.low,
      avg_base_price: it.base,
      latest_price: it.base,
      auto_update_threshold: 5,
      wholesale_price: it.wPrice,
      retail_price: it.rPrice,
      is_visible_to_customers: true,
      is_demo: true,
    }));
    const { data: itemsData, error: itemErr } = await supabase.from('inventory_items').insert(itemsToInsert).select();
    if (itemErr) {
      await rollbackDemoData(storeId);
      return { ok: false, error: itemErr.message };
    }
    const items = itemsData as InventoryItem[];

    // Two demo wholesale customers
    const { data: custData, error: custErr } = await supabase
      .from('wholesale_customers')
      .insert([
        { store_id: storeId, name: 'Ramesh Gupta', shop_name: 'Gupta General Store', phone: '9900112233', address: 'Main Bazaar Road', credit_limit: 50000, current_khata_balance: 12500, is_demo: true },
        { store_id: storeId, name: 'Suresh Yadav', shop_name: 'Yadav Kirana & Provisions', phone: '9887766554', address: 'Station Road', credit_limit: 30000, current_khata_balance: 4300, is_demo: true },
      ])
      .select();
    if (custErr) {
      await rollbackDemoData(storeId);
      return { ok: false, error: custErr.message };
    }
    const customers = custData as WholesaleCustomer[];

    const { error: ledgerErr } = await supabase.from('khata_transactions').insert([
      { store_id: storeId, customer_id: customers[0].id, type: 'debit_manual', amount: 12500, payment_mode: null, balance_after: 12500, notes: 'Opening ledger balance (demo)', is_demo: true },
      { store_id: storeId, customer_id: customers[1].id, type: 'debit_manual', amount: 4300, payment_mode: null, balance_after: 4300, notes: 'Opening ledger balance (demo)', is_demo: true },
    ]);
    if (ledgerErr) {
      await rollbackDemoData(storeId);
      return { ok: false, error: ledgerErr.message };
    }

    const orderRows = [
      { store_id: storeId, customer_id: customers[0].id, order_number: `DEMO-${store.store_code}-01`, fulfillment_type: 'delivery' as const, status: 'delivered' as const, subtotal: 4350, final_total: 4350, payment_mode: 'cash' as const, paid_amount: 4350, khata_amount: 0, notes: 'Sample order', is_demo: true },
      { store_id: storeId, customer_id: customers[1].id, order_number: `DEMO-${store.store_code}-02`, fulfillment_type: 'pickup' as const, status: 'placed' as const, subtotal: 2100, final_total: 2100, payment_mode: null, paid_amount: 0, khata_amount: 2100, notes: 'Sample order', is_demo: true },
    ];
    const { data: orders, error: orderErr } = await supabase.from('orders').insert(orderRows).select();
    if (orderErr || !orders) {
      await rollbackDemoData(storeId);
      return { ok: false, error: orderErr?.message ?? 'Could not create sample orders' };
    }
    const orderItems = [
      { order_id: orders[0].id, item_id: items[0].id, item_name_snapshot: items[0].name, quantity: 1, original_unit_price: 2100, final_unit_price: 2100, line_total: 2100, is_demo: true },
      { order_id: orders[0].id, item_id: items[1].id, item_name_snapshot: items[1].name, quantity: 1, original_unit_price: 2250, final_unit_price: 2250, line_total: 2250, is_demo: true },
      { order_id: orders[1].id, item_id: items[3].id, item_name_snapshot: items[3].name, quantity: 1, original_unit_price: 2100, final_unit_price: 2100, line_total: 2100, is_demo: true },
    ];
    const { error: linesErr } = await supabase.from('order_items').insert(orderItems);
    if (linesErr) {
      await rollbackDemoData(storeId);
      return { ok: false, error: linesErr.message };
    }

    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
