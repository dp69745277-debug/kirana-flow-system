export type StoreType = 'retail' | 'wholesale' | 'mix' | 'mandi';
export type PlanName = 'trial' | 'basic' | 'pro' | 'enterprise';
export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'suspended';
export type BillingCycle = 'monthly' | 'quarterly' | 'yearly' | 'custom';
export type PaymentStatus = 'pending' | 'success' | 'failed';
export type AdminRole = 'super_admin' | 'admin' | 'support';
export type GatewayProvider = 'manual_upi' | 'custom_upi' | 'razorpay' | 'cashfree';
export type GatewayMode = 'test' | 'live';
export type OtpProvider = 'dev' | 'sms_gateway' | 'whatsapp_cloud';
export type PricingPlanStoreType = 'retail' | 'wholesale' | 'hybrid' | 'mandi';
export type DefaultModulesTarget = PricingPlanStoreType | 'customer_app';

export interface PricingPlan {
  store_type: PricingPlanStoreType;
  monthly_price: number;
  quarterly_price: number;
  yearly_price: number;
  custom_days: number;
  custom_price: number;
  trial_days: number;
  plan_tagline: string;
  default_modules?: EnabledModules;
  is_active: boolean;
  updated_at?: string;
}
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

export type DefaultModulesMap = Record<DefaultModulesTarget, EnabledModules>;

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

export const DEFAULT_MODULES_BY_TYPE: DefaultModulesMap = {
  retail: {
    billing: true,
    khata: true,
    godown: true,
    distributors: false,
    suppliers: true,
    reports: true,
    staff: true,
    truck_dispatch: false,
    customer_catalog: false,
    voice_order: true,
    kiku_voice: true,
  },
  wholesale: {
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
  },
  hybrid: {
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
  },
  mandi: {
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
  },
  customer_app: {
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
  },
};

export function normalizeEnabledModules(
  raw?: Partial<EnabledModules> | Record<string, unknown> | null,
  storeType?: StoreType | null
): EnabledModules {
  const input = raw && typeof raw === 'object' ? raw : {};
  return {
    billing: input.billing !== false,
    khata: input.khata !== false,
    godown: input.godown !== false,
    distributors: input.distributors !== false,
    suppliers: input.suppliers !== false,
    reports: input.reports !== false,
    staff: input.staff !== false,
    truck_dispatch: input.truck_dispatch === true,
    customer_catalog: input.customer_catalog !== false,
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
  default_modules?: Partial<DefaultModulesMap>;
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
  created_at: string;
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
  customer_app_access?: boolean;
  customer_app_accounts?: boolean;
  pdf_exports?: boolean;
  payment_gateway?: boolean;
  max_staff_limit?: number;
  max_customers_limit?: number;
  [key: string]: boolean | number | undefined;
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
  language: string;
  created_at: string;
  // SaaS columns
  plan_name: PlanName;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string;
  subscription_ends_at: string | null;
  custom_plan_price: number;
  billing_cycle: BillingCycle;
  admin_notes: string | null;

  // Joined / computed usage stats
  staff_count?: number;
  customer_count?: number;
  items_count?: number;
  orders_count?: number;
  total_sales?: number;
  last_activity?: string;
}

export interface PlatformAdmin {
  id: string;
  auth_user_id: string | null;
  email: string | null;
  phone: string | null;
  name: string;
  role: AdminRole;
  created_at: string;
}

export interface PlatformSettings {
  id: string;
  brand_name: string;
  app_name: string;
  tagline: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
  support_phone: string;
  support_whatsapp: string;
  default_trial_days: number;
  default_monthly_price: number;
  default_yearly_price: number;
  gateway_provider: GatewayProvider;
  gateway_enabled: boolean;
  gateway_mode: GatewayMode;
  gateway_base_url: string | null;
  gateway_merchant_id: string | null;
  gateway_api_key: string | null;
  gateway_api_secret: string | null;
  gateway_webhook_secret: string | null;
  admin_upi_id: string;
  default_partner_commission_type?: 'percent' | 'flat';
  default_partner_commission_value?: number;
  referral_buyer_discount_pct?: number;
  maintenance_owner?: boolean;
  maintenance_customer?: boolean;
  maintenance_message?: string | null;
  maintenance_eta?: string | null;
  default_modules?: Partial<DefaultModulesMap>;
  updated_at: string;
}

export interface SaasPayment {
  id: string;
  store_id: string;
  amount: number;
  plan_name: PlanName;
  billing_cycle: BillingCycle;
  gateway_order_id: string | null;
  utr_number: string | null;
  status: PaymentStatus;
  days_added: number;
  payment_method: string;
  notes: string | null;
  created_at: string;
  verified_at: string | null;

  // joined
  store?: {
    shop_name: string;
    store_code: string;
    owner_name: string;
    phone: string;
  };
}

export interface StoreAccessStatus {
  allowed: boolean;
  reason: 'active' | 'trial_expired' | 'suspended' | 'not_found';
  days_left: number;
  amount_due: number;
  store_name?: string;
  store_code?: string;
  plan_name?: PlanName;
  subscription_status?: SubscriptionStatus;
  trial_ends_at?: string;
  subscription_ends_at?: string | null;
  admin_whatsapp: string;
  admin_phone: string;
  admin_upi_id: string;
  gateway_enabled: boolean;
  gateway_provider: GatewayProvider;
}

export type PartnerCommissionType = 'percent' | 'flat';
export type PartnerCommissionStatus = 'pending' | 'approved' | 'paid';
export type PartnerPayoutStatus = 'requested' | 'paid' | 'rejected';

export interface Partner {
  id: string;
  auth_user_id: string;
  name: string;
  phone: string;
  email: string | null;
  upi_id: string | null;
  referral_code: string;
  commission_type: PartnerCommissionType | null;
  commission_value: number | null;
  is_active: boolean;
  created_at: string;
}

export interface PartnerCommission {
  id: string;
  partner_id: string;
  store_id: string | null;
  store_name_snapshot: string | null;
  saas_payment_id: string;
  order_amount: number;
  commission_amount: number;
  status: PartnerCommissionStatus;
  created_at: string;
}

export interface PartnerPayout {
  id: string;
  partner_id: string;
  amount: number;
  upi_id: string;
  transaction_ref: string | null;
  status: PartnerPayoutStatus;
  requested_at: string;
  paid_at: string | null;
  partner?: {
    name: string;
    phone: string;
    referral_code: string;
    upi_id: string | null;
  };
}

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
  created_by: string | null;
  created_at: string;
}
