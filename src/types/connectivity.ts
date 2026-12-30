export type AdapterId =
  | 'tickerall-ws'
  | 'bullion-kraken'
  | 'bullion-coinbase'
  | 'comex-futures'
  | 'spot-gold-api';

export type AuthHeaderMode = 'bearer' | 'x-api-key' | 'query-param' | 'none';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'degraded'
  | 'error';

export type TransportMode = 'websocket' | 'http-poll';

export interface SchemaMapping {
  symbolPath: string;
  pricePath: string;
  bidPath: string;
  askPath: string;
  volumePath: string;
  change24hPath: string;
  timestampPath: string;
}

export interface SymbolBinding {
  internalSymbol: string;
  upstreamSymbol: string;
  contractUnit: string;
  tickSize: number;
  enabled: boolean;
}

export type BrokerType = 'mt5' | 'mt4' | 'ctrader' | 'dxtrade';

export interface ConnectionConfig {
  adapterId: AdapterId;
  connectionName: string;
  baseUrl: string;
  endpointPath: string;
  symbol: string;
  authHeaderMode: AuthHeaderMode;
  pollIntervalMs: number;
  timeoutMs: number;
  brokerType: BrokerType;
  brokerServer: string;
  mt5AccountNumber: string;
  hasBrokerPassword?: boolean;
  schemaMapping: SchemaMapping;
  symbolBindings: SymbolBinding[];
}

export interface NormalizedTick {
  seq: number;
  adapterId: AdapterId;
  symbol: string;
  upstreamSymbol: string;
  last: number;
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  spreadBps: number;
  digits?: number;
  pointSize?: number;
  spreadPoints?: number | null;
  hasTwoSidedQuote?: boolean;
  volume24h: number | null;
  change24hPct: number | null;
  latencyMs: number;
  httpStatus: number;
  receivedAt: string;
  upstreamTimestamp: string;
  sourceLabel: string;
  isFallback?: boolean;
  rawPayload: unknown;
}

export interface DiagnosticLog {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warning' | 'error';
  event: string;
  adapterId: AdapterId;
  endpoint: string;
  httpStatus: number | null;
  latencyMs: number | null;
  detail: string;
}

export interface EnvStatus {
  hasTickerAllApiKey: boolean;
  configuredTickerAllBaseUrl: string | null;
  runtimeEnvironment: string;
}

export interface RawWsFrame {
  index: number;
  receivedAt: string;
  payload: string;
  isJson?: boolean;
}

export interface SessionInfo {
  transport: TransportMode;
  sessionId: string | null;
  accountId: string | null;
  wsUrl: string | null;
  wsReadyState: 'closed' | 'connecting' | 'open';
  tickConfirmed: boolean;
  subscribedConfirmed?: boolean;
  quietMarketNotice?: string | null;
  subscribedSymbols?: string[];
  rejectedSymbols?: string[];
  lastTickAt?: string | null;
  totalTickFrames?: number;
  rawWsFrames: RawWsFrame[];
  rawSessionResponse: unknown | null;
  rawSessionResponseAt: string | null;
}

export interface AccountProbeAttempt {
  method: 'GET' | 'POST';
  endpoint: string;
  httpStatus: number | null;
  statusLabel: string;
  worked: boolean;
  detail?: string;
}

export interface AccountBalanceInfo {
  broker: string;
  server: string;
  accountNumber: string;
  accountId: string;
  balance: number | null;
  equity: number | null;
  margin: number | null;
  freeMargin: number | null;
  currency: string;
  sourceEndpoint: string | null;
  statusMessage: string | null;
  lastUpdatedAt: string | null;
  attempts: AccountProbeAttempt[];
}

export interface ConnectionSnapshot {
  status: ConnectionState;
  lastError: string | null;
  connectedSince: string | null;
  packetsReceived: number;
  failedProbes: number;
  avgLatencyMs: number | null;
  config: ConnectionConfig;
  envStatus: EnvStatus;
  sessionInfo: SessionInfo;
  accountInfo: AccountBalanceInfo;
  latestTick: NormalizedTick | null;
  fallbackTick: NormalizedTick | null;
  isFallbackPriceActive: boolean;
  recentTicks: NormalizedTick[];
  logs: DiagnosticLog[];
  bot?: BotStateSnapshot;
  userProfile?: UserPublicProfile;
}

export interface MappingEvaluation {
  field: keyof SchemaMapping;
  label: string;
  path: string;
  rawValue: unknown;
  parsedValue: string | number | null;
  valid: boolean;
  required: boolean;
}

export type SessionPhase =
  | 'ASIAN_SESSION'
  | 'LONDON_SESSION'
  | 'NEW_YORK_SESSION'
  | 'ALL_SESSIONS'
  | 'OFF_SESSION'
  | 'MARKET_CLOSED';

export type TradingSessionTag =
  | 'ASIAN_SESSION'
  | 'LONDON_SESSION'
  | 'NEW_YORK_SESSION'
  | 'ALL_SESSIONS';

export type SignalAction = 'BUY' | 'SELL' | 'WAIT';

export type StrategyModuleId = 'EMA_STOCHASTIC_PRO';

export type SetupType =
  | 'CONTINUATION_BUY'
  | 'CONTINUATION_SELL'
  | 'REVERSAL_BUY'
  | 'REVERSAL_SELL';

export type TradingMode = 'SIGNALS_ONLY' | 'AUTOMATIC_TRADING' | 'BOTH';

export type TradingRunState = 'RUNNING' | 'PAUSED' | 'STOPPED' | 'EMERGENCY_STOP';

export type SpreadClassification =
  | 'NORMAL'
  | 'ELEVATED'
  | 'HIGH'
  | 'EXCESSIVE'
  | 'ABNORMAL';

export type SpreadSensitivity = 'CONSERVATIVE' | 'BALANCED' | 'AGGRESSIVE';

export type BrokerPreset = 'XM' | 'Exness' | 'Weltrade' | 'Other';

export type BrokerAccountVariant = 'STANDARD' | 'CENT_USD' | 'CENT_USC' | 'ECN_RAW';

export interface SymbolSpecification {
  symbol: string;
  digits: number;
  pointSize: number;
  tickSize: number;
  contractSize: number;
  commissionPerLot: number;
  currency?: 'USD' | 'USC';
  accountVariant?: BrokerAccountVariant;
  source: string;
  verifiedFromBroker: boolean;
}

export interface SpreadSampleRecord {
  timestampMs: number;
  bid: number;
  ask: number;
  spreadPrice: number;
  spreadPoints: number;
  pointSize?: number;
  hasTwoSidedQuote?: boolean;
  source: string;
  symbol: string;
}

export interface SpreadWindowStats {
  windowLabel: '1H' | '24H';
  sampleCount: number;
  sufficientData: boolean;
  minSamplesRequired: number;
  medianPoints: number | null;
  p75Points: number | null;
  p90Points: number | null;
  minPoints: number | null;
  maxPoints: number | null;
  avgPoints: number | null;
}

export interface TransactionCostBreakdown {
  spreadPrice: number;
  spreadPoints: number;
  spreadCostDollars: number;
  commissionDollars: number;
  estimatedSlippagePoints: number;
  estimatedSlippageDollars: number;
  totalEstimatedCostDollars: number;
  totalCostPoints: number;
  grossRewardDollars: number | null;
  netRewardDollars: number | null;
  netRiskDollars: number | null;
  grossRr: number | null;
  netRr: number | null;
}

export interface DynamicSpreadEvaluation {
  dataAvailable: boolean;
  quoteFresh: boolean;
  hasTwoSidedQuote: boolean;
  quoteAgeMs: number | null;
  quoteTimestamp: string | null;
  quoteSource: string;
  symbol: string;
  digits: number;
  pointSize: number;
  bid: number | null;
  ask: number | null;
  spreadPrice: number | null;
  spreadPoints: number | null;
  classification: SpreadClassification | 'DATA_UNAVAILABLE';
  decision:
    | 'ALLOW'
    | 'ALLOW_STRONG_ONLY'
    | 'ALLOW_ADMIN_HIGH'
    | 'REJECT_EXCESSIVE'
    | 'PAUSE_ABNORMAL'
    | 'BLOCK_DATA_UNAVAILABLE';
  tradePermitted: boolean;
  requiresStrongConfirmation: boolean;
  reason: string;
  configuredMaxSpreadPoints: number;
  sensitivity: SpreadSensitivity;
  allowHighSpreadTrades: boolean;
  acceptedAbove45Override: boolean;
  proposedSide?: 'BUY' | 'SELL' | null;
  stats1h: SpreadWindowStats;
  stats24h: SpreadWindowStats;
  costBreakdown: TransactionCostBreakdown | null;
  thresholdsPoints: {
    normalMax: number;
    elevatedMax: number;
    highMax: number;
    abnormalMin: number;
  };
}

export interface AdminSpreadPolicy {
  maxSpreadPoints: number;
  spreadSensitivity: SpreadSensitivity;
  allowHighSpreadTrades: boolean;
  commissionPerLot: number;
  estimatedSlippagePoints: number;
  maxQuoteAgeSeconds: number;
  minNetRewardRisk: number;
  defaultSymbol: string;
  defaultDigits: number;
  defaultPointSize: number;
}

export interface SpreadFilterComparisonRow {
  label: string;
  qualifiedOpportunities: number;
  rejectedBySpread: number;
  tradesAccepted: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netProfitDollars: number;
  totalCostsDollars: number;
  maxDrawdownPct: number;
  profitFactor: number;
  avgSpreadAtEntryPoints: number;
  acceptedAbove45Points: number;
}

export interface SpreadFilterComparisonReport {
  dataMode: 'HISTORICAL_OHLC_WITH_MODELED_SPREAD' | 'TICK_OBSERVED';
  disclaimer: string;
  generatedAt?: string;
  periodDays?: number;
  candlesTested?: number;
  legacyRigid45: SpreadFilterComparisonRow;
  dynamicAllSession: SpreadFilterComparisonRow;
}

export type AiApprovalDecision =
  | 'APPROVED'
  | 'REJECTED'
  | 'WAITING FOR CONFIRMATION'
  | 'ERROR';

export interface UsdNewsEvent {
  id: string;
  title: string;
  timeLusaka: string;
  impact: 'HIGH' | 'MEDIUM';
  enabled: boolean;
}

export type StochasticFilterMode = 'STRICT' | 'NORMAL';

export interface StrategyFilterSwitches {
  emaEnabled: boolean;
  stochEnabled: boolean;
  stochMode: StochasticFilterMode;
  smcEnabled: boolean;
  mtfAgreementEnabled: boolean;
  geminiGateEnabled: boolean;
  newsWindowEnabled: boolean;
  sessionFilterEnabled: boolean;
  riskManagementEnabled: boolean;
  atrStopLossEnabled: boolean;
}

export interface EmaStochasticProConfig {
  emaFast: number; // 9
  emaMid: number; // 21
  emaIntermediate: number; // 50
  emaMajor: number; // 200
  stochK: number; // 14
  stochD: number; // 3
  stochSlowing: number; // 3
  stochOverbought: number; // 80
  stochOversold: number; // 20
  stochMidpoint: number; // 50
  atrPeriod: number; // 14
  atrSlMultiplier: number; // 1.5
  smcLookbackBars: number; // 80
  swingStrength: number; // 2
  m1RefinementEnabled: boolean;
  aiConfidenceThreshold: number; // 75
  maxRiskPercent: number; // 1.0
  maxSimultaneousPositions: number; // 2
  maxTradesPerSession: number; // 5
  minRewardRisk: number; // 2.0
  tp1Rr: number; // 1.0
  tp2Rr: number; // 2.0
  tp3Rr: number; // 3.0
  partialProfitEnabled: boolean;
  moveSlToTp1OnTp1: boolean;
  moveSlToTp2OnTp2: boolean;
  maxSpreadPips: number; // Dynamic max acceptable spread ceiling in points (default 80)
  spreadSensitivity: SpreadSensitivity; // CONSERVATIVE | BALANCED | AGGRESSIVE
  allowHighSpreadTrades: boolean; // Admin-enabled allowance for HIGH spread class
  minNetRewardRisk: number; // Minimum net R:R after spread + commission + slippage
  commissionPerLot: number; // Round-turn commission per 1.00 lot in USD
  estimatedSlippagePoints: number; // Estimated slippage in symbol points
  maxQuoteAgeSeconds: number; // Max live quote age before DATA_UNAVAILABLE
  signalExpiryMinutes: number; // 15
  maxEntryDeviationPips: number; // 15 ($1.50)
  xauusdSymbol: string; // 'GOLD' or 'XAUUSD' / broker suffix
  demoOnlyMode: boolean; // true by default
  liveTradingAuthorized: boolean; // false by default
  allowBuy: boolean;
  allowSell: boolean;
  tradingMode: TradingMode;
  tradingRunState: TradingRunState;
  settingsVersion: number;
  telegramNotifyExecutions: boolean; // Push Telegram alert when trades execute
  telegramNotifyTpSl: boolean; // Push Telegram alert when TP1/TP2/TP3/SL/BE hits
  filterSwitches?: StrategyFilterSwitches;
}

export interface StrategySettings {
  strategyMode?: StrategyModuleId;
  asianStart: string; // '03:00' Lusaka
  asianEnd: string; // '11:00' Lusaka
  londonStart: string; // '11:00' Lusaka
  londonEnd: string; // '19:00' Lusaka
  slPips: number; // 15 pips ($1.50 on GOLD)
  maxSlPips: number; // 25 pips ($2.50) max total SL
  newsClearanceMins: number; // 60 minutes BEFORE & AFTER
  maxTradesPerDay: number; // 10 max trades per day (balanced risk limit)
  maxConsecutiveLosses: number; // 3 losses pause
  riskPercent: number; // 0.5% initial risk per trade
  defaultLotSize: number;
  autoLogSignals: boolean;
  aiApproverEnabled?: boolean;
  maxAutoLotCap: number;
  dailyGuardPct: number; // 5.0% max daily loss
  newsEvents: UsdNewsEvent[];
  emaPro?: EmaStochasticProConfig;
}

export interface M15Candle {
  openTimeMs: number;
  openTimeLusaka: string;
  closeTimeLusaka: string;
  open: number;
  high: number;
  low: number;
  close: number;
  ticksCount: number;
  closed: boolean;
  source: 'tickerall' | 'fallback' | 'history';
}

export interface TimeframeIndicatorSnapshot {
  timeframe: 'H1' | 'M15' | 'M5' | 'M1';
  barsCount: number;
  lastClose: number | null;
  ema9: number | null;
  ema21: number | null;
  ema50: number | null;
  ema200: number | null;
  ema50Slope?: 'RISING' | 'FALLING' | 'FLAT';
  emaBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CHOP';
  isCompressedOrChoppy: boolean;
  stochK: number | null;
  stochD: number | null;
  stochCross: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NONE';
  stochZone: 'OVERSOLD' | 'OVERBOUGHT' | 'NEUTRAL';
  atr: number | null;
}

export interface SmcSwingPoint {
  index: number;
  openTimeMs: number;
  timeLusaka: string;
  type: 'HIGH' | 'LOW';
  price: number;
}

export interface SmcStructureEvent {
  type: 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR';
  price: number;
  timeLusaka: string;
  openTimeMs: number;
}

export interface SmcFvgZone {
  direction: 'BULLISH' | 'BEARISH';
  top: number;
  bottom: number;
  timeLusaka: string;
  openTimeMs: number;
  mitigated: boolean;
  status?: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED';
  fillPct?: number;
}

export interface SmcOrderBlock {
  direction: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  openTimeMs: number;
  timeLusaka: string;
  mitigated: boolean;
  status?: 'FRESH' | 'MITIGATED' | 'INVALIDATED';
}

export interface SmcLiquiditySweep {
  direction: 'BULLISH' | 'BEARISH';
  sweptLevel: number;
  sweepExtreme: number;
  closePrice: number;
  timeLusaka: string;
  openTimeMs: number;
  label: string;
}

export interface SmcAnalysis {
  trendStructure: 'BULLISH' | 'BEARISH' | 'RANGING';
  lastBos: SmcStructureEvent | null;
  lastChoch: SmcStructureEvent | null;
  lastSweep: SmcLiquiditySweep | null;
  equalHighs: number[];
  equalLows: number[];
  swingHighs: SmcSwingPoint[];
  swingLows: SmcSwingPoint[];
  activeBullishObs: SmcOrderBlock[];
  activeBearishObs: SmcOrderBlock[];
  allBullishObs?: SmcOrderBlock[];
  allBearishObs?: SmcOrderBlock[];
  activeBullishFvgs: SmcFvgZone[];
  activeBearishFvgs: SmcFvgZone[];
  allBullishFvgs?: SmcFvgZone[];
  allBearishFvgs?: SmcFvgZone[];
  dealingRangeHigh: number | null;
  dealingRangeLow: number | null;
  equilibriumPrice: number | null;
  priceZone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM' | 'UNKNOWN';
  bullishSetupPresent: boolean;
  bearishSetupPresent: boolean;
  evidenceSummary: string[];
}

export interface EmaStochasticProSnapshot {
  h1: TimeframeIndicatorSnapshot;
  m15: TimeframeIndicatorSnapshot;
  m5: TimeframeIndicatorSnapshot;
  m1: TimeframeIndicatorSnapshot;
  smc: SmcAnalysis;
  m15Smc?: SmcAnalysis;
  activeSetupType?: SetupType | null;
  stochNote?: string;
  confirmationScore?: number;
  overallTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  marketCondition: 'TRENDING' | 'CHOPPY_SIDEWAYS' | 'HIGH_VOLATILITY' | 'LOW_DATA';
  spreadPips: number | null;
  spreadAllowed: boolean;
  spreadEvaluation?: DynamicSpreadEvaluation;
  symbolSpec?: SymbolSpecification;
  atrPips: number | null;
  pullbackToEma: 'EMA_9' | 'EMA_21' | 'NONE';
  confirmationCandle: 'BULLISH_CLOSE' | 'BEARISH_CLOSE' | 'NONE';
  signalExpiresAt: string | null;
  newsFeedStatus: 'CALENDAR_CONFIGURED' | 'NEWS_DATA_UNAVAILABLE';
}

export interface SignalHistoryEntry {
  id: string;
  timestamp: string;
  lusakaTime: string;
  strategy: TradingSessionTag;
  strategyModule?: StrategyModuleId;
  setupType?: SetupType;
  action: 'BUY' | 'SELL' | 'BLOCKED';
  symbol: string;
  price: number | null;
  stop?: number | null;
  tp1?: number | null;
  tp2?: number | null;
  tp3?: number | null;
  emaAlignment?: string;
  stochReading?: string;
  smcEvidence?: string;
  aiConfidence?: number | null;
  signalStatus?: 'GENERATED' | 'APPROVED' | 'REJECTED' | 'WAITING' | 'EXECUTED' | 'EXPIRED' | 'BLOCKED';
  setupStatus: string;
  blockReason: string;
}

export interface StrategyConditionItem {
  label: string;
  passed: boolean;
  detail: string;
}

export interface TradeSignal {
  id: string;
  timestamp: string;
  lusakaTime: string;
  strategy: TradingSessionTag;
  strategyModule?: StrategyModuleId;
  setupType?: SetupType;
  action: SignalAction;
  symbol: string;
  entry: number | null;
  stop: number | null;
  tp1: number | null; // 1:1 R:R partial
  tp2: number | null; // 1:2 R:R minimum target
  tp3?: number | null; // 1:3 R:R runner target
  target: number | null; // Primary final target for broker dispatch
  rrRatio: number;
  netRrRatio?: number | null;
  estimatedCostDollars?: number | null;
  riskDollars: number;
  suggestedLots: number;
  reason: string;
  setupLabel?: string;
  blockReason?: string | null;
  expiresAt?: string | null;
  emaSummary?: string;
  stochSummary?: string;
  smcSummary?: string;
  conditions: StrategyConditionItem[];
}

export interface AiTradeApproval {
  id: string;
  model: string;
  timestamp: string;
  lusakaTime: string;
  side: 'BUY' | 'SELL' | 'WAIT';
  symbol: string;
  entry: number | null;
  stop: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3?: number | null;
  slDistancePips: number | null;
  status: 'APPROVED' | 'REJECTED' | 'WAITING FOR CONFIRMATION' | 'ERROR';
  approved: boolean;
  confidencePct: number;
  summary: string;
  ruleAudit: string[];
  errorMessage?: string | null;
}

export interface TradeLogEntry {
  id: string;
  signalId?: string;
  orderId?: string | null;
  dateLusaka: string;
  timeLusaka: string;
  timestamp: string;
  closedAt?: string | null;
  session: TradingSessionTag;
  strategyModule?: StrategyModuleId;
  marketCondition?: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entry: number;
  stop: number;
  tp1?: number | null;
  tp2?: number | null;
  tp3?: number | null;
  target: number;
  tp1Hit?: boolean;
  tp2Hit?: boolean;
  tp1RealizedPnl?: number | null;
  tp2RealizedPnl?: number | null;
  breakevenMoved?: boolean;
  rrRatio: number;
  lots: number;
  riskDollars: number;
  status: 'SIGNALED' | 'OPEN' | 'TP_HIT' | 'SL_HIT' | 'CLOSED';
  executionStatus?: 'SIGNAL_ONLY' | 'SUBMITTED' | 'FILLED' | 'REJECTED' | 'DEMO_SIMULATED' | 'EXECUTION_UNAVAILABLE';
  exitPrice: number | null;
  pnlDollars: number | null;
  commissionDollars?: number | null;
  swapDollars?: number | null;
  slippagePips?: number | null;
  notes: string;
  setupStatus?: string;
  executionMode?: 'AUTO' | 'MANUAL';
  feedSource?: string;
  brokerName?: string;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
  aiApproval?: AiTradeApproval | null;
}

export interface TradeOrderRecord {
  id: string;
  signalId: string;
  idempotencyKey: string;
  timestamp: string;
  lusakaTime: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  requestedEntry: number;
  actualFillPrice: number | null;
  lots: number;
  stop: number;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  status:
    | 'SUBMITTED'
    | 'ACCEPTED'
    | 'FILLED'
    | 'REJECTED'
    | 'EXECUTION_UNAVAILABLE'
    | 'UNCONFIRMED'
    | 'DEMO_SIMULATED';
  brokerOrderId: string | null;
  environment: 'DEMO' | 'LIVE';
  adapterUsed: 'TICKERALL_API' | 'BROKER_BRIDGE' | 'DEMO_PAPER' | 'NONE';
  errorMessage: string | null;
  tickerAllAccountId?: string | null;
  brokerTicket?: number | string | null;
  brokerComment?: string | null;
  errorCode?: string | null;
  executionUncertain?: boolean;
  verifiedViaBrokerPositions?: boolean;
  closePrice?: number | null;
  realizedProfit?: number | null;
}

export interface RiskEventRecord {
  id: string;
  timestamp: string;
  lusakaTime: string;
  category:
    | 'DAILY_LOSS_LIMIT'
    | 'CONSECUTIVE_LOSSES'
    | 'MAX_TRADES'
    | 'MAX_POSITIONS'
    | 'SPREAD_FILTER'
    | 'NEWS_BLACKOUT'
    | 'EMERGENCY_STOP'
    | 'STALE_DATA'
    | 'DISCONNECTED';
  detail: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
}

export interface AuditLogRecord {
  id: string;
  version: number;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

export interface PerformanceMetricsSummary {
  totalSignals: number;
  approvedSignals: number;
  rejectedSignals: number;
  waitingSignals: number;
  executedTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  grossProfit: number;
  grossLoss: number;
  netProfit: number;
  profitFactor: number;
  averageRr: number;
  maxDrawdownPct: number;
  avgTradeDurationMins: number;
  totalCommission: number;
  totalSwap: number;
  signalOnlyStats: {
    count: number;
    wins: number;
    losses: number;
    winRatePct: number;
    theoreticalNetDollars: number;
  };
  actualExecutionStats: {
    count: number;
    wins: number;
    losses: number;
    winRatePct: number;
    netDollars: number;
  };
  bySession: Record<
    TradingSessionTag,
    { trades: number; wins: number; netProfit: number }
  >;
  byMarketCondition: Array<{
    condition: string;
    trades: number;
    wins: number;
    netProfit: number;
  }>;
}

export interface DaySessionLevels {
  dateLusaka: string;
  pdh: number | null;
  pdl: number | null;
  prevDayDate: string | null;
  asianHigh: number | null;
  asianLow: number | null;
  londonHigh: number | null;
  londonLow: number | null;
  asianTradesToday: number;
  londonTradesToday: number;
  totalTradesToday: number;
  consecutiveLossesToday: number;
  manualOverride: boolean;
}

export interface BacktestEquityPoint {
  index: number;
  timestampMs: number;
  dateLusaka: string;
  timeLusaka: string;
  balance: number;
  pnlDollars: number;
  label: string;
}

export interface BacktestTradeResult {
  id: string;
  openTimeMs?: number;
  dateLusaka: string;
  timeLusaka: string;
  session: TradingSessionTag;
  side: 'BUY' | 'SELL';
  status: 'EXECUTED' | 'BLOCKED';
  entry: number;
  stop: number;
  tp1: number;
  tp2: number;
  tp3?: number;
  target: number;
  tp1Hit: boolean;
  tp2Hit?: boolean;
  exit: number;
  outcome: 'WIN' | 'LOSS' | 'OPEN' | 'BLOCKED';
  pnlR: number;
  lotsUsed: number;
  balanceBefore: number;
  balanceAfter: number;
  pnlDollars: number;
  commissionDollars?: number;
  slippageDollars?: number;
  setupStatus: string;
  setupType?: SetupType;
  reason: string;
  blockReason: string;
  wouldHaveBeenOutcome: 'WIN' | 'LOSS' | 'OPEN' | null;
  wouldHaveBeenR: number | null;
  counterfactualNote: string | null;
}

export interface BacktestSplitMetric {
  label: 'Train (60%)' | 'Validation (20%)' | 'Out-of-Sample (20%)';
  candlesCount: number;
  trades: number;
  winRatePct: number;
  netProfitDollars: number;
  profitFactor: number;
  maxDrawdownPct: number;
}

export interface BacktestDebugStats {
  barsChecked: number;
  skippedByEma: number;
  skippedByStoch: number;
  skippedBySmc: number;
  skippedByTimeframeDisagreement: number;
  skippedByRiskOrDailyLoss: number;
  tradesTaken: number;
  earlyExitReason?: string | null;
}

export interface BacktestSummary {
  hasRealData: boolean;
  strategyModule?: StrategyModuleId;
  errorCode?: 'NO_MASTER_FEED' | 'PERIOD_UNAVAILABLE' | null;
  errorMessage?: string | null;
  dataSource: string;
  lastUpdatedAt: string | null;
  periodDays: 30 | 90 | 180;
  periodLabel: string;
  candlesTested: number;
  m15CandlesCount: number;
  m5CandlesCount?: number;
  h1CandlesCount: number;
  d1DaysCount: number;
  daysTested: number;
  weeksTested: number;
  totalTrades: number;
  wins: number;
  losses: number;
  tp1PartialsHit: number;
  winRatePct: number;
  netR: number;
  profitFactor?: number;
  avgRr?: number;
  startingBalance: number;
  endingBalance: number;
  balanceGrowthPct: number;
  totalProfitDollars: number;
  totalLossDollars: number;
  netProfitDollars: number;
  largestWinDollars: number;
  largestLossDollars: number;
  maxDrawdownPct: number;
  maxAutoLotCap: number;
  skippedSetupsCount: number;
  activeFilters?: string[];
  debugStats?: BacktestDebugStats;
  splits?: BacktestSplitMetric[];
  assumptions?: {
    spreadPips: number;
    commissionPerLot: number;
    slippagePips: number;
  };
  spreadComparison?: SpreadFilterComparisonReport;
  equityCurve: BacktestEquityPoint[];
  trades: BacktestTradeResult[];
  blockedEntries: BacktestTradeResult[];
  allEntries: BacktestTradeResult[];
}

export interface AutoLotTierInfo {
  balance: number;
  tierLot: number;
  effectiveLot: number;
  maxAutoLotCap: number;
  nextTierBalance: number | null;
  nextTierLot: number | null;
  progressPct: number;
  tierLabel: string;
}

export interface ProxyFeedStatusInfo {
  status: 'LIVE' | 'OFFLINE' | 'LOCKED' | 'RECONNECTING';
  label: string;
  isLive: boolean;
  reconnecting?: boolean;
  lastUpdatedAt?: string | null;
  message: string;
}

export type TelegramConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'AWAITING_CODE'
  | 'AWAITING_2FA'
  | 'CONNECTED'
  | 'LISTENING';

export interface ParsedTelegramSignal {
  isSignal: boolean;
  pair: string | null;
  direction: 'BUY' | 'SELL' | null;
  entry: number | null;
  entryIsMarket?: boolean;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  reason?: string;
  executionStatus?:
    | 'NOT_SIGNAL'
    | 'IGNORED_SETTING'
    | 'QUEUED'
    | 'EXECUTED'
    | 'BLOCKED'
    | 'DUPLICATE';
  executionNote?: string | null;
  tradeId?: string | null;
  orderId?: string | null;
}

export interface TelegramChannelMessage {
  id: string;
  telegramMessageId: number;
  channelId: string;
  channelTitle: string;
  text: string;
  receivedAt: string;
  lusakaTime: string;
  parsed: ParsedTelegramSignal;
}

export type SignalSourceMode = 'STRATEGY' | 'TELEGRAM' | 'BOTH';

export interface TelegramListenerPublicState {
  apiId: string;
  hasApiHash: boolean;
  apiHashLast4: string;
  phoneNumber: string;
  channelTarget: string;
  resolvedChannelTitle: string | null;
  resolvedChannelId: string | null;
  status: TelegramConnectionStatus;
  hasSession: boolean;
  isCodeViaApp?: boolean;
  autoExecuteSignals: boolean;
  signalSource?: SignalSourceMode;
  lastError: string | null;
  lastMessageAt: string | null;
  envFallbackConfigured: boolean;
  messages: TelegramChannelMessage[];
}

export interface BotStateSnapshot {
  strategyModule: StrategyModuleId;
  lusakaDate: string;
  lusakaTime: string;
  lusakaMinutes: number;
  lusakaWeekday: string;
  isWeekend: boolean;
  m15HistoryCount: number;
  m5HistoryCount?: number;
  m1HistoryCount?: number;
  h1HistoryCount?: number;
  phase: SessionPhase;
  phaseLabel: string;
  activeStrategyName: string;
  brokerFeedLabel: string;
  newsStatus: {
    clear: boolean;
    blockingEvent: UsdNewsEvent | null;
    minutesUntil: number | null;
    feedAvailable?: boolean;
  };
  settings: StrategySettings;
  levels: DaySessionLevels;
  currentCandle: M15Candle | null;
  currentM5Candle?: M15Candle | null;
  closedCandles: M15Candle[];
  closedM5Candles?: M15Candle[];
  closedH1Candles?: M15Candle[];
  emaPro?: EmaStochasticProSnapshot;
  spreadEvaluation?: DynamicSpreadEvaluation;
  spreadRejectedCount?: number;
  acceptedAbove45Count?: number;
  symbolSpec?: SymbolSpecification;
  latestQuote?: {
    bid: number | null;
    ask: number | null;
    last: number | null;
    spreadPrice: number | null;
    spreadPoints: number | null;
    timestamp: string | null;
    source: string;
    ageMs: number | null;
    hasTwoSidedQuote: boolean;
    isFallbackOnly?: boolean;
  };
  activeSignal: TradeSignal;
  recentSignals: TradeSignal[];
  signalHistory: SignalHistoryEntry[];
  tradeLog: TradeLogEntry[];
  tradeOrders?: TradeOrderRecord[];
  riskEvents?: RiskEventRecord[];
  auditLogs?: AuditLogRecord[];
  notifications?: Array<{ id: string; timestamp: string; title: string; detail: string; level: 'INFO' | 'WARNING' | 'CRITICAL' }>;
  performance?: PerformanceMetricsSummary;
  dailyPnlDollars?: number;
  dailyPnlPct?: number;
  dailyDrawdownPct?: number;
  dailyGuardHit?: boolean;
  consecutiveLossesToday?: number;
  autoLotInfo?: AutoLotTierInfo;
  feedInfo?: ProxyFeedStatusInfo;
  lastAiApproval?: AiTradeApproval | null;
  pendingAiApproval?: boolean;
  telegram?: TelegramListenerPublicState;
}

export type SubscriptionPlan = 'weekly' | 'monthly' | 'quarterly';
export type UserStatus = 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'BLOCKED';

export interface PlanPricing {
  weekly: { label: string; kwacha: number; usd: number; days: number };
  monthly: { label: string; kwacha: number; usd: number; days: number };
  quarterly: { label: string; kwacha: number; usd: number; days: number };
}

export interface MoMoConfig {
  airtelNumber: string;
  mtnNumber: string;
  recipientName: string;
  whatsappRenewNumber: string;
}

export interface PublicBusinessConfig {
  momo: MoMoConfig;
  plans: PlanPricing;
}

export interface BrokerAccountSetup {
  platformMt5: boolean;
  accountStandard: boolean;
  currencyUsd: boolean;
  leverageValid: boolean;
  hasWrongMt4OrCtrader: boolean;
  hasWrongCentOrEcn: boolean;
  hasWrongZmwOrEur: boolean;
  selectedBrokerPreset?: BrokerPreset;
  accountVariant?: BrokerAccountVariant;
  confirmedAt?: string | null;
}

export interface UserPublicProfile {
  id: string;
  fullName: string;
  phone: string;
  brokerName: string;
  brokerServer: string;
  mt5Login: string;
  brokerApiKeyLast4: string;
  hasBrokerApiKey: boolean;
  brokerBridgeUrl: string;
  brokerConnected: boolean;
  brokerSetup: BrokerAccountSetup;
  brokerSetupComplete: boolean;
  brokerSetupWrongAccount: boolean;
  accountType: 'Demo' | 'Live';
  status: UserStatus;
  plan: SubscriptionPlan;
  planLabel: string;
  amountLabel: string;
  paymentMethod: 'Airtel MoMo' | 'MTN MoMo';
  transactionId: string;
  hasScreenshot: boolean;
  submittedAt: string;
  approvedAt: string | null;
  expiresAt: string | null;
  daysLeft: number;
  feedAccess: boolean;
  autoTradeEnabled: boolean;
  balance: number;
  equity: number;
  lastBalanceSyncAt?: string | null;
  balanceSyncSource?: 'TICKERALL_MT5' | 'BROKER_BRIDGE' | 'TRADE_PNL' | 'MANUAL' | null;
  firebaseLinked?: boolean;
  firebaseEmail?: string | null;
  createdAt: string;
}

export interface UserSyncBundle {
  appUserId: string;
  ownerId: string;
  fullName: string;
  phone: string;
  normalizedPhone: string;
  email: string;
  passwordHash: string;
  brokerName: string;
  brokerServer: string;
  mt5Login: string;
  brokerApiKeyLast4: string;
  hasBrokerApiKey: boolean;
  brokerBridgeUrl: string;
  brokerConnected: boolean;
  brokerSetup: BrokerAccountSetup;
  accountType: 'Demo' | 'Live';
  status: UserStatus;
  plan: SubscriptionPlan;
  amountKwacha: number;
  amountUsd: number;
  paymentMethod: 'Airtel MoMo' | 'MTN MoMo';
  transactionId: string;
  hasScreenshot: boolean;
  submittedAt: string;
  approvedAt: string | null;
  expiresAt: string | null;
  feedAccess: boolean;
  autoTradeEnabled: boolean;
  balance: number;
  equity: number;
  lastBalanceSyncAt?: string | null;
  balanceSyncSource?: 'TICKERALL_MT5' | 'BROKER_BRIDGE' | 'TRADE_PNL' | 'MANUAL' | null;
  settings: StrategySettings;
  levels: DaySessionLevels;
  trades: TradeLogEntry[];
  createdAt: string;
  firestoreUpdatedAt?: string | null;
}

export interface AdminUserRow extends UserPublicProfile {
  screenshotDataUrl: string | null;
  totalTrades: number;
  openTradesCount: number;
}

export interface AdminDashboardData {
  totals: {
    totalUsers: number;
    totalActiveUsers: number;
    pendingUsers: number;
    totalCollectedMonthKwacha: number;
    totalCollectedMonthUsd: number;
    expiringThisWeek: number;
    tickerAllStatus: 'LIVE' | 'OFFLINE' | 'CONNECTING';
    tickerAllQuotaUsed: number;
    activeFeedUsers: number;
  };
  tickerAllConfig: {
    hasMasterKey: boolean;
    masterKeyLast4: string;
    baseUrl: string;
    brokerServer: string;
    mt5AccountNumber: string;
    hasMasterPassword: boolean;
    desiredConnected: boolean;
    latestGoldPrice: number | null;
    lastTickAt: string | null;
    lastError: string | null;
  };
  spreadPolicy?: AdminSpreadPolicy;
  liveSpreadEvaluation?: DynamicSpreadEvaluation | null;
  momo: MoMoConfig;
  plans: PlanPricing;
  users: AdminUserRow[];
}

export interface MasterConfigSyncBundle {
  baseUrl: string;
  brokerServer: string;
  mt5AccountNumber: string;
  apiKeyLast4: string;
  hasMasterKey: boolean;
  hasMasterPassword: boolean;
  apiKeyEnc: string;
  passwordEnc: string;
  quotaUsed: number;
  desiredConnected: boolean;
}

// =========================================================================
// CENTRAL SIGNALS-ONLY PLATFORM TYPES
// =========================================================================

export type CentralSignalStatus =
  | 'ANALYSING'
  | 'PENDING'
  | 'NEW'
  | 'ACTIVE'
  | 'ENTRY_REACHED'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_HIT'
  | 'STOP_LOSS_HIT'
  | 'INVALIDATED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REVIEW_REQUIRED';

export type CentralNotificationType =
  | 'NEW_BUY'
  | 'NEW_SELL'
  | 'ENTRY_REACHED'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_HIT'
  | 'STOP_LOSS_HIT'
  | 'INVALIDATED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REVIEW_REQUIRED'
  | 'ADMIN_ANNOUNCEMENT';

export type SignalDeliveryEventKey =
  | 'CREATED'
  | 'ENTRY_REACHED'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_HIT'
  | 'STOP_LOSS_HIT'
  | 'INVALIDATED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REVIEW_REQUIRED'
  | 'CORRECTED';

export type DeliveryChannelStatus =
  | 'IDLE'
  | 'PENDING'
  | 'SENT'
  | 'RETRYING'
  | 'FAILED'
  | 'DISABLED'
  | 'UNCONFIGURED';

export interface PendingDeliveryEvent {
  eventKey: SignalDeliveryEventKey;
  note?: string;
  enqueuedAt: string;
}

export interface ChannelDeliveryState {
  status: DeliveryChannelStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastAttemptAt: string | null;
  lastSentAt: string | null;
  lastError: string | null;
  messageId: string | null;
  deliveredEvents: SignalDeliveryEventKey[];
  pendingEvents: PendingDeliveryEvent[];
  lastEventRecipients?: number | null;
  lastEventFailures?: number | null;
}

export interface SignalAuditEntry {
  id: string;
  timestampUtc: string;
  lusakaTime: string;
  actor: string;
  action: 'CREATED' | 'PUBLISHED' | 'CORRECTED' | 'CANCELLED' | 'INVALIDATED' | 'REPUBLISH_TELEGRAM' | 'RETRY_PUSH' | 'REVIEW_FLAGGED';
  reason: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface TelegramChannelPublicConfig {
  hasBotToken: boolean;
  botTokenLast4: string;
  botTokenSource: 'ADMIN' | 'ENV' | 'NONE';
  channelId: string;
  channelSource: 'ADMIN' | 'ENV' | 'NONE';
  enabled: boolean;
  connectionStatus: 'CONNECTED' | 'DISCONNECTED' | 'UNCONFIGURED' | 'ERROR';
  botUsername: string | null;
  channelTitle: string | null;
  lastPublishedAt: string | null;
  lastError: string | null;
  lastTestAt: string | null;
  lastTestStatus: 'OK' | 'ERROR' | null;
  setupChecklist: string[];
}

export interface SignalDeliveryLogEntry {
  id: string;
  timestampUtc: string;
  lusakaTime: string;
  channel: 'TELEGRAM';
  signalId: string | null;
  eventKey: SignalDeliveryEventKey | 'TEST';
  status: 'SENT' | 'RETRYING' | 'FAILED' | 'SKIPPED' | 'UNCONFIGURED';
  attempt: number;
  detail: string;
  error: string | null;
}

export interface CentralSignalStatusEvent {
  status: CentralSignalStatus;
  timestamp: string;
  lusakaTime: string;
  price: number | null;
  note: string;
}

export interface ConfidenceBreakdownItem {
  label: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface HowToTakeTradeStep {
  stepNumber: number;
  title: string;
  content: string;
}

export interface HowToTakeTradeGuide {
  steps: HowToTakeTradeStep[];
  chasingWarning: string;
  lotSizeFormula: {
    exampleBalance: number;
    exampleRiskPct: number;
    exampleRiskUsd: number;
    stopDistancePrice: number | null;
    contractSize: number;
    formulaText: string;
    estimatedLot: number | null;
  };
  glossary: Array<{ term: string; meaning: string }>;
}

export interface CentralEmaDetail {
  period: number;
  value: number | null;
  priceRelation: 'ABOVE' | 'BELOW' | 'AT_EMA' | 'UNAVAILABLE';
  slope: 'RISING' | 'FALLING' | 'FLAT' | 'UNAVAILABLE';
  role: string;
}

export interface CentralEmaTimeframeAnalysis {
  timeframe: 'H1' | 'M15' | 'M5';
  barsCount: number;
  available: boolean;
  emas: CentralEmaDetail[];
  alignment: 'BULLISH_ALIGNED' | 'BEARISH_ALIGNED' | 'MIXED' | 'CHOPPY' | 'UNAVAILABLE';
  recentCrossover: 'BULLISH_9_21' | 'BEARISH_9_21' | 'BULLISH_21_50' | 'BEARISH_21_50' | 'NONE';
  smcAgreement: 'AGREES' | 'DISAGREES' | 'NEUTRAL' | 'UNAVAILABLE';
  summary: string;
}

export interface CentralRsiAnalysis {
  period: 14;
  available: boolean;
  value: number | null;
  prevValue: number | null;
  condition: 'OVERBOUGHT' | 'OVERSOLD' | 'BULLISH_MOMENTUM' | 'BEARISH_MOMENTUM' | 'NEUTRAL' | 'UNAVAILABLE';
  momentum: 'RISING' | 'FALLING' | 'FLAT' | 'UNAVAILABLE';
  plainSummary: string;
}

export interface CentralAtrAnalysis {
  period: 14;
  available: boolean;
  value: number | null;
  pips: number | null;
  volatilityLabel: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME' | 'UNAVAILABLE';
  recommendedSlDistance: number | null;
  plainSummary: string;
}

export interface CentralOrderBlockItem {
  direction: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  timeLusaka: string;
  openTimeMs: number;
  status: 'FRESH' | 'MITIGATED' | 'INVALIDATED';
  note: string;
}

export interface CentralFvgItem {
  direction: 'BULLISH' | 'BEARISH';
  top: number;
  bottom: number;
  timeLusaka: string;
  openTimeMs: number;
  status: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED';
  fillPct: number;
}

export interface CentralLiquidityPoolItem {
  type: 'BSL' | 'SSL' | 'EQH' | 'EQL';
  price: number;
  status: 'ACTIVE' | 'SWEPT';
  timeLusaka: string | null;
  note: string;
}

export interface CentralMarketAnalysisSnapshot {
  generatedAt: string;
  lusakaTime: string;
  instrument: string;
  dataAvailable: boolean;
  feedConnected: boolean;
  dataSourceLabel: string;
  unavailableReason: string | null;
  // Section A: Market Overview
  marketOverview: {
    currentPrice: number | null;
    recentDirection: 'UP' | 'DOWN' | 'SIDEWAYS' | 'UNAVAILABLE';
    marketBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';
    htfTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNAVAILABLE';
    ltfTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'UNAVAILABLE';
    marketCondition: 'TRENDING' | 'CHOPPY_SIDEWAYS' | 'HIGH_VOLATILITY' | 'LOW_DATA';
    volatilityLabel: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME' | 'UNAVAILABLE';
    spreadPoints: number | null;
    spreadLabel: string;
    sessionPhase: SessionPhase;
    isWeekend: boolean;
  };
  // Section B: Market Structure
  marketStructure: {
    available: boolean;
    timeframeUsed: 'M15' | 'M5' | 'NONE';
    trendStructure: 'BULLISH' | 'BEARISH' | 'RANGING' | 'UNAVAILABLE';
    sequenceLabel: string;
    swingHighs: SmcSwingPoint[];
    swingLows: SmcSwingPoint[];
    lastBos: SmcStructureEvent | null;
    lastChoch: SmcStructureEvent | null;
    recentConfirmedEvents: Array<SmcStructureEvent & { confirmationLabel: 'CONFIRMED' }>;
    plainSummary: string;
  };
  // Section C: Liquidity Analysis
  liquidityAnalysis: {
    available: boolean;
    buySidePools: CentralLiquidityPoolItem[];
    sellSidePools: CentralLiquidityPoolItem[];
    equalHighs: number[];
    equalLows: number[];
    lastSweep: SmcLiquiditySweep | null;
    potentialTargets: Array<{ label: string; price: number; side: 'ABOVE' | 'BELOW' }>;
    plainSummary: string;
  };
  // Section D: Order Blocks
  orderBlockAnalysis: {
    available: boolean;
    bullishObs: CentralOrderBlockItem[];
    bearishObs: CentralOrderBlockItem[];
    plainSummary: string;
  };
  // Section E: Fair Value Gaps
  fvgAnalysis: {
    available: boolean;
    bullishFvgs: CentralFvgItem[];
    bearishFvgs: CentralFvgItem[];
    plainSummary: string;
  };
  // Section F: Complete EMA 9/21/50/200 Analysis
  emaAnalysis: {
    h1: CentralEmaTimeframeAnalysis;
    m15: CentralEmaTimeframeAnalysis;
    m5: CentralEmaTimeframeAnalysis;
    crossTimeframeAgreement: 'ALIGNED_BULLISH' | 'ALIGNED_BEARISH' | 'CONFLICTING' | 'CHOPPY' | 'UNAVAILABLE';
    plainSummary: string;
  };
  // Section G: RSI 14 & ATR & Stochastic Analysis
  momentumAndVolatility: {
    rsi14M15: CentralRsiAnalysis;
    rsi14M5: CentralRsiAnalysis;
    atrM15: CentralAtrAnalysis;
    atrM5: CentralAtrAnalysis;
    stochasticM5: {
      k: number | null;
      d: number | null;
      zone: 'OVERSOLD' | 'OVERBOUGHT' | 'NEUTRAL';
      cross: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NONE';
      note: string;
    };
  };
  // Section H: Complete Trade Setup Analysis
  tradeSetupAnalysis: {
    bullishCase: string[];
    bearishCase: string[];
    agreeingFactors: string[];
    disagreeingFactors: string[];
    invalidationLevel: number | null;
    invalidationReason: string;
    recommendedDirection: SignalAction;
    entryPrice: number | null;
    entryZoneMin: number | null;
    entryZoneMax: number | null;
    stopLoss: number | null;
    tp1: number | null;
    tp2: number | null;
    tp3: number | null;
    rrRatio: number | null;
    confidenceScore: number;
    confidenceBreakdown: ConfidenceBreakdownItem[];
    priceZone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM' | 'UNKNOWN';
    dealingRangeHigh: number | null;
    dealingRangeLow: number | null;
    equilibriumPrice: number | null;
    disclaimer: string;
  };
  // Section I: Final AI Market Verdict
  finalVerdict: {
    action: SignalAction;
    headline: string;
    currentDirection: string;
    actionToTake: string;
    liquidityTarget: string;
    structureSummary: string;
    emaSummary: string;
    rsiSummary: string;
    confirmationsSufficient: boolean;
    whatToWaitFor: string;
    source: 'GEMINI_AI' | 'DETERMINISTIC_ENGINE';
    updatedAt: string;
  };
  multiTimeframeAlignment?: MultiTimeframeAlignment;
  activeMode?: StrategyMode;
  confidenceLevel?: SignalConfidenceLevel;
}

export interface MultiTimeframeAlignment {
  h1Bias: 'BULLISH' | 'BEARISH' | 'SIDEWAYS' | 'CHOP' | 'UNAVAILABLE';
  h1Confirmed: boolean;
  h1Summary: string;
  m15Setup: 'BULLISH' | 'BEARISH' | 'CONFLICT' | 'NO_SETUP' | 'UNAVAILABLE';
  m15Confirmed: boolean;
  m15Summary: string;
  m5Entry: 'BULLISH' | 'BEARISH' | 'WAITING' | 'UNAVAILABLE';
  m5Confirmed: boolean;
  m5Summary: string;
  overallAlignment:
    | 'ALIGNED_BULLISH'
    | 'ALIGNED_BEARISH'
    | 'H1_M15_CONFLICT'
    | 'WAITING_M5_ENTRY'
    | 'WAIT_INCOMPLETE';
  alignedLabel: string;
  rejectionReasons: string[];
  completedCandlesOnly: boolean;
}

export type StrategyMode = 'STRICT' | 'BALANCED' | 'EASY';

export type SignalConfidenceLevel =
  | 'High confidence'
  | 'Moderate confidence'
  | 'Developing setup'
  | 'No valid signal';

export interface StrategyModeChangeRecord {
  id: string;
  previousMode: StrategyMode;
  newMode: StrategyMode;
  changedBy: string;
  changedByEmail?: string | null;
  changedAtUtc: string;
  changedAtLusaka: string;
  dateLusaka: string;
  note?: string;
}

export type ScheduledReportPeriod = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface MinimumRrSettings {
  minTp1Rr: number;
  minTp2Rr: number;
  minTp3Rr: number;
  enforceMinimumRr: boolean;
  transactionCostPoints?: number | null;
}

export interface SignalRiskRewardSummary {
  riskPoints: number | null;
  tp1RewardPoints: number | null;
  tp2RewardPoints: number | null;
  tp3RewardPoints: number | null;
  tp1Rr: number | null;
  tp2Rr: number | null;
  tp3Rr: number | null;
  plannedRr: number | null;
  achievedRr: number | null;
  realizedRr: number | null;
  transactionCostPoints?: number | null;
  plannedColor: 'GREEN' | 'BLUE' | 'YELLOW' | 'RED' | 'NONE';
  meetsMinimumRr: boolean;
  validationNotes?: string[];
}

export interface ModePerformanceSummary {
  mode: StrategyMode;
  totalSignals: number;
  completedSignals: number;
  winningSignals: number;
  losingSignals: number;
  breakevenSignals: number;
  pendingSignals: number;
  expiredSignals: number;
  cancelledSignals: number;
  tp1Hits: number;
  tp2Hits: number;
  tp3Hits: number;
  slHits: number;
  tp1HitPct?: number;
  tp2HitPct?: number;
  tp3HitPct?: number;
  averagePlannedRr?: number;
  averageAchievedRr?: number;
  averageRealizedRr?: number;
  winRatePct: number;
  decisiveWinRatePct: number;
}

export interface ScheduledPerformanceReport {
  id: string;
  period: ScheduledReportPeriod;
  periodKey: string;
  periodLabel: string;
  startDateLusaka: string;
  endDateLusaka: string;
  generatedAtUtc: string;
  generatedAtLusaka: string;
  totalSignals: number;
  completedSignals: number;
  winningSignals: number;
  losingSignals: number;
  breakevenSignals: number;
  pendingSignals: number;
  expiredSignals: number;
  cancelledSignals: number;
  tp1Hits: number;
  tp2Hits: number;
  tp3Hits: number;
  slHits: number;
  tp1HitPct?: number;
  tp2HitPct?: number;
  tp3HitPct?: number;
  averagePlannedRr?: number;
  averageAchievedRr?: number;
  averageRealizedRr?: number;
  winRatePct: number;
  decisiveWinRatePct: number;
  byMode: Record<StrategyMode, ModePerformanceSummary>;
  previousMonthComparison?: {
    previousPeriodLabel: string;
    previousCompletedSignals: number;
    previousWinRatePct: number;
    winRateDeltaPct: number;
    totalSignalsDelta: number;
  } | null;
  contributingSignalIds: string[];
  telegramSent: boolean;
  telegramMessageId: string | null;
  telegramSentAt: string | null;
  telegramError: string | null;
}

export interface CentralSignalRecord {
  id: string;
  setupKey: string;
  instrument: string;
  direction: SignalAction; // BUY | SELL | WAIT
  strategyMode?: StrategyMode;
  confidenceLevel?: SignalConfidenceLevel;
  currentPriceAtCreation: number | null;
  lastMonitoredPrice: number | null;
  lastMonitoredAt: string | null;
  entryPrice: number | null;
  entryZoneMin: number | null;
  entryZoneMax: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rrRatio: number | null;
  timeframe: string; // e.g. 'M5' or 'M5 / M15 / H1'
  generatedAt: string;
  lusakaDate: string;
  lusakaTime: string;
  expiresAt: string | null;
  confidenceScore: number;
  confidenceBreakdown: ConfidenceBreakdownItem[];
  confidenceDisclaimer: string;
  marketTrend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  status: CentralSignalStatus;
  statusHistory: CentralSignalStatusEvent[];
  rationale: string;
  invalidationLevel: number | null;
  invalidationReason: string | null;
  emaSummary: string;
  stochSummary: string;
  rsi14: number | null;
  atr: number | null;
  smcSummary: string;
  aiVerdict: {
    decision: 'APPROVED' | 'REJECTED' | 'WAITING FOR CONFIRMATION' | 'NOT_RUN';
    confidencePct: number;
    summary: string;
    source: 'GEMINI_AI' | 'DETERMINISTIC_ENGINE';
    ruleAudit: string[];
  };
  howToTakeTrade: HowToTakeTradeGuide;
  source: 'AI_STRATEGY' | 'TELEGRAM' | 'MANUAL_ADMIN';
  published: boolean;
  entryReachedAt?: string | null;
  completedAt?: string | null;
  tp1HitAt: string | null;
  tp2HitAt: string | null;
  tp3HitAt: string | null;
  slHitAt: string | null;
  closedOutcome:
    | 'WIN_TP1'
    | 'WIN_TP2'
    | 'WIN_TP3'
    | 'LOSS_SL'
    | 'BREAKEVEN'
    | 'EXPIRED'
    | 'CANCELLED'
    | 'INVALIDATED'
    | 'OPEN'
    | null;
  achievedR: number | null;
  entryFilledPrice?: number | null;
  exitPrice?: number | null;
  riskReward?: SignalRiskRewardSummary | null;
  reviewReason?: string | null;
  multiTimeframeAlignment?: MultiTimeframeAlignment;
  telegramDelivery?: ChannelDeliveryState;
  auditLog?: SignalAuditEntry[];
}

export interface CentralNotificationRecord {
  id: string;
  type: CentralNotificationType;
  signalId: string | null;
  instrument: string;
  title: string;
  message: string;
  timestamp: string;
  lusakaTime: string;
  severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';
}

export interface CentralPerformanceBucket {
  key: string;
  total: number;
  wins: number;
  losses: number;
  expired: number;
  cancelled: number;
  active: number;
  winRatePct: number;
  avgRr: number;
}

export interface CentralPerformanceStats {
  totalPublishedSignals: number;
  actionableSignals: number;
  completedSignals?: number;
  winningSignals: number;
  losingSignals: number;
  breakevenSignals?: number;
  expiredSignals: number;
  cancelledSignals: number;
  activeOrPendingSignals: number;
  tp1Hits: number;
  tp2Hits: number;
  tp3Hits: number;
  slHits: number;
  tp1HitPct?: number;
  tp2HitPct?: number;
  tp3HitPct?: number;
  highestTp1OnlyWins: number;
  highestTp2OnlyWins: number;
  highestTp3Wins: number;
  winRatePct: number;
  decisiveWinRatePct?: number;
  averageRr: number;
  averagePlannedRr?: number;
  averageAchievedRr?: number;
  averageRealizedRr?: number;
  byInstrument: CentralPerformanceBucket[];
  byTimeframe: CentralPerformanceBucket[];
  byMode?: Record<StrategyMode, ModePerformanceSummary>;
  methodologyNote: string;
}

export interface CentralSignalConfig {
  enabled: boolean;
  autoPublish: boolean;
  activeMode?: StrategyMode;
  minRrConfig?: MinimumRrSettings;
  instruments: string[];
  defaultTimeframe: string;
  signalExpiryMinutes: number;
  strategySettings: StrategySettings;
  updatedAt: string;
  updatedBy: string;
}

export interface CentralMonitoringState {
  feedConnected: boolean;
  monitoringAvailable: boolean;
  lastTickPrice: number | null;
  lastTickAt: string | null;
  sourceLabel: string;
  statusMessage: string;
  feedState?: 'LIVE' | 'CACHED' | 'STALE' | 'OFFLINE' | 'MARKET_CLOSED';
  wsConnected?: boolean;
  lastCandleAt?: string | null;
  lastCheckedAt?: string | null;
  lastError?: string | null;
  reconnectAttempts?: number;
  symbol?: string;
}

export interface CentralSignalsPayload {
  ok: boolean;
  signalsOnlyMode: true;
  monitoring: CentralMonitoringState;
  configSummary: {
    enabled: boolean;
    autoPublish: boolean;
    activeMode: StrategyMode;
    minRrConfig?: MinimumRrSettings;
    instruments: string[];
    defaultTimeframe: string;
    signalExpiryMinutes: number;
    updatedAt: string;
  };
  latestActiveSignal: CentralSignalRecord | null;
  activeSignals: CentralSignalRecord[];
  analysis: CentralMarketAnalysisSnapshot | null;
  unreadNotificationsCount: number;
}





