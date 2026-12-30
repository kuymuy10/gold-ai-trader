import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Clock,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Radio,
  RefreshCw,
  UserCircle,
  WifiOff,
  X,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  CentralMarketAnalysisSnapshot,
  CentralNotificationRecord,
  CentralPerformanceStats,
  CentralSignalRecord,
  CentralSignalsPayload,
  ConnectionSnapshot,
  PublicBusinessConfig,
  ScheduledPerformanceReport,
  StrategyMode,
  UserPublicProfile,
  UserSyncBundle,
} from './types/connectivity';
import {
  auth,
  fetchPublicConfigFromFirestore,
  saveUserBundleToFirestore,
  signInWithGooglePopup,
  subscribeFirebaseAuth,
} from './lib/firebase';
import { AuthGateScreen } from './components/AuthGateScreen';
import { AdminDashboard } from './components/AdminDashboard';
import type { TopNavSection } from './components/TopNavBar';
import { SignalsDashboardView } from './components/SignalsDashboardView';
import { SmcAnalysisView } from './components/SmcAnalysisView';
import { MarketOverviewView } from './components/MarketOverviewView';
import { CentralSignalHistoryView } from './components/CentralSignalHistoryView';
import { CentralPerformanceView } from './components/CentralPerformanceView';
import { NotificationsView } from './components/NotificationsView';
import { AccountSubscriptionView } from './components/AccountSubscriptionView';
import { saveM15Candles, loadSavedM15Candles } from './utils/strategyStorage';
import { useOnlineStatus } from './hooks/useOnlineStatus';

type NavTab =
  | 'dashboard'
  | 'signals'
  | 'smc'
  | 'market'
  | 'history'
  | 'performance'
  | 'notifications'
  | 'account';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'signals', label: 'Live Signals', shortLabel: 'Signals', icon: Activity },
  { id: 'smc', label: 'SMC Analysis', shortLabel: 'SMC', icon: Layers },
  { id: 'market', label: 'Market Overview', shortLabel: 'Market', icon: Globe },
  { id: 'history', label: 'Signal History', shortLabel: 'History', icon: Clock },
  { id: 'performance', label: 'Performance', shortLabel: 'Stats', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', shortLabel: 'Alerts', icon: Bell },
  { id: 'account', label: 'Account & Subscription', shortLabel: 'Account', icon: UserCircle },
];

const MOBILE_BOTTOM_TABS: NavTab[] = ['dashboard', 'signals', 'smc', 'history', 'account'];

export default function App() {
  const isOnline = useOnlineStatus();
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin')
  );
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    const validTabs: NavTab[] = [
      'dashboard',
      'signals',
      'smc',
      'market',
      'history',
      'performance',
      'notifications',
      'account',
    ];
    return tabParam && validTabs.includes(tabParam as NavTab)
      ? (tabParam as NavTab)
      : 'dashboard';
  });
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(() => {
    const id = new URLSearchParams(window.location.search).get('signalId');
    return id ? id.trim() : null;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authChecked, setAuthChecked] = useState(false);
  const [authUser, setAuthUser] = useState<UserPublicProfile | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicBusinessConfig | null>(null);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [impersonatingUser, setImpersonatingUser] = useState(false);
  const [adminNavTarget, setAdminNavTarget] = useState<{
    section: TopNavSection;
    trigger: number;
  } | null>(null);

  const [snapshot, setSnapshot] = useState<ConnectionSnapshot | null>(null);
  const [centralPayload, setCentralPayload] = useState<CentralSignalsPayload | null>(null);
  const [centralHistory, setCentralHistory] = useState<CentralSignalRecord[]>([]);
  const [centralPerformance, setCentralPerformance] = useState<CentralPerformanceStats | null>(null);
  const [centralDailyReport, setCentralDailyReport] = useState<ScheduledPerformanceReport | null>(null);
  const [centralWeeklyReport, setCentralWeeklyReport] = useState<ScheduledPerformanceReport | null>(null);
  const [centralMonthlyReport, setCentralMonthlyReport] = useState<ScheduledPerformanceReport | null>(null);
  const [centralReports, setCentralReports] = useState<ScheduledPerformanceReport[]>([]);
  const [centralNotifications, setCentralNotifications] = useState<CentralNotificationRecord[]>([]);
  const [centralAnalysis, setCentralAnalysis] = useState<CentralMarketAnalysisSnapshot | null>(null);
  const [centralLoading, setCentralLoading] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const pollInFlightRef = useRef<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const autoRestoreAttemptedRef = useRef<string | null>(null);

  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [changePinBusy, setChangePinBusy] = useState(false);
  const [changePinError, setChangePinError] = useState<string | null>(null);
  const [changePinSuccess, setChangePinSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' }).catch(() => undefined);
    }
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.startsWith('/admin'));
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (
        tabParam &&
        ['dashboard', 'signals', 'smc', 'market', 'history', 'performance', 'notifications', 'account'].includes(tabParam)
      ) {
        setActiveTab(tabParam as NavTab);
      }
      setSelectedSignalId(params.get('signalId')?.trim() || null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateAdmin = useCallback((toAdmin: boolean) => {
    const nextPath = toAdmin ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setIsAdminRoute(toAdmin);
  }, []);

  const openAdminSection = useCallback(
    (section: TopNavSection) => {
      setAdminNavTarget((prev) => ({ section, trigger: (prev?.trigger ?? 0) + 1 }));
      navigateAdmin(true);
    },
    [navigateAdmin]
  );

  const fetchAuthStatus = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!res.ok) throw new Error('Unable to reach Gold AI Trader auth service');
      const json = (await res.json()) as {
        authenticated: boolean;
        adminAuthenticated?: boolean;
        impersonatingUser?: boolean;
        user?: UserPublicProfile;
        config?: PublicBusinessConfig;
      };
      if (json.config) {
        setPublicConfig(json.config);
      } else {
        const fsCfg = await fetchPublicConfigFromFirestore();
        if (fsCfg?.momo && fsCfg?.plans) {
          setPublicConfig({ momo: fsCfg.momo, plans: fsCfg.plans });
        }
      }
      setAdminAuthenticated(Boolean(json.adminAuthenticated));
      setImpersonatingUser(Boolean(json.impersonatingUser));
      setAuthUser(json.authenticated && json.user ? json.user : null);
      if (!json.authenticated) {
        setSnapshot(null);
        setCentralPayload(null);
      }
    } catch (err) {
      const fsCfg = await fetchPublicConfigFromFirestore();
      if (fsCfg?.momo && fsCfg?.plans) {
        setPublicConfig({ momo: fsCfg.momo, plans: fsCfg.plans });
      }
      setLoadError(err instanceof Error ? err.message : 'Service temporarily unavailable');
    } finally {
      setAuthChecked(true);
    }
  }, []);

  const fetchCentralData = useCallback(async (opts?: { includeDetails?: boolean; silent?: boolean }) => {
    if (!opts?.silent) setCentralLoading(true);
    try {
      const includeDetails = Boolean(opts?.includeDetails);
      const reqs: Promise<Response>[] = [
        fetch('/api/signals/central', { cache: 'no-store' }),
        fetch('/api/signals/central/performance', { cache: 'no-store' }),
      ];
      if (includeDetails) {
        reqs.push(fetch('/api/signals/central/history', { cache: 'no-store' }));
        reqs.push(fetch('/api/signals/central/notifications', { cache: 'no-store' }));
        reqs.push(fetch('/api/signals/central/analysis', { cache: 'no-store' }));
      }
      const responses = await Promise.all(reqs);

      if (responses[0]?.ok) {
        const payload = (await responses[0].json()) as CentralSignalsPayload;
        if (payload.ok) {
          setCentralPayload(payload);
          if (payload.analysis) setCentralAnalysis(payload.analysis);
        }
      }
      if (responses[1]?.ok) {
        const perfJson = (await responses[1].json()) as {
          ok?: boolean;
          performance?: CentralPerformanceStats;
          daily?: ScheduledPerformanceReport | null;
          weekly?: ScheduledPerformanceReport | null;
          monthly?: ScheduledPerformanceReport | null;
          reports?: ScheduledPerformanceReport[];
        };
        if (perfJson.ok) {
          if (perfJson.performance) setCentralPerformance(perfJson.performance);
          if (perfJson.daily !== undefined) setCentralDailyReport(perfJson.daily);
          if (perfJson.weekly !== undefined) setCentralWeeklyReport(perfJson.weekly);
          if (perfJson.monthly !== undefined) setCentralMonthlyReport(perfJson.monthly);
          if (Array.isArray(perfJson.reports)) setCentralReports(perfJson.reports);
        }
      }
      if (includeDetails) {
        if (responses[2]?.ok) {
          const histJson = (await responses[2].json()) as { ok?: boolean; signals?: CentralSignalRecord[] };
          if (histJson.ok && Array.isArray(histJson.signals)) setCentralHistory(histJson.signals);
        }
        if (responses[3]?.ok) {
          const notifJson = (await responses[3].json()) as { ok?: boolean; notifications?: CentralNotificationRecord[] };
          if (notifJson.ok && Array.isArray(notifJson.notifications)) setCentralNotifications(notifJson.notifications);
        }
        if (responses[4]?.ok) {
          const anaJson = (await responses[4].json()) as { ok?: boolean; analysis?: CentralMarketAnalysisSnapshot };
          if (anaJson.ok && anaJson.analysis) setCentralAnalysis(anaJson.analysis);
        }
      }
    } catch {
      // Non-fatal: keep last rendered state
    } finally {
      if (!opts?.silent) setCentralLoading(false);
    }
  }, []);

  const fetchUserSnapshot = useCallback(
    async (opts?: { silent?: boolean }) => {
      const silent = Boolean(opts?.silent);
      if (silent && pollInFlightRef.current) return;
      if (silent) {
        pollInFlightRef.current = true;
      } else {
        setIsRefreshing(true);
      }

      try {
        const res = await fetch('/api/connections/state', {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        });
        if (res.status === 401) {
          setAuthUser(null);
          setSnapshot(null);
          setLoadError(null);
          return;
        }
        if (!res.ok) throw new Error('Failed to load market feed state');
        const next = (await res.json()) as ConnectionSnapshot;
        setSnapshot(next);
        setLoadError(null);
        if (next.userProfile) setAuthUser(next.userProfile);
      } catch (err) {
        if (!silent) {
          setLoadError(err instanceof Error ? err.message : 'Connectivity service unavailable');
        }
      } finally {
        if (silent) {
          pollInFlightRef.current = false;
        } else {
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  const refreshAll = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        fetchUserSnapshot({ silent: true }),
        fetchCentralData({ includeDetails: true, silent: true }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchUserSnapshot, fetchCentralData]);

  useEffect(() => {
    if (!isAdminRoute) void fetchAuthStatus();
  }, [isAdminRoute, fetchAuthStatus]);

  useEffect(() => {
    return subscribeFirebaseAuth((fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) autoRestoreAttemptedRef.current = null;
    });
  }, []);

  useEffect(() => {
    if (isAdminRoute || !authChecked || authUser || !firebaseUser) return;
    if (autoRestoreAttemptedRef.current === firebaseUser.uid) return;
    autoRestoreAttemptedRef.current = firebaseUser.uid;
    let cancelled = false;
    (async () => {
      try {
        const idToken = await firebaseUser.getIdToken();
        const res = await fetch('/api/auth/firebase-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { ok?: boolean; user?: UserPublicProfile };
        if (json.ok && json.user && !cancelled) setAuthUser(json.user);
      } catch {
        // Ignore silent restore errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdminRoute, authChecked, authUser, firebaseUser]);

  // Live SSE + periodic polling for active subscribers
  useEffect(() => {
    if (isAdminRoute || !authUser || authUser.status !== 'ACTIVE') return;

    void fetchUserSnapshot({ silent: false });
    void fetchCentralData({ includeDetails: true, silent: false });

    const pollTimer = window.setInterval(() => {
      void fetchUserSnapshot({ silent: true });
      void fetchCentralData({ includeDetails: true, silent: true });
    }, 6000);

    const source = new EventSource('/api/feed/stream');
    source.addEventListener('status', (evt) => {
      try {
        const next = JSON.parse((evt as MessageEvent).data) as ConnectionSnapshot;
        setSnapshot(next);
        if (next.userProfile) setAuthUser(next.userProfile);
      } catch {
        // Ignore malformed SSE chunk
      }
    });
    source.addEventListener('tick', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { snapshot: ConnectionSnapshot };
        if (payload.snapshot) {
          setSnapshot(payload.snapshot);
          if (payload.snapshot.userProfile) setAuthUser(payload.snapshot.userProfile);
        }
      } catch {
        // Ignore malformed SSE chunk
      }
    });

    return () => {
      window.clearInterval(pollTimer);
      source.close();
    };
  }, [isAdminRoute, authUser?.id, authUser?.status, fetchUserSnapshot, fetchCentralData]);

  // Cache closed real TickerAll M15 candles locally
  useEffect(() => {
    if (snapshot?.bot?.closedCandles && snapshot.bot.closedCandles.length > 0) {
      const existing = loadSavedM15Candles().filter(
        (c) => c.closed && (c.source === 'tickerall' || c.source === 'history')
      );
      const map = new Map(existing.map((c) => [c.openTimeMs, c]));
      for (const c of snapshot.bot.closedCandles) {
        if (c.closed && (c.source === 'tickerall' || c.source === 'history')) {
          map.set(c.openTimeMs, c);
        }
      }
      const merged = Array.from(map.values())
        .sort((a, b) => b.openTimeMs - a.openTimeMs)
        .slice(0, 500);
      saveM15Candles(merged);
    }
  }, [snapshot?.bot?.closedCandles]);

  const handleImpersonateUser = async (userId: string) => {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/impersonate`, {
      method: 'POST',
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      user?: UserPublicProfile;
    };
    if (!res.ok || !json.ok || !json.user) {
      throw new Error(json.error || 'Unable to login as selected subscriber');
    }
    setAuthUser(json.user);
    setAdminAuthenticated(true);
    setImpersonatingUser(true);
    setActiveTab('dashboard');
    setSnapshot(null);
    setAdminNavTarget(null);
    navigateAdmin(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToAdmin = async () => {
    try {
      if (impersonatingUser) {
        await fetch('/api/admin/exit-impersonate', { method: 'POST' });
        setImpersonatingUser(false);
        setAuthUser(null);
        setSnapshot(null);
      }
    } catch {
      // Navigate back regardless
    }
    navigateAdmin(true);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error during logout
    }
    setAuthUser(null);
    setSnapshot(null);
    setCentralPayload(null);
    setImpersonatingUser(false);
  };

  const handleLinkGoogle = async () => {
    try {
      const { idToken } = await signInWithGooglePopup();
      const res = await fetch('/api/auth/firebase-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        user?: UserPublicProfile;
        syncBundle?: UserSyncBundle;
      };
      if (json.ok && json.user) {
        setAuthUser(json.user);
        if (json.syncBundle) {
          await saveUserBundleToFirestore(json.syncBundle, {
            asAdmin: auth.currentUser?.email?.toLowerCase() === 'muyobakuyewana@gmail.com',
          });
        }
      }
    } catch {
      // Ignore popup cancellation
    }
  };

  const handleChangePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePinError(null);
    setChangePinSuccess(null);
    const trimmedNew = newPinInput.trim();
    if (trimmedNew.length < 4) {
      setChangePinError('New PIN / Password must be at least 4 characters.');
      return;
    }
    if (trimmedNew !== confirmPinInput.trim()) {
      setChangePinError('New PIN / Password and confirmation do not match.');
      return;
    }
    setChangePinBusy(true);
    try {
      const firebaseIdToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => undefined)
        : undefined;
      const res = await fetch('/api/auth/change-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPin: currentPinInput,
          newPin: trimmedNew,
          ...(firebaseIdToken ? { firebaseIdToken } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        syncBundle?: UserSyncBundle;
      };
      if (!res.ok || !json.ok) {
        setChangePinError(json.error || 'Unable to change PIN / Password.');
        return;
      }
      if (auth.currentUser && json.syncBundle) {
        try {
          await saveUserBundleToFirestore(json.syncBundle, {
            asAdmin: auth.currentUser.email?.toLowerCase() === 'muyobakuyewana@gmail.com',
          });
        } catch {
          // Non-blocking
        }
      }
      setCurrentPinInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setChangePinSuccess('Your App PIN / Password has been updated.');
    } catch {
      setChangePinError('Network error while updating PIN / Password.');
    } finally {
      setChangePinBusy(false);
    }
  };

  if (isAdminRoute) {
    return (
      <AdminDashboard
        onBackToUserApp={() => {
          setAdminNavTarget(null);
          navigateAdmin(false);
          void fetchAuthStatus();
        }}
        onImpersonateUser={handleImpersonateUser}
        onAdminAuthChange={setAdminAuthenticated}
        initialSection={adminNavTarget?.section ?? null}
        sectionTrigger={adminNavTarget?.trigger ?? 0}
      />
    );
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-300 flex items-center justify-center text-xs">
        Loading Gold AI Trader session...
      </div>
    );
  }

  if (!authUser || authUser.status !== 'ACTIVE') {
    return (
      <div className="min-h-screen bg-[#0B0F17] flex flex-col">
        <AuthGateScreen
          loggedInUser={authUser}
          publicConfig={publicConfig}
          onAuthenticated={async (user) => {
            setAuthUser(user);
            if (user.status === 'ACTIVE') {
              await refreshAll();
            }
          }}
          onRefreshSession={fetchAuthStatus}
          onLogout={handleLogout}
          onNavigateAdmin={() => openAdminSection('dashboard')}
          isImpersonating={impersonatingUser}
          onBackToAdmin={() => void handleBackToAdmin()}
        />
      </div>
    );
  }

  const livePrice =
    snapshot?.latestTick?.last ??
    centralPayload?.monitoring.lastTickPrice ??
    centralAnalysis?.marketOverview.currentPrice ??
    null;

  const feedConnected = Boolean(
    centralPayload?.monitoring.feedConnected || snapshot?.bot?.feedInfo?.isLive
  );

  const activeNavItem = NAV_ITEMS.find((i) => i.id === activeTab) ?? NAV_ITEMS[0];

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab !== 'signals' && tab !== 'dashboard') {
      setSelectedSignalId(null);
    }
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Desktop Fixed Sidebar / Mobile Drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[260px] bg-[#0E131D] border-r border-white/10 flex flex-col justify-between transition-transform duration-150 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="overflow-y-auto">
          <div className="h-14 px-5 border-b border-white/10 flex items-center justify-between">
            <button
              type="button"
              onClick={() => handleSelectTab('dashboard')}
              className="text-left leading-tight"
            >
              <span className="block font-display text-sm font-bold tracking-tight text-[#D4A853] whitespace-nowrap">
                Gold AI Trader
              </span>
              <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                Signals Only · XAUUSD
              </span>
            </button>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav aria-label="Main Navigation" className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#D4A853]/15 text-[#E5B85C]'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="inline-flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'notifications' && centralNotifications.length > 0 && (
                    <span className="font-mono tabular-nums text-[10px] text-[#D4A853]">
                      {centralNotifications.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Subscriber Summary */}
        <div className="p-4 border-t border-white/10 text-xs space-y-2">
          <div className="flex items-center justify-between text-slate-400 gap-2">
            <span>Subscriber</span>
            <span className="text-slate-100 font-medium truncate">{authUser.fullName}</span>
          </div>
          <div className="flex items-center justify-between text-slate-400 gap-2">
            <span>Plan</span>
            <span className="font-mono tabular-nums text-[#D4A853]">
              {authUser.planLabel} · {authUser.daysLeft}d
            </span>
          </div>
          <div className="pt-2 border-t border-white/8 flex items-center justify-between gap-2">
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                navigateAdmin(true);
              }}
              className="min-h-[36px] inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#D4A853]"
            >
              <Lock className="w-3 h-3" />
              Admin
            </a>
            <button
              type="button"
              onClick={() => {
                setShowChangePinModal(true);
                setChangePinError(null);
                setChangePinSuccess(null);
              }}
              className="min-h-[36px] inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-[#D4A853]"
            >
              <KeyRound className="w-3 h-3" />
              PIN
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[36px] inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-300"
            >
              <LogOut className="w-3 h-3" />
              Logout
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact single-row sticky header (56px, <=15% of Android screen) */}
        <header className="sticky top-0 z-30 h-14 px-3 sm:px-6 border-b border-white/10 bg-[#0B0F17]/95 backdrop-blur-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-1 inline-flex items-center justify-center rounded text-slate-200 hover:text-white"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-white truncate">
              {activeNavItem.label}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {impersonatingUser && (
              <button
                type="button"
                onClick={() => void handleBackToAdmin()}
                className="min-h-[36px] px-2.5 rounded bg-amber-400 text-[#0B0F17] text-[11px] font-bold whitespace-nowrap"
              >
                Admin
              </button>
            )}
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-300">
              <Radio
                className={`w-3.5 h-3.5 ${
                  feedConnected
                    ? 'text-emerald-400'
                    : centralPayload?.monitoring.feedState === 'MARKET_CLOSED' ||
                        centralPayload?.monitoring.feedState === 'CACHED'
                      ? 'text-sky-400'
                      : 'text-amber-400'
                }`}
              />
              <span>
                {typeof livePrice === 'number'
                  ? `XAU $${livePrice.toFixed(2)}${
                      feedConnected
                        ? ''
                        : centralPayload?.monitoring.feedState === 'MARKET_CLOSED'
                          ? ' (Closed)'
                          : centralPayload?.monitoring.feedState === 'CACHED'
                            ? ' (Cached)'
                            : ' (Stale)'
                    }`
                  : feedConnected
                    ? 'Feed Live'
                    : 'Feed Offline'}
              </span>
            </div>
            <button
              type="button"
              aria-label="Refresh signals"
              onClick={() => void refreshAll()}
              disabled={isRefreshing}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-slate-300 hover:text-white disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-3 sm:px-6 py-5 pb-24 lg:pb-8 overflow-x-hidden">
          {!isOnline && (
            <div className="mb-4 px-4 py-2.5 rounded-lg border border-amber-500/35 bg-amber-950/25 text-xs text-amber-200 flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>You are offline. Showing cached data until your internet connection returns.</span>
            </div>
          )}

          {loadError && (
            <div className="mb-4 px-4 py-3 rounded-lg border border-rose-500/35 bg-rose-950/25 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="min-h-[36px] px-3 rounded bg-rose-500/20 border border-rose-400/35 text-rose-100 font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {(activeTab === 'dashboard' || activeTab === 'signals') && (
            <SignalsDashboardView
              mode={activeTab}
              activeMode={
                (centralPayload?.configSummary?.activeMode ??
                  centralAnalysis?.activeMode ??
                  'BALANCED') as StrategyMode
              }
              monitoring={centralPayload?.monitoring ?? null}
              latestActiveSignal={centralPayload?.latestActiveSignal ?? null}
              activeSignals={centralPayload?.activeSignals ?? []}
              analysis={centralAnalysis ?? centralPayload?.analysis ?? null}
              performance={centralPerformance}
              livePrice={livePrice}
              selectedSignalId={selectedSignalId}
              onNavigate={handleSelectTab}
              onRefresh={() => void refreshAll()}
              isRefreshing={isRefreshing}
            />
          )}

          {activeTab === 'smc' && (
            <SmcAnalysisView
              analysis={centralAnalysis ?? centralPayload?.analysis ?? null}
              activeMode={
                (centralPayload?.configSummary?.activeMode ??
                  centralAnalysis?.activeMode ??
                  'BALANCED') as StrategyMode
              }
              symbol={snapshot?.config?.symbol || 'XAUUSD'}
              closedCandles={snapshot?.bot?.closedCandles ?? []}
              currentCandle={snapshot?.bot?.currentCandle ?? null}
              closedM5Candles={snapshot?.bot?.closedM5Candles ?? []}
              currentM5Candle={snapshot?.bot?.currentM5Candle ?? null}
              emaPro={snapshot?.bot?.emaPro ?? null}
              emaConfig={snapshot?.bot?.settings?.emaPro ?? null}
              activeSignal={snapshot?.bot?.activeSignal}
            />
          )}

          {activeTab === 'market' && (
            <MarketOverviewView
              symbol={snapshot?.config?.symbol || 'XAUUSD'}
              monitoring={centralPayload?.monitoring ?? null}
              analysis={centralAnalysis ?? centralPayload?.analysis ?? null}
              ticks={snapshot?.recentTicks ?? []}
              closedCandles={snapshot?.bot?.closedCandles ?? []}
              currentCandle={snapshot?.bot?.currentCandle ?? null}
              closedM5Candles={snapshot?.bot?.closedM5Candles ?? []}
              currentM5Candle={snapshot?.bot?.currentM5Candle ?? null}
              emaPro={snapshot?.bot?.emaPro ?? null}
              emaConfig={snapshot?.bot?.settings?.emaPro ?? null}
              activeSignal={snapshot?.bot?.activeSignal}
              newsEvents={snapshot?.bot?.settings?.newsEvents ?? []}
              lusakaDate={snapshot?.bot?.lusakaDate}
              lusakaTime={snapshot?.bot?.lusakaTime}
              onRefresh={() => void refreshAll()}
              isRefreshing={isRefreshing}
            />
          )}

          {activeTab === 'history' && (
            <CentralSignalHistoryView
              signals={centralHistory}
              isLoading={centralLoading && centralHistory.length === 0}
            />
          )}

          {activeTab === 'performance' && (
            <CentralPerformanceView
              performance={centralPerformance}
              daily={centralDailyReport}
              weekly={centralWeeklyReport}
              monthly={centralMonthlyReport}
              reports={centralReports}
              signals={centralHistory}
              activeMode={
                (centralPayload?.configSummary?.activeMode ??
                  centralAnalysis?.activeMode ??
                  'BALANCED') as StrategyMode
              }
              isLoading={centralLoading && !centralPerformance}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={centralNotifications}
              isLoading={centralLoading && centralNotifications.length === 0}
            />
          )}

          {activeTab === 'account' && (
            <AccountSubscriptionView
              user={authUser}
              publicConfig={publicConfig}
              firebaseEmail={firebaseUser?.email ?? authUser.firebaseEmail ?? null}
              onOpenChangePin={() => {
                setShowChangePinModal(true);
                setChangePinError(null);
                setChangePinSuccess(null);
              }}
              onLinkGoogle={() => void handleLinkGoogle()}
              onOpenNotifications={() => handleSelectTab('notifications')}
              onLogout={() => void handleLogout()}
            />
          )}
        </main>

        {/* Android-Optimized Mobile Bottom Quick Navigation */}
        <nav
          aria-label="Mobile Quick Navigation"
          className="fixed bottom-0 inset-x-0 z-30 lg:hidden border-t border-white/10 bg-[#0E131D]/95 backdrop-blur-sm grid grid-cols-5"
        >
          {MOBILE_BOTTOM_TABS.map((tabId) => {
            const item = NAV_ITEMS.find((i) => i.id === tabId)!;
            const Icon = item.icon;
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                onClick={() => handleSelectTab(tabId)}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active ? 'text-[#D4A853]' : 'text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Change PIN Modal */}
      {showChangePinModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setShowChangePinModal(false)}
        >
          <div
            className="max-w-md w-full bg-[#111722] border border-white/15 rounded-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/8 pb-3">
              <h3 className="text-sm font-semibold text-[#E5B85C] flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" />
                Change App PIN / Password
              </h3>
              <button
                type="button"
                onClick={() => setShowChangePinModal(false)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {changePinError && (
              <div className="p-2.5 rounded border border-red-500/35 bg-red-950/25 text-xs text-red-300">
                {changePinError}
              </div>
            )}
            {changePinSuccess && (
              <div className="p-2.5 rounded border border-emerald-500/35 bg-emerald-950/25 text-xs text-emerald-300">
                {changePinSuccess}
              </div>
            )}

            <form onSubmit={handleChangePinSubmit} className="space-y-3">
              <label className="block text-xs">
                <span className="text-slate-300">
                  Current PIN / Password
                  {authUser.firebaseLinked ? ' (optional if signed in with Google)' : ''}
                </span>
                <input
                  type="password"
                  required={!authUser.firebaseLinked}
                  value={currentPinInput}
                  onChange={(e) => setCurrentPinInput(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] px-3 rounded bg-[#0B0F17] border border-white/12 text-slate-100 text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">New PIN / Password (min 4 chars)</span>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] px-3 rounded bg-[#0B0F17] border border-white/12 text-slate-100 text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">Confirm New PIN / Password</span>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={confirmPinInput}
                  onChange={(e) => setConfirmPinInput(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] px-3 rounded bg-[#0B0F17] border border-white/12 text-slate-100 text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowChangePinModal(false)}
                  className="min-h-[44px] px-4 rounded border border-white/12 text-xs text-slate-300 hover:text-white"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={changePinBusy}
                  className="min-h-[44px] px-4 rounded bg-[#D4A853] text-[#0B0F17] text-xs font-bold hover:bg-[#E0B866] disabled:opacity-50"
                >
                  {changePinBusy ? 'Updating...' : 'Save New PIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
