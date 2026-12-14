import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Calculator,
  Calendar,
  Languages,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  Settings,
  ShoppingBasket,
  Sun,
  UtensilsCrossed,
} from 'lucide-react';
import { auth, db, googleProvider } from './firebase';
import {
  AppLanguage,
  BazaarEntry,
  BazaarSchedulePlan,
  DailyMenu,
  DepositEntry,
  FixedBill,
  MealLog,
  MessConfig,
  MessMember,
  MonthCycle,
  SharedMessItem,
  UserMembership,
} from './types';
import { calculateMonthSettlement } from './lib/calculations';
import { COPY, formatMonthLabel, getCurrentMonthStr } from './lib/i18n';
import { handleFirestoreError, OperationType } from './lib/firestoreError';
import {
  ensureMonthExists,
  fetchUserMemberships,
  syncUserProfile,
} from './lib/messService';
import { AuthOnboarding } from './components/AuthOnboarding';
import { BazaarModal } from './components/BazaarModal';
import { BazaarTab } from './components/BazaarTab';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MealsTab } from './components/MealsTab';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewTab } from './components/OverviewTab';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettlementTab } from './components/SettlementTab';
import { SettingsTab } from './components/SettingsTab';

type TabKey = 'overview' | 'meals' | 'bazaar' | 'settlement' | 'settings';
type LanguagePreference = 'mess' | AppLanguage;

const DARK_MODE_STORAGE_KEY = 'bazaarkhata_dark_mode';
const LANGUAGE_STORAGE_KEY = 'bazaarkhata_language';

function MessWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [loadingMemberships, setLoadingMemberships] = useState(false);

  const [activeMessId, setActiveMessId] = useState<string>('');
  const [selectedMonthId, setSelectedMonthId] = useState<string>(getCurrentMonthStr());
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [bazaarSubTab, setBazaarSubTab] = useState<'bazaar' | 'shared' | 'schedule' | 'bills' | 'audit'>('bazaar');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(DARK_MODE_STORAGE_KEY);
      if (saved !== null) return saved === 'true';
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });
  const [languageOverride, setLanguageOverride] = useState<LanguagePreference>(() => {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === 'mess' || saved === 'bilingual' || saved === 'en' || saved === 'bn') {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'mess';
  });

  // Live Firestore workspace state
  const [mess, setMess] = useState<MessConfig | null>(null);
  const [month, setMonth] = useState<MonthCycle | null>(null);
  const [members, setMembers] = useState<MessMember[]>([]);
  const [bazaarEntries, setBazaarEntries] = useState<BazaarEntry[]>([]);
  const [bazaarSchedule, setBazaarSchedule] = useState<BazaarSchedulePlan | null>(null);
  const [mealLogs, setMealLogs] = useState<MealLog[]>([]);
  const [dailyMenus, setDailyMenus] = useState<DailyMenu[]>([]);
  const [fixedBills, setFixedBills] = useState<FixedBill[]>([]);
  const [sharedItems, setSharedItems] = useState<SharedMessItem[]>([]);
  const [deposits, setDeposits] = useState<DepositEntry[]>([]);

  // Modal state
  const [bazaarModalOpen, setBazaarModalOpen] = useState(false);
  const [editingBazaar, setEditingBazaar] = useState<BazaarEntry | null>(null);

  const initialInviteCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').toUpperCase();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(DARK_MODE_STORAGE_KEY, String(darkMode));
    } catch {
      // Ignore storage access errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, languageOverride);
    } catch {
      // Ignore storage access errors
    }
  }, [languageOverride]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setMemberships([]);
        setActiveMessId('');
        setMess(null);
        return;
      }
      setLoadingMemberships(true);
      try {
        await syncUserProfile(nextUser);
        const list = await fetchUserMemberships(nextUser.uid);
        setMemberships(list);
        if (list.length > 0 && !activeMessId) {
          setActiveMessId(list[0].messId);
        }
      } finally {
        setLoadingMemberships(false);
      }
    });
    return unsubscribe;
  }, []);

  const handleMessReady = async (messId: string) => {
    if (user) {
      const list = await fetchUserMemberships(user.uid);
      setMemberships(list);
    }
    setActiveMessId(messId);
    if (window.location.search.includes('invite=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleMessLeft = async () => {
    if (!user) return;
    const list = await fetchUserMemberships(user.uid);
    setMemberships(list);
    setActiveMessId(list.length > 0 ? list[0].messId : '');
    setMess(null);
    setActiveTab('overview');
  };

  useEffect(() => {
    if (!authReady || !user || !activeMessId || !selectedMonthId) return;
    void ensureMonthExists(activeMessId, selectedMonthId, user);
  }, [authReady, user, activeMessId, selectedMonthId]);

  useEffect(() => {
    if (!authReady || !user || !activeMessId) return;

    const messPath = `messes/${activeMessId}`;
    const unsubMess = onSnapshot(
      doc(db, 'messes', activeMessId),
      (snap) => {
        if (snap.exists()) {
          setMess({ id: snap.id, ...(snap.data() as Omit<MessConfig, 'id'>) });
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, messPath),
    );

    const membersPath = `messes/${activeMessId}/members`;
    const unsubMembers = onSnapshot(
      query(collection(db, 'messes', activeMessId, 'members'), limit(30)),
      (snap) => {
        setMembers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MessMember, 'id'>) })));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, membersPath),
    );

    return () => {
      unsubMess();
      unsubMembers();
    };
  }, [authReady, user, activeMessId]);

  useEffect(() => {
    if (!authReady || !user || !activeMessId || !selectedMonthId) return;

    const base = `messes/${activeMessId}/months/${selectedMonthId}`;

    const unsubMonth = onSnapshot(
      doc(db, 'messes', activeMessId, 'months', selectedMonthId),
      (snap) => {
        if (snap.exists()) {
          setMonth({ id: snap.id, ...(snap.data() as Omit<MonthCycle, 'id'>) });
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, base),
    );

    const unsubBazaar = onSnapshot(
      query(
        collection(db, 'messes', activeMessId, 'months', selectedMonthId, 'bazaar'),
        orderBy('date', 'desc'),
        limit(250),
      ),
      (snap) => {
        setBazaarEntries(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BazaarEntry, 'id'>) })),
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `${base}/bazaar`),
    );

    const unsubSchedule = onSnapshot(
      doc(db, 'messes', activeMessId, 'months', selectedMonthId, 'bazaarSchedule', 'plan'),
      (snap) => {
        if (snap.exists()) {
          setBazaarSchedule({
            id: snap.id,
            ...(snap.data() as Omit<BazaarSchedulePlan, 'id'>),
          });
        } else {
          setBazaarSchedule(null);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, `${base}/bazaarSchedule/plan`),
    );

    const unsubMeals = onSnapshot(
      query(collection(db, 'messes', activeMessId, 'months', selectedMonthId, 'mealLogs'), limit(1000)),
      (snap) => {
        setMealLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MealLog, 'id'>) })));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `${base}/mealLogs`),
    );

    const unsubMenus = onSnapshot(
      query(collection(db, 'messes', activeMessId, 'months', selectedMonthId, 'dailyMenus'), limit(35)),
      (snap) => {
        setDailyMenus(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DailyMenu, 'id'>) })));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `${base}/dailyMenus`),
    );

    const unsubBills = onSnapshot(
      query(collection(db, 'messes', activeMessId, 'months', selectedMonthId, 'fixedBills'), limit(50)),
      (snap) => {
        setFixedBills(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FixedBill, 'id'>) })));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `${base}/fixedBills`),
    );

    const unsubSharedItems = onSnapshot(
      query(
        collection(db, 'messes', activeMessId, 'months', selectedMonthId, 'sharedItems'),
        orderBy('date', 'desc'),
        limit(150),
      ),
      (snap) => {
        setSharedItems(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SharedMessItem, 'id'>) })),
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `${base}/sharedItems`),
    );

    const unsubDeposits = onSnapshot(
      query(collection(db, 'messes', activeMessId, 'months', selectedMonthId, 'deposits'), limit(100)),
      (snap) => {
        setDeposits(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DepositEntry, 'id'>) })));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `${base}/deposits`),
    );

    return () => {
      unsubMonth();
      unsubBazaar();
      unsubSchedule();
      unsubMeals();
      unsubMenus();
      unsubBills();
      unsubSharedItems();
      unsubDeposits();
    };
  }, [authReady, user, activeMessId, selectedMonthId]);

  const calc = useMemo(() => {
    return calculateMonthSettlement({
      members,
      mealTypes: mess?.mealTypes || [],
      bazaarEntries,
      mealLogs,
      fixedBills,
      sharedItems,
      deposits,
      monthId: selectedMonthId,
    });
  }, [members, mess?.mealTypes, bazaarEntries, mealLogs, fixedBills, sharedItems, deposits, selectedMonthId]);

  const handleGoogleSignIn = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  if (!authReady || loadingMemberships) {
    return (
      <AuthOnboarding
        user={user}
        authLoading={true}
        onGoogleSignIn={handleGoogleSignIn}
        onMessReady={(id) => void handleMessReady(id)}
        initialInviteCode={initialInviteCode}
      />
    );
  }

  if (!user || !activeMessId) {
    return (
      <AuthOnboarding
        user={user}
        authLoading={false}
        onGoogleSignIn={handleGoogleSignIn}
        onMessReady={(id) => void handleMessReady(id)}
        initialInviteCode={initialInviteCode}
      />
    );
  }

  if (!mess) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <div className="h-5 w-44 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/70 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  const currentMember = members.find((m) => m.uid === user.uid || m.id === user.uid);
  const isManager = mess.managerUid === user.uid;
  const isLocked = month?.status === 'locked';
  const effectiveLanguage: AppLanguage =
    languageOverride === 'mess' ? mess.language : languageOverride;
  const displayMess: MessConfig =
    effectiveLanguage === mess.language ? mess : { ...mess, language: effectiveLanguage };
  const t = COPY[effectiveLanguage];
  const managerName =
    members.find((m) => m.uid === mess.managerUid || m.role === 'manager')?.displayName ||
    'Manager';

  if (members.length > 0 && !currentMember && !isManager) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Access Removed or Left Mess
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            You are no longer listed as a member of <strong>{mess.name}</strong>.
          </p>
          <button
            type="button"
            onClick={() => void handleMessLeft()}
            className="min-h-[44px] w-full px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 cursor-pointer"
          >
            Continue to Available Messes
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
    { key: 'overview', label: t.overview, shortLabel: 'Overview', icon: LayoutDashboard },
    { key: 'meals', label: t.meals, shortLabel: 'Meals', icon: UtensilsCrossed },
    { key: 'bazaar', label: t.bazaar, shortLabel: 'Bazaar', icon: ShoppingBasket },
    { key: 'settlement', label: t.settlement, shortLabel: 'Settle', icon: Calculator },
    { key: 'settings', label: t.settings, shortLabel: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-10 print:bg-white print:text-black print:pb-0">
      {/* Desktop 3-Zone Header + Compact Mobile Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            BazaarKhata
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-teal-700 text-teal-700 dark:border-teal-400 dark:text-teal-400'
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isLocked}
              onClick={() => {
                setEditingBazaar(null);
                setBazaarModalOpen(true);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs sm:text-sm font-semibold hover:bg-teal-800 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addBazaar.replace(/^\+\s*/, '')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Toolbar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
            {memberships.length > 1 ? (
              <select
                value={activeMessId}
                onChange={(e) => setActiveMessId(e.target.value)}
                className="font-semibold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer"
              >
                {memberships.map((m) => (
                  <option key={m.messId} value={m.messId} className="dark:bg-slate-900">
                    {m.messName}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-semibold text-slate-900 dark:text-slate-100">{mess.name}</span>
            )}

            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>

            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="month"
                value={selectedMonthId}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonthId(e.target.value);
                }}
                aria-label="Select month"
                className="bg-transparent font-medium text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
              />
            </label>

            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>

            <span
              className={`text-xs font-medium ${
                isLocked ? 'text-amber-600 dark:text-amber-400' : 'text-teal-700 dark:text-teal-400'
              }`}
            >
              {formatMonthLabel(selectedMonthId)} · {isLocked ? 'Locked' : 'Open Cycle'}
            </span>

            <span aria-hidden="true" className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
              Manager:{' '}
              <strong className="font-medium text-slate-800 dark:text-slate-200">
                {isManager ? 'You' : managerName}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label
              className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/60"
              title="Personal display language (saved on this device)"
            >
              <Languages className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={languageOverride}
                onChange={(e) => setLanguageOverride(e.target.value as LanguagePreference)}
                aria-label="Personal display language"
                className="bg-transparent text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="mess" className="dark:bg-slate-900">
                  Mess Default
                </option>
                <option value="bilingual" className="dark:bg-slate-900">
                  বাংলা + EN
                </option>
                <option value="en" className="dark:bg-slate-900">
                  English
                </option>
                <option value="bn" className="dark:bg-slate-900">
                  বাংলা
                </option>
              </select>
            </label>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle dark mode"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              aria-label="Sign out"
              title={`Sign out (${user.displayName || 'User'})`}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 print:max-w-none print:px-0 print:py-0">
        {activeTab === 'overview' && (
          <OverviewTab
            mess={displayMess}
            month={month}
            currentMember={currentMember}
            actorUid={user.uid}
            calc={calc}
            bazaarSchedule={bazaarSchedule}
            onOpenAddBazaar={() => {
              setEditingBazaar(null);
              setBazaarModalOpen(true);
            }}
            onOpenFixedBills={() => {
              setBazaarSubTab('bills');
              setActiveTab('bazaar');
            }}
            onNavigate={(tab) => {
              if (tab === 'bazaar') setBazaarSubTab('bazaar');
              setActiveTab(tab);
            }}
          />
        )}

        {activeTab === 'meals' && (
          <MealsTab
            mess={displayMess}
            month={month}
            members={members}
            currentMember={currentMember}
            isManager={isManager}
            mealLogs={mealLogs}
            dailyMenus={dailyMenus}
            calc={calc}
            actor={user}
          />
        )}

        {activeTab === 'bazaar' && (
          <BazaarTab
            mess={displayMess}
            month={month}
            members={members}
            currentMember={currentMember}
            isManager={isManager}
            bazaarEntries={bazaarEntries}
            sharedItems={sharedItems}
            fixedBills={fixedBills}
            deposits={deposits}
            bazaarSchedule={bazaarSchedule}
            subTab={bazaarSubTab}
            onSubTabChange={setBazaarSubTab}
            actor={user}
            onOpenAddBazaar={() => {
              setEditingBazaar(null);
              setBazaarModalOpen(true);
            }}
            onEditBazaar={(entry) => {
              setEditingBazaar(entry);
              setBazaarModalOpen(true);
            }}
          />
        )}

        {activeTab === 'settlement' && (
          <SettlementTab
            mess={displayMess}
            month={month}
            currentMember={currentMember}
            isManager={isManager}
            calc={calc}
            actor={user}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            mess={mess}
            monthId={selectedMonthId}
            isMonthLocked={isLocked}
            members={members}
            currentMember={currentMember}
            isManager={isManager}
            mealLogs={mealLogs}
            fixedBills={fixedBills}
            bazaarSchedule={bazaarSchedule}
            actor={user}
            onOpenAuditLog={() => {
              setBazaarSubTab('audit');
              setActiveTab('bazaar');
            }}
            onMessLeft={() => void handleMessLeft()}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 print:hidden">
        <div className="grid grid-cols-5 h-14">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Strictly Self-Only Bazaar Entry Modal */}
      {bazaarModalOpen && (
        <BazaarModal
          open={bazaarModalOpen}
          onClose={() => {
            setBazaarModalOpen(false);
            setEditingBazaar(null);
          }}
          mess={displayMess}
          monthId={selectedMonthId}
          currentMember={currentMember}
          actor={user}
          editingEntry={editingBazaar}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MessWorkspace />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
