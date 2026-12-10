import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowRight, Check, KeyRound, LogIn, Plus, Users } from 'lucide-react';
import { AppLanguage, DEFAULT_MEAL_TYPES } from '../types';
import { createMess, joinMessByInvite } from '../lib/messService';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthOnboardingProps {
  user: User | null;
  authLoading: boolean;
  onGoogleSignIn: () => Promise<void>;
  onMessReady: (messId: string) => void;
  initialInviteCode?: string;
}

export const AuthOnboarding: React.FC<AuthOnboardingProps> = ({
  user,
  authLoading,
  onGoogleSignIn,
  onMessReady,
  initialInviteCode = '',
}) => {
  const [mode, setMode] = useState<'create' | 'join'>(initialInviteCode ? 'join' : 'create');
  const [messName, setMessName] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState(user?.displayName || '');
  const [hasEditedName, setHasEditedName] = useState(false);
  const [currency, setCurrency] = useState('৳');
  const [language, setLanguage] = useState<AppLanguage>('bilingual');
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) {
      setDisplayNameInput('');
      setHasEditedName(false);
      return;
    }
    if (!hasEditedName) {
      setDisplayNameInput(user.displayName || '');
    }
  }, [user, hasEditedName]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messName.trim()) return;
    setError('');
    setSubmitting(true);
    try {
      const messId = await createMess({
        user,
        messName: messName.trim(),
        currency: currency.trim() || '৳',
        language,
        displayName: displayNameInput.trim() || undefined,
      });
      onMessReady(messId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create mess.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !inviteCode.trim()) return;
    setError('');
    setSubmitting(true);
    try {
      const messId = await joinMessByInvite(
        user,
        inviteCode.trim(),
        displayNameInput.trim() || undefined,
      );
      onMessReady(messId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join mess.');
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 space-y-4">
          <div className="h-6 w-40 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/70 rounded animate-pulse" />
          <div className="h-11 w-full bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            BazaarKhata
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            Self-Service Mess Ledger · Weighted Meals · Automated Settlement
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            {!user ? (
              <button
                type="button"
                onClick={() => void onGoogleSignIn()}
                className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in with Google
              </button>
            ) : (
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate max-w-[180px]">
                {user.displayName}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 flex flex-col justify-between space-y-8">
            <div className="space-y-4">
              <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                Shared Flat & Hostel Mess Manager
              </p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                Replace your shared mess spreadsheet with real-time accounts
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Every roommate logs their own bazaar from their phone, picks daily weighted meals, and gets an exact month-end settlement plan with zero manual formulas.
              </p>
            </div>

            <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-6">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Preconfigured Weighted Meal Rates</span>
                <span>Unit Multiplier</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {DEFAULT_MEAL_TYPES.map((mt) => (
                  <div
                    key={mt.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70"
                  >
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {mt.labelBn}
                    </span>
                    <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                      {mt.weight}×
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 flex flex-col justify-center">
            {!user ? (
              <div className="space-y-6">
                <div className="space-y-2">
                  <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                    Sign in to get started
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Use your Google account to create a new mess workspace or join an existing mess using an invite code.
                  </p>
                </div>

                <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                    <span>Self-service bazaar entries from every member&apos;s device</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                    <span>Automatic weighted meal rate (সবজি/ডিম 1, মাছ/মুরগি 1.25, পোলাও/স্পেশাল 1.5)</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                    <span>Fixed bills, audit trail, and clear month-end settlement</span>
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={() => void onGoogleSignIn()}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Continue with Google
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('create');
                      setError('');
                    }}
                    className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'create'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    Create New Mess
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('join');
                      setError('');
                    }}
                    className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'join'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <KeyRound className="w-4 h-4" />
                    Join with Code
                  </button>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}

                {mode === 'create' ? (
                  <form onSubmit={handleCreate} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Mess / Flat Name
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={messName}
                        onChange={(e) => setMessName(e.target.value)}
                        placeholder="e.g., Road 4 Flat 3B Mess"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Your Mess Nickname
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={displayNameInput}
                        onChange={(e) => {
                          setHasEditedName(true);
                          setDisplayNameInput(e.target.value);
                        }}
                        placeholder="e.g., Rafi (shown on meal sheets & bills)"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                          Currency Symbol
                        </label>
                        <select
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        >
                          <option value="৳">৳ (BDT)</option>
                          <option value="₹">₹ (INR)</option>
                          <option value="$">$ (USD)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                          Display Labels
                        </label>
                        <select
                          value={language}
                          onChange={(e) => setLanguage(e.target.value as AppLanguage)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                        >
                          <option value="bilingual">বাংলা + English</option>
                          <option value="bn">বাংলা Only</option>
                          <option value="en">English Only</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !messName.trim()}
                      className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Users className="w-4 h-4" />
                      {submitting ? 'Creating Mess...' : 'Create Mess Workspace'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleJoin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Your Mess Nickname
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={displayNameInput}
                        onChange={(e) => {
                          setHasEditedName(true);
                          setDisplayNameInput(e.target.value);
                        }}
                        placeholder="e.g., Rafi (how roommates know you)"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        Shown on daily meal sheets, bazaar logs, and settlement.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Mess Invite Code
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={12}
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder="e.g., K7M9P2"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tracking-widest uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        Ask your mess manager for the 6-character code or invite link.
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !inviteCode.trim()}
                      className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                      {submitting ? 'Joining Mess...' : 'Join Mess'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
