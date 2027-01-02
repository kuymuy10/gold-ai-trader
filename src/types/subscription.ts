export type SubPlan = 'FREE_TRIAL' | 'PREMIUM' | 'AUTO_TRADING';
export type SubRole = 'user' | 'admin';
export type Mt5Status = 'pending' | 'connected' | 'disconnected';
export type Mt5AccountType = 'Demo' | 'Live';
export type XmAccountMode = 'DEMO' | 'LIVE';
export type XmMasterStatus =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'AUTH_FAILED'
  | 'TRADING_DISABLED';

export type PaymentStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'REFUNDED';
export type ReferralBonusType = 'PERCENTAGE' | 'FIXED';
export type ReferralStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';
export type BillingCurrency = 'ZMW' | 'USD';

export interface SubPlanMeta {
  id: SubPlan;
  label: string;
  priceZmw: number;
  priceUsd: number;
  durationDays: number;
  durationHours?: number;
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
    durationHours: 72,
    priceDisplay: 'Free (72 Hours)',
    features: [
      '72-hour bot & live GOLD signals access',
      'SMC, EMA & Stochastic analysis dashboard',
      'One-time per email & phone number (no auto-renewal)',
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
      '30 days bot & live GOLD signals access',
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
      '30 days bot & live GOLD signals access',
      'Private Telegram Channel access button',
      'MT5 follower connection submission form (Demo / Live)',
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
  hoursLeft: number;
  canAccessTelegram: boolean;
  canAccessMt5Form: boolean;
  referralCode: string | null;
  referredByUserId: number | null;
  suspendedReason: string;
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

export interface SubPricingConfig {
  premiumPriceZmw: number;
  premiumPriceUsd: number;
  premiumDurationDays: number;
  autoPriceZmw: number;
  autoPriceUsd: number;
  autoDurationDays: number;
  trialDurationHours: number;
  telegramAutoRevoke: boolean;
}

export interface SubReferralConfig {
  referralEnabled: boolean;
  referralBonusType: ReferralBonusType;
  referralBonusValue: number;
  referralBonusCurrency: BillingCurrency;
  referralEligiblePlans: SubPlan[];
  referralRecurring: boolean;
  referralMinPayment: number;
  referralRequireApproval: boolean;
}

export interface SubAdminSettings
  extends SubPaymentSettingsPublic,
    SubPricingConfig,
    SubReferralConfig {
  telegramChannelLink: string;
  updatedAt: string;
  updatedBy: string;
}

export interface SubMt5UserSummary {
  id: number;
  userId: number;
  broker: string;
  accountType: Mt5AccountType;
  mt5Login: string;
  mt5Server: string;
  lotSize: string;
  followerSymbolOverride: string;
  consentAccepted: boolean;
  consentAcceptedAt: string;
  status: Mt5Status;
  verifiedAt: string | null;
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
  | 'EXTEND'
  | 'REACTIVATE'
  | 'SUSPEND'
  | 'DEACTIVATE'
  | 'SET_PLAN';

export interface SubSessionPayload {
  authenticated: boolean;
  user: SubUserProfile | null;
  telegramChannelLink: string | null;
  mt5: SubMt5UserSummary | null;
  paymentSettings: SubPaymentSettingsPublic;
  plans: Record<SubPlan, SubPlanMeta>;
  referralEnabled: boolean;
}

export interface SubPaymentRecord {
  id: number;
  userId: number;
  userFullName?: string;
  userEmail?: string;
  userPhone?: string;
  plan: SubPlan;
  amount: number;
  currency: BillingCurrency;
  paymentMethod: string;
  reference: string;
  durationDays: number;
  status: PaymentStatus;
  isRenewal: boolean;
  note: string;
  confirmedBy: string;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubReferralRecord {
  id: number;
  referrerUserId: number;
  referrerName?: string;
  referrerEmail?: string;
  referredUserId: number;
  referredName?: string;
  referredEmail?: string;
  paymentId: number | null;
  plan: SubPlan;
  qualifyingAmount: number;
  bonusType: ReferralBonusType;
  bonusRate: number;
  bonusAmount: number;
  currency: BillingCurrency;
  status: ReferralStatus;
  adminNote: string;
  approvedBy: string;
  approvedAt: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserReferralDashboard {
  referralCode: string;
  referralLink: string;
  referralEnabled: boolean;
  bonusCurrency: BillingCurrency;
  totalInvited: number;
  registeredReferrals: number;
  payingReferrals: number;
  pendingBonuses: number;
  approvedBonuses: number;
  paidBonuses: number;
  totalEarnings: number;
  recentReferrals: Array<{
    id: number;
    referredName: string;
    plan: SubPlan;
    bonusAmount: number;
    currency: BillingCurrency;
    status: ReferralStatus;
    createdAt: string;
  }>;
}

export interface XmMasterConfigPublic {
  accountMode: XmAccountMode;
  symbol: string;
  defaultLotSize: string;
  copySetId: string;
  demoServer: string;
  demoAccountNumber: string;
  demoHasPassword: boolean;
  liveServer: string;
  liveAccountNumber: string;
  liveHasPassword: boolean;
  masterTradingEnabled: boolean;
  liveTradingActivated: boolean;
  liveEnvAllowed: boolean;
  tickerAllConfigured: boolean;
  tickerAllAccountId: string;
  connectionStatus: XmMasterStatus;
  lastBalance: number | null;
  lastEquity: number | null;
  lastCurrency: string;
  lastError: string;
  lastConnectedAt: string | null;
  lastCheckedAt: string | null;
  updatedBy: string;
  updatedAt: string;
}

export interface TickerAllCopySetSummary {
  id: string;
  name?: string;
  masterAccountId?: string;
  state?: string;
  followers?: Array<{
    followerAccountId: string;
    sizingMethod?: string;
    multiplier?: number;
    symbolOverrides?: Record<string, string>;
    [k: string]: unknown;
  }>;
  [k: string]: unknown;
}

export interface TradingActivityLogRow {
  id: number;
  idempotencyKey: string;
  signalId: string;
  symbol: string;
  side: string;
  accountMode: XmAccountMode;
  masterAccountId: string;
  volume: number | null;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  brokerTicket: string;
  status: string;
  errorMessage: string;
  responseSummary: string;
  createdBy: string;
  createdAt: string;
}

export interface SystemLogRow {
  id: number;
  category: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  actor: string;
  metaJson: string;
  createdAt: string;
}

export interface AdminReferralRelationshipRow {
  referredUserId: number;
  referredName: string;
  referredEmail: string;
  referredPlan: SubPlan;
  referrerUserId: number;
  referrerName: string;
  referrerEmail: string;
  referrerCode: string;
  registeredAt: string;
}
