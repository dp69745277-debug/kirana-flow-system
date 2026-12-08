export type StoreType = 'retail' | 'wholesale' | 'mix' | 'mandi';
export type Lang = 'en' | 'mr' | 'hi' | 'hinglish';
export type OrderStatus = 'placed' | 'seen' | 'packed' | 'out_for_delivery' | 'ready_for_pickup' | 'delivered' | 'cancelled';
export type FulfillmentType = 'delivery' | 'pickup';

export type ModuleKey =
  | 'billing'
  | 'khata'
  | 'godown'
  | 'truck_dispatch'
  | 'customer_catalog'
  | 'voice_order';

export interface EnabledModules {
  billing: boolean;
  khata: boolean;
  godown: boolean;
  truck_dispatch: boolean;
  customer_catalog: boolean;
  voice_order: boolean;
}

export const DEFAULT_ENABLED_MODULES: EnabledModules = {
  billing: true,
  khata: true,
  godown: true,
  truck_dispatch: true,
  customer_catalog: true,
  voice_order: true,
};

export function normalizeEnabledModules(raw?: Partial<EnabledModules> | Record<string, unknown> | null): EnabledModules {
  const input = raw && typeof raw === 'object' ? raw : {};
  return {
    billing: input.billing !== false,
    khata: input.khata !== false,
    godown: input.godown !== false,
    truck_dispatch: input.truck_dispatch !== false,
    customer_catalog: input.customer_catalog !== false,
    voice_order: input.voice_order !== false,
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
    customer_app?: Partial<EnabledModules>;
    [key: string]: Partial<EnabledModules> | undefined;
  };
  updated_at?: string;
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
  feature_flags: Record<string, boolean | number | undefined>;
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
  admin_notes?: string | null;
}

export interface WholesaleCustomer {
  id: string;
  auth_user_id: string | null;
  store_id: string;
  name: string;
  shop_name: string;
  phone: string;
  address: string | null;
  password_digest: string | null;
  credit_limit: number;
  current_khata_balance: number;
  preferred_language?: Lang;
  is_active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  store_id: string;
  name: string;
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
  last_movement_at: string;
  created_at: string;
}

export interface Order {
  id: string;
  store_id: string;
  customer_id: string;
  order_number: string;
  fulfillment_type: FulfillmentType;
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
  entry_source?: string;
  review_status?: 'pending_review' | 'verified' | 'voided';
  voice_transcript?: string | null;
  created_by_name?: string | null;
}

export interface StoreUser {
  id: string;
  auth_user_id: string | null;
  store_id: string;
  name: string;
  phone: string;
  role: 'owner' | 'staff';
  is_active: boolean;
  created_at: string;
}

export interface CartItem {
  item: InventoryItem;
  quantity: number;
}

export type PaymentGatewayProvider = 'manual_upi' | 'custom_upi' | 'razorpay';
export type PaymentGatewayMode = 'test' | 'live';
export type PaymentTransactionStatus = 'pending' | 'success' | 'failed' | 'expired';
export type PaymentTransactionPurpose = 'khata_payment' | 'order_delivery';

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
  loaded_at?: string | null;
  dispatched_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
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
