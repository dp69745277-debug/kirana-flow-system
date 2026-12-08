export type StoreType = 'retail' | 'wholesale' | 'mix' | 'mandi';
export type UserRole = 'owner' | 'staff';
export type Lang = 'en' | 'mr' | 'hi' | 'hinglish';

export type ModuleKey =
  | 'billing'
  | 'khata'
  | 'godown'
  | 'distributors'
  | 'suppliers'
  | 'reports'
  | 'staff'
  | 'truck_dispatch'
  | 'customer_catalog'
  | 'voice_order'
  | 'kiku_voice';

export interface EnabledModules {
  billing: boolean;
  khata: boolean;
  godown: boolean;
  distributors: boolean;
  suppliers: boolean;
  reports: boolean;
  staff: boolean;
  truck_dispatch: boolean;
  customer_catalog: boolean;
  voice_order: boolean;
  kiku_voice: boolean;
}

export const DEFAULT_ENABLED_MODULES: EnabledModules = {
  billing: true,
  khata: true,
  godown: true,
  distributors: true,
  suppliers: true,
  reports: true,
  staff: true,
  truck_dispatch: false,
  customer_catalog: true,
  voice_order: true,
  kiku_voice: true,
};

export function defaultModulesForStoreType(storeType?: StoreType | string | null): EnabledModules {
  const cleanType = (storeType ?? '').toString().trim().toLowerCase();
  const isRetail = cleanType === 'retail';
  return {
    billing: true,
    khata: true,
    godown: true,
    distributors: !isRetail,
    suppliers: true,
    reports: true,
    staff: true,
    truck_dispatch: false,
    customer_catalog: !isRetail,
    voice_order: true,
    kiku_voice: true,
  };
}

export function normalizeEnabledModules(
  raw?: Partial<EnabledModules> | Record<string, unknown> | null,
  storeType?: StoreType | string | null
): EnabledModules {
  const input = raw && typeof raw === 'object' ? raw : {};
  const cleanType = (storeType ?? '').toString().trim().toLowerCase();
  const isRetail = cleanType === 'retail';
  return {
    billing: input.billing !== false,
    khata: isRetail ? true : input.khata !== false,
    godown: input.godown !== false,
    distributors: !isRetail && input.distributors !== false,
    suppliers: input.suppliers !== false,
    reports: input.reports !== false,
    staff: input.staff !== false,
    truck_dispatch: input.truck_dispatch === true,
    customer_catalog: !isRetail && input.customer_catalog !== false,
    voice_order: input.voice_order !== false,
    kiku_voice: input.kiku_voice !== false,
  };
}

export interface PlatformBranding {
  id: string | null;
  app_name: string;
  tagline: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
  support_whatsapp: string | null;
  support_phone?: string | null;
  support_email?: string | null;
  office_address?: string | null;
  maintenance_owner?: boolean;
  maintenance_customer?: boolean;
  maintenance_message?: string | null;
  maintenance_eta?: string | null;
  default_modules?: {
    retail?: Partial<EnabledModules>;
    wholesale?: Partial<EnabledModules>;
    hybrid?: Partial<EnabledModules>;
    mandi?: Partial<EnabledModules>;
    customer_app?: Partial<EnabledModules>;
    [key: string]: Partial<EnabledModules> | undefined;
  };
  updated_at?: string;
}

export type PricingPlanStoreType = 'retail' | 'wholesale' | 'hybrid' | 'mandi';

export interface PricingPlan {
  store_type: PricingPlanStoreType;
  monthly_price: number;
  quarterly_price: number;
  yearly_price: number;
  custom_days: number;
  custom_price: number;
  trial_days: number;
  plan_tagline: string;
  is_active: boolean;
  updated_at?: string;
}

export interface PromoCode {
  id: string;
  code: string;
  discount_type: 'flat' | 'percent';
  discount_value: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Store {
  id: string;
  store_code: string;
  shop_name: string;
  owner_name: string;
  phone: string;
  address: string | null;
  upi_id: string | null;
  gstin: string | null;
  store_type: StoreType;
  is_active: boolean;
  feature_flags: FeatureFlags;
  enabled_modules?: EnabledModules;
  photo_url?: string | null;
  market_yard?: string | null;
  gala_number?: string | null;
  city?: string | null;
  state?: string | null;
  maps_url?: string | null;
  whatsapp_number?: string | null;
  dead_stock_days: number;
  language: Lang;
  created_at: string;
  plan_name?: string;
  subscription_status?: string;
  trial_ends_at?: string;
  subscription_ends_at?: string | null;
  custom_plan_price?: number;
  billing_cycle?: string;
  referred_by_partner_id?: string | null;
  referral_code_used?: string | null;
  admin_notes?: string | null;
  has_cleared_demo?: boolean;
  google_sheet_webhook_url?: string | null;
  google_sheet_last_synced_at?: string | null;
}

export interface FeatureFlags {
  retail_module?: boolean;
  godown_inventory?: boolean;
  daily_hisaab?: boolean;
  agencies?: boolean;
  dead_stock_tracker?: boolean;
  reports?: boolean;
  staff_module?: boolean;
  wholesale_module?: boolean;
  wholesale_orders?: boolean;
  customer_directory?: boolean;
  khata_ledger?: boolean;
  whatsapp_reminders?: boolean;
  customer_app_accounts?: boolean;
  pdf_exports?: boolean;
  max_staff_limit?: number;
  [key: string]: boolean | number | undefined;
}

export interface StaffPermissions {
  can_update_stock?: boolean;
  can_manage_orders?: boolean;
  can_adjust_price?: boolean;
  can_view_khata?: boolean;
  can_view_agencies?: boolean;
  can_view_reports?: boolean;
  [key: string]: boolean | undefined;
}

export interface StoreUser {
  id: string;
  auth_user_id: string | null;
  store_id: string;
  name: string;
  phone: string;
  role: UserRole;
  permissions: StaffPermissions;
  max_discount_pct: number;
  customer_access_mode: 'all' | 'selected';
  is_active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  store_id: string;
  name: string;
  created_at: string;
}

export interface Agency {
  id: string;
  store_id: string;
  name: string;
  phone: string | null;
  balance: number;
  created_at: string;
}

export interface InventoryItem {
  id: string;
  store_id: string;
  category_id: string | null;
  default_agency_id: string | null;
  name: string;
  brand: string | null;
  unit_type: string;
  unit_value: number;
  metric: string;
  current_stock: number;
  low_stock_threshold: number;
  avg_base_price: number;
  latest_price: number;
  auto_update_threshold: number;
  wholesale_price: number;
  retail_price: number;
  is_visible_to_customers: boolean;
  is_demo?: boolean;
  last_movement_at: string;
  created_at: string;
}

export interface StockTransaction {
  id: string;
  store_id: string;
  item_id: string;
  type: 'stock_in' | 'stock_out_retail' | 'stock_out_wholesale' | 'adjustment';
  quantity: number;
  unit_price: number;
  agency_id: string | null;
  order_id: string | null;
  performed_by_user_id: string | null;
  payment_status: string | null;
  notes: string | null;
  bill_photo_url: string | null;
    invoice_number?: string | null;
    gst_percent?: number | null;
  created_at: string;
}

export interface PriceAlert {
  id: string;
  store_id: string;
  item_id: string;
  old_price: number;
  new_price: number;
  diff_amount: number;
  is_read: boolean;
  created_at: string;
}

export interface WholesaleCustomer {
  id: string;
  auth_user_id: string | null;
  store_id: string;
  name: string;
  shop_name: string;
  phone: string;
  address: string | null;
  credit_limit: number;
  current_khata_balance: number;
  is_active: boolean;
  created_at: string;
  is_demo?: boolean;
}

export type OrderStatus = 'placed' | 'seen' | 'packed' | 'out_for_delivery' | 'ready_for_pickup' | 'delivered' | 'cancelled';

export interface Order {
  id: string;
  store_id: string;
  customer_id: string;
  order_number: string;
  fulfillment_type: 'delivery' | 'pickup';
  status: OrderStatus;
  subtotal: number;
  discount_amount: number;
  final_total: number;
  payment_mode: 'cash' | 'upi' | 'khata' | 'split' | null;
  paid_amount: number;
  khata_amount: number;
  seen_by_user_id: string | null;
  delivered_by_user_id: string | null;
  delivery_proof_url: string | null;
  delivery_notes: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  is_demo?: boolean;
  customer?: Pick<WholesaleCustomer, 'name' | 'shop_name' | 'phone'> | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  item_id: string | null;
  item_name_snapshot: string;
  quantity: number;
  original_unit_price: number;
  final_unit_price: number;
  line_total: number;
  price_adjusted_by_user_id: string | null;
  created_at: string;
  is_demo?: boolean;
}

export interface KhataTransaction {
  id: string;
  store_id: string;
  customer_id: string;
  order_id: string | null;
  type: 'debit_order' | 'debit_manual' | 'credit_payment';
  amount: number;
  payment_mode: string | null;
  balance_after: number;
  performed_by_user_id: string | null;
  notes: string | null;
  created_at: string;
  is_demo?: boolean;
  entry_source?: string;
  review_status?: 'pending_review' | 'verified' | 'voided';
  voice_transcript?: string | null;
  created_by_name?: string | null;
}

export interface DailyHisaab {
  id: string;
  store_id: string;
  hisaab_date: string;
  cash_sales: number;
  upi_sales: number;
  auto_khata_sales: number;
  expenses: number;
  notes: string | null;
  updated_by_user_id: string | null;
  updated_at: string;
}

export interface AgencyPayment {
  id: string;
  store_id: string;
  agency_id: string;
  amount: number;
  payment_mode: string;
  paid_by_user_id: string | null;
  status: 'approved' | 'pending' | 'rejected';
  notes: string | null;
  created_at: string;
}

export interface PendingHisaab {
  id: string;
  store_id: string;
  staff_user_id: string | null;
  entry_type: 'customer_collection' | 'agency_payment';
  reference_id: string | null;
  amount: number;
  payment_mode: string | null;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  reviewed_by_user_id: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface StaffAgencyPermission {
  staff_user_id: string;
  agency_id: string;
}

export interface StaffCustomerPermission {
  staff_user_id: string;
  customer_id: string;
  fulfillment_only: boolean;
}

export interface AuditLog {
  id: string;
  store_id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export const UNIT_TYPES = ['Pota', 'Katta', 'Bag', 'Box', 'Carton', 'Kg', 'Litre', 'Pcs'] as const;
export const METRICS = ['kg', 'g', 'L', 'ml', 'pcs'] as const;
export const STOCK_OUT_REASONS = ['Retail Counter', 'Walk-in Sale', 'Damaged/Expired', 'Adjustment'] as const;

export type PaymentGatewayProvider = 'manual_upi' | 'custom_upi' | 'razorpay';
export type PaymentGatewayMode = 'test' | 'live';
export type PaymentTransactionStatus = 'pending' | 'success' | 'failed' | 'expired';
export type PaymentTransactionPurpose = 'khata_payment' | 'order_delivery';

export interface StorePaymentGateway {
  id: string;
  store_id: string;
  provider: PaymentGatewayProvider;
  is_enabled: boolean;
  mode: PaymentGatewayMode;
  api_base_url: string | null;
  merchant_id: string | null;
  api_key: string | null;
  api_secret: string | null;
  webhook_secret: string | null;
  updated_at: string;
}

export interface StorePaymentMode {
  provider: PaymentGatewayProvider;
  is_enabled: boolean;
  mode: PaymentGatewayMode;
  public_key: string | null;
  merchant_id: string | null;
  api_base_url: string | null;
}

export interface PaymentTransaction {
  id: string;
  store_id: string;
  customer_id: string | null;
  order_id: string | null;
  purpose: PaymentTransactionPurpose;
  provider: string;
  amount: number;
  gateway_order_id: string | null;
  utr_number: string | null;
  qr_payload: string | null;
  payment_url: string | null;
  status: PaymentTransactionStatus;
  raw_response: Record<string, unknown>;
  created_at: string;
  verified_at: string | null;
}

export type DispatchStatus = 'packed' | 'loaded' | 'on_the_way' | 'delivered';

export interface TruckDispatch {
  id: string;
  store_id: string;
  order_id: string | null;
  order_number?: string | null;
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string | null;
  driver_name: string;
  driver_phone: string | null;
  vehicle_number?: string | null;
  bora_count: number;
  weight_kg: number;
  bhada_per_bora: number;
  total_bhada: number;
  load_photo_url: string | null;
  status: DispatchStatus;
  live_location_url: string | null;
  driver_token: string;
  loaded_at?: string | null;
  dispatched_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export type CashHandoverStatus = 'given_to_driver' | 'received_by_owner' | 'disputed';

export interface CashHandover {
  id: string;
  store_id: string;
  dispatch_id: string | null;
  customer_id: string;
  driver_name: string;
  amount: number;
  otp_code: string;
  status: CashHandoverStatus;
  notes?: string | null;
  confirmed_at: string | null;
  created_at: string;
  wholesale_customers?: { name: string; shop_name: string; phone: string } | null;
}

export type NotificationCategory = 'stock' | 'payment' | 'order' | 'broadcast';

export type BroadcastAudience =
  | 'all'
  | 'owner_all'
  | 'retail'
  | 'wholesale'
  | 'hybrid'
  | 'mandi'
  | 'customer'
  | 'partner';

export type BroadcastPriority = 'normal' | 'important' | 'urgent';

export interface AdminBroadcast {
  id: string;
  title: string;
  message: string;
  target_audience: BroadcastAudience;
  priority: BroadcastPriority;
  created_by?: string | null;
  created_at: string;
  is_read?: boolean;
  read_at?: string | null;
}

export interface AppNotification {
  id: string;
  store_id: string | null;
  customer_id: string | null;
  recipient_role: 'owner' | 'staff' | 'customer' | 'admin';
  category?: NotificationCategory;
  title: string;
  body: string;
  type: string;
  entity_id: string | null;
  is_read: boolean;
  created_at: string;
}

export type ConnectionStatus = 'pending' | 'approved' | 'rejected';

export interface ConnectedStoreSummary {
  id: string;
  store_code: string;
  shop_name: string;
  owner_name: string;
  store_type: StoreType;
  phone: string;
  whatsapp_number: string | null;
  address: string | null;
  market_yard?: string | null;
  gala_number?: string | null;
  city: string | null;
  state: string | null;
  maps_url: string | null;
  upi_id?: string | null;
  gstin?: string | null;
  photo_url: string | null;
  enabled_modules?: EnabledModules;
}

export interface StoreConnection {
  id: string;
  mandi_store_id: string;
  buyer_store_id: string;
  initiated_by: 'mandi' | 'buyer';
  status: ConnectionStatus;
  created_at: string;
  updated_at?: string;
  mandi_store?: ConnectedStoreSummary;
  buyer_store?: ConnectedStoreSummary;
}

export interface B2BMandiOrder extends Order {
  items?: OrderItem[];
}

export interface BuyerMandiWorkspace {
  mandi_store: ConnectedStoreSummary;
  customer_account: WholesaleCustomer;
  categories: Category[];
  items: InventoryItem[];
  orders: B2BMandiOrder[];
  dispatches: TruckDispatch[];
  cash_handovers: CashHandover[];
  khata_transactions: KhataTransaction[];
}
