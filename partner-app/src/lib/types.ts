export type CommissionType = 'percent' | 'flat';
export type CommissionStatus = 'pending' | 'approved' | 'paid';
export type PayoutStatus = 'requested' | 'paid' | 'rejected';
export type StoreType = 'retail' | 'wholesale' | 'hybrid' | 'mandi';
export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'suspended';

export interface PlatformBranding {
  id: string | null;
  app_name: string;
  tagline: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
  support_whatsapp: string | null;
  support_phone: string | null;
  support_email?: string | null;
  office_address?: string | null;
  maintenance_owner?: boolean;
  maintenance_customer?: boolean;
  maintenance_message?: string | null;
  maintenance_eta?: string | null;
}

export interface Partner {
  id: string;
  auth_user_id: string;
  name: string;
  phone: string;
  email: string | null;
  upi_id: string | null;
  referral_code: string;
  commission_type: CommissionType | null;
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
  status: CommissionStatus;
  created_at: string;
}

export interface PartnerPayout {
  id: string;
  partner_id: string;
  amount: number;
  upi_id: string;
  transaction_ref: string | null;
  status: PayoutStatus;
  requested_at: string;
  paid_at: string | null;
}

export interface ReferredStoreRow {
  id: string;
  shop_name: string;
  store_type: StoreType;
  subscription_status: SubscriptionStatus;
  is_active: boolean;
  trial_ends_at: string | null;
  subscription_ends_at: string | null;
  created_at: string;
  commission_earned: number;
}

export interface PartnerProgramDefaults {
  default_partner_commission_type: CommissionType;
  default_partner_commission_value: number;
  referral_buyer_discount_pct: number;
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
  created_at: string;
  is_read?: boolean;
  read_at?: string | null;
}
