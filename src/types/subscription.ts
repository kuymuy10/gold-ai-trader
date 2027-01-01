export type SubPlan = 'FREE_TRIAL' | 'PREMIUM' | 'AUTO_TRADING';
export type SubRole = 'user' | 'admin';
export type Mt5Status = 'pending' | 'connected' | 'disconnected';

export interface SubPlanMeta {
  id: SubPlan;
  label: string;
  priceZmw: number;
  priceUsd: number;
  durationDays: number;
  priceDisplay: string;
  features: string[];
}

export const SUB_PLANS: Record<SubPlan, SubPlanMeta> = {
  FREE_TRIAL: {
    id: 'FREE_TRIAL',
    label: 'Free Trial',
    priceZmw: 0,
    priceUsd: 0,
    durationDays: 3,
    priceDisplay: 'Free (3 Days)',
    features: [
      '3-day bot & live signals access',
      'SMC, EMA & Stochastic dashboard',
      'One-time per email & phone number',
    ],
  },
  PREMIUM: {
    id: 'PREMIUM',
    label: 'Premium',
    priceZmw: 300,
    priceUsd: 15,
    durationDays: 30,
    priceDisplay: 'K300 / $15',
    features: [
      '30 days bot & live signals access',
      'Private Telegram Channel access button',
      'Daily, weekly & monthly performance reports',
    ],
  },
  AUTO_TRADING: {
    id: 'AUTO_TRADING',
    label: 'Auto Trading',
    priceZmw: 500,
    priceUsd: 25,
    durationDays: 30,
    priceDisplay: 'K500 / $25',
    features: [
      '30 days bot & live signals access',
      'Private Telegram Channel access button',
      'MT5 account details submission form',
    ],
  },
};

export interface SubUserProfile {
  id: number;
  fullName: string;
  email: string;
  phone: string;
  role: SubRole;
  plan: SubPlan;
  planLabel: string;
  trialUsed: boolean;
  subscriptionExpiresAt: string;
  isActive: boolean;
  isExpired: boolean;
  accessAllowed: boolean;
  daysLeft: number;
  canAccessTelegram: boolean;
  canAccessMt5Form: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubPaymentSettingsPublic {
  mtnNumber: string;
  mtnName: string;
  airtelNumber: string;
  airtelName: string;
  zamtelNumber: string;
  zamtelName: string;
  binanceUid: string;
  binanceUsdtAddress: string;
  binanceUsdtNetwork: string;
  adminWhatsappNumber: string;
  paymentInstructions: string;
}

export interface SubAdminSettings extends SubPaymentSettingsPublic {
  telegramChannelLink: string;
  updatedAt: string;
  updatedBy: string;
}

export interface SubMt5UserSummary {
  id: number;
  userId: number;
  broker: string;
  mt5Login: string;
  mt5Server: string;
  lotSize: string;
  consentAccepted: boolean;
  consentAcceptedAt: string;
  status: Mt5Status;
  adminNote: string;
  hasPassword: boolean;
  passwordMasked: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMt5UserRow extends SubMt5UserSummary {
  fullName: string;
  email: string;
  phone: string;
  plan: SubPlan;
  isActive: boolean;
  isExpired: boolean;
  subscriptionExpiresAt: string;
}

export type AdminSubUserAction =
  | 'ACTIVATE_PREMIUM_30'
  | 'ACTIVATE_AUTO_30'
  | 'RENEW_30'
  | 'REACTIVATE'
  | 'DEACTIVATE'
  | 'SET_PLAN';

export interface SubSessionPayload {
  authenticated: boolean;
  user: SubUserProfile | null;
  telegramChannelLink: string | null;
  mt5: SubMt5UserSummary | null;
  paymentSettings: SubPaymentSettingsPublic;
  plans: Record<SubPlan, SubPlanMeta>;
}
