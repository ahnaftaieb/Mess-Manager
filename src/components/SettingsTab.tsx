import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRightLeft,
  Check,
  Copy,
  History,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  AppLanguage,
  BazaarSchedulePlan,
  FixedBill,
  MealLog,
  MealType,
  MessConfig,
  MessMember,
} from '../types';
import { COPY } from '../lib/i18n';
import {
  addOfflineMember,
  leaveMessWorkspace,
  mergeOfflineMemberIntoAccount,
  removeMemberFromMess,
  removeOfflineMember,
  transferManagerRole,
  updateMemberProfile,
  updateMessSettings,
} from '../lib/messService';

interface SettingsTabProps {
  mess: MessConfig;
  monthId: string;
  members: MessMember[];
  currentMember: MessMember | undefined;
  isManager: boolean;
  mealLogs: MealLog[];
  fixedBills: FixedBill[];
  bazaarSchedule: BazaarSchedulePlan | null;
  actor: User;
  onOpenAuditLog: () => void;
  onMessLeft: () => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  mess,
  monthId,
  members,
  currentMember,
  isManager,
  mealLogs,
  fixedBills,
  bazaarSchedule,
  actor,
  onOpenAuditLog,
  onMessLeft,
}) => {
  const [messName, setMessName] = useState(mess.name);
  const [currency, setCurrency] = useState(mess.currency);
  const [language, setLanguage] = useState<AppLanguage>(mess.language);
  const [cutoffEnabled, setCutoffEnabled] = useState(mess.mealCutoffEnabled);
  const [lockPastMealEdits, setLockPastMealEdits] = useState(Boolean(mess.lockPastMealEdits));
  const [lunchCutoff, setLunchCutoff] = useState(mess.lunchCutoffHour);
  const [dinnerCutoff, setDinnerCutoff] = useState(mess.dinnerCutoffHour);
  const [mealTypes, setMealTypes] = useState<MealType[]>(mess.mealTypes);

  const [newOfflineName, setNewOfflineName] = useState('');
  const [newDishBn, setNewDishBn] = useState('');
  const [newDishEn, setNewDishEn] = useState('');
  const [newDishWeight, setNewDishWeight] = useState('1');

  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [merging, setMerging] = useState(false);
  const [memberFeedback, setMemberFeedback] = useState('');

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Sync local form state when switching messes or receiving live updates
  useEffect(() => {
    setMessName(mess.name);
    setCurrency(mess.currency);
    setLanguage(mess.language);
    setCutoffEnabled(mess.mealCutoffEnabled);
    setLockPastMealEdits(Boolean(mess.lockPastMealEdits));
    setLunchCutoff(mess.lunchCutoffHour);
    setDinnerCutoff(mess.dinnerCutoffHour);
    setMealTypes(mess.mealTypes);
    setConfirmTransferId(null);
    setConfirmRemoveId(null);
    setMergeSourceId(null);
    setConfirmLeave(false);
  }, [mess]);

  const t = COPY[mess.language];
  const inviteUrl = `${window.location.origin}/?invite=${mess.inviteCode}`;
  const verifiedMembers = members.filter((m) => !m.isOfflineMember && Boolean(m.uid));
  const currentManagerMember = members.find(
    (m) => m.uid === mess.managerUid || m.role === 'manager',
  );
  const actorName = currentMember?.displayName || actor.displayName || 'Member';

  const handleCopyInvite = async () => {
    await navigator.clipboard.writeText(
      `Join "${mess.name}" on BazaarKhata!\nInvite Code: ${mess.inviteCode}\nLink: ${inviteUrl}`,
    );
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleSaveMessSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;
    setSavingSettings(true);
    try {
      await updateMessSettings({
        messId: mess.id,
        name: messName,
        currency,
        language,
        activeMonth: mess.activeMonth,
        mealCutoffEnabled: cutoffEnabled,
        lockPastMealEdits,
        lunchCutoffHour: lunchCutoff,
        dinnerCutoffHour: dinnerCutoff,
        mealTypes,
      });
      setSettingsSaved(true);
      setTimeout(() => setSettingsSaved(false), 2000);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTransferManager = async (target: MessMember) => {
    if (!isManager) return;
    setTransferring(true);
    try {
      await transferManagerRole({
        messId: mess.id,
        monthId,
        currentManagerUid: actor.uid,
        currentManagerName: actorName,
        targetMember: target,
      });
      setConfirmTransferId(null);
      setMemberFeedback(`Transferred Mess Manager role to ${target.displayName}.`);
      setTimeout(() => setMemberFeedback(''), 3500);
    } finally {
      setTransferring(false);
    }
  };

  const handleRemoveMember = async (target: MessMember) => {
    if (!isManager) return;
    setRemovingId(target.id);
    try {
      if (target.isOfflineMember) {
        await removeOfflineMember(mess.id, target.id);
      } else {
        await removeMemberFromMess({
          messId: mess.id,
          monthId,
          member: target,
          actor,
          actorName,
        });
      }
      setConfirmRemoveId(null);
      setMemberFeedback(`Removed ${target.displayName} from the mess.`);
      setTimeout(() => setMemberFeedback(''), 3500);
    } finally {
      setRemovingId(null);
    }
  };

  const handleMergeOfflineMember = async (offlineMember: MessMember) => {
    if (!isManager || !mergeTargetId) return;
    const targetMember = verifiedMembers.find((m) => m.id === mergeTargetId);
    if (!targetMember) return;
    setMerging(true);
    try {
      const res = await mergeOfflineMemberIntoAccount({
        messId: mess.id,
        monthId,
        offlineMember,
        targetMember,
        mealLogs,
        fixedBills,
        bazaarSchedule,
        actor,
        actorName,
      });
      setMergeSourceId(null);
      setMergeTargetId('');
      setMemberFeedback(
        `Merged ${offlineMember.displayName}'s history into ${targetMember.displayName} (${res.migratedMeals} meal log(s), ${res.updatedBills} bill reference(s)).`,
      );
      setTimeout(() => setMemberFeedback(''), 4500);
    } finally {
      setMerging(false);
    }
  };

  const handleLeaveMess = async () => {
    if (isManager || !currentMember) return;
    setLeaving(true);
    try {
      await leaveMessWorkspace({
        messId: mess.id,
        monthId,
        user: actor,
        memberName: actorName,
      });
      onMessLeft();
    } finally {
      setLeaving(false);
    }
  };

  const handleAddOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager || !newOfflineName.trim()) return;
    await addOfflineMember(mess.id, newOfflineName.trim());
    setNewOfflineName('');
  };

  const handleAddMealType = () => {
    if (mealTypes.length >= 12 || !newDishBn.trim()) return;
    const id =
      (newDishEn || newDishBn)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 18) || `dish_${Date.now()}`;
    setMealTypes((prev) => [
      ...prev,
      {
        id,
        labelBn: newDishBn.trim(),
        labelEn: (newDishEn || newDishBn).trim(),
        weight: Math.max(0.25, Number(newDishWeight) || 1),
      },
    ]);
    setNewDishBn('');
    setNewDishEn('');
    setNewDishWeight('1');
  };

  const handleRemoveMealType = (index: number) => {
    if (!isManager || mealTypes.length <= 1) return;
    setMealTypes((prev) => prev.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-6">
      {/* Invite Roommates */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Invite Roommates · মেম্বার আমন্ত্রণ
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Roommates must sign in with their own Google/email account to submit their own bazaar and deposits.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono text-base font-bold tracking-widest text-slate-900 dark:text-slate-100">
            {mess.inviteCode}
          </span>
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer"
          >
            {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copiedCode ? 'Copied' : 'Copy Invite'}
          </button>
        </div>
      </section>

      {/* Member Roster & Manager Transfer */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.membersTitle} ({members.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current Mess Manager:{' '}
              <strong className="text-teal-700 dark:text-teal-400">
                {currentManagerMember?.displayName || 'Manager'}
                {isManager ? ' (You)' : ''}
              </strong>
              . The manager can transfer management rights to any verified member, merge offline history, or remove inactive slots.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuditLog}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            View Audit Log
          </button>
        </div>

        {memberFeedback && (
          <div className="px-3.5 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs font-medium text-teal-800 dark:text-teal-300">
            {memberFeedback}
          </div>
        )}

        {isManager && (
          <form
            onSubmit={handleAddOffline}
            className="flex flex-col sm:flex-row gap-2.5 pb-4 border-b border-slate-200 dark:border-slate-800"
          >
            <input
              type="text"
              maxLength={60}
              value={newOfflineName}
              onChange={(e) => setNewOfflineName(e.target.value)}
              placeholder="Add roommate meal-only slot (cannot submit own bazaar until joined)"
              className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              type="submit"
              disabled={!newOfflineName.trim()}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Add Offline Member
            </button>
          </form>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {members.map((m) => {
            const isMessManagerRow = m.uid === mess.managerUid || m.role === 'manager';
            const canPromote =
              isManager && !isMessManagerRow && !m.isOfflineMember && Boolean(m.uid);
            const canMergeOffline =
              isManager && m.isOfflineMember && verifiedMembers.length > 0;
            const isMergeOpen = mergeSourceId === m.id;
            const isConfirmingRemove = confirmRemoveId === m.id;

            return (
              <div key={m.id} className="py-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {m.displayName}
                      {m.id === currentMember?.id ? ' (You)' : ''}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className={isMessManagerRow ? 'font-medium text-teal-700 dark:text-teal-400' : ''}>
                        {isMessManagerRow ? 'Mess Manager' : 'Member'}
                      </span>
                      {m.isOfflineMember ? ' · Offline profile' : ' · Verified Account'}
                      {' · '}
                      {m.active ? 'Active' : 'Inactive'}
                      {m.exemptFromFixedBills ? ' · Exempt from Fixed Bills' : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canPromote && (
                      confirmTransferId === m.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={transferring}
                            onClick={() => void handleTransferManager(m)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                          >
                            {transferring ? 'Transferring...' : 'Confirm Transfer'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTransferId(null)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmTransferId(m.id)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                          Transfer Manager
                        </button>
                      )
                    )}

                    {canMergeOffline && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isMergeOpen) {
                            setMergeSourceId(null);
                          } else {
                            setMergeSourceId(m.id);
                            setMergeTargetId(verifiedMembers[0]?.id || '');
                          }
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        Merge to Account
                      </button>
                    )}

                    {isManager && !isMessManagerRow && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateMemberProfile({
                            messId: mess.id,
                            memberId: m.id,
                            displayName: m.displayName,
                            active: !m.active,
                          })
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {m.active ? 'Set Inactive' : 'Set Active'}
                      </button>
                    )}

                    {isManager && !isMessManagerRow && (
                      isConfirmingRemove ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={removingId === m.id}
                            onClick={() => void handleRemoveMember(m)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                          >
                            {removingId === m.id ? 'Removing...' : 'Confirm Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(m.id)}
                          aria-label={`Remove ${m.displayName}`}
                          title="Remove member from mess"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )
                    )}
                  </div>
                </div>

                {isMergeOpen && canMergeOffline && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2.5">
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      Move {m.displayName}&apos;s meals, bills &amp; schedule into:
                    </span>
                    <select
                      value={mergeTargetId}
                      onChange={(e) => setMergeTargetId(e.target.value)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      {verifiedMembers.map((vm) => (
                        <option key={vm.id} value={vm.id}>
                          {vm.displayName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={merging || !mergeTargetId}
                      onClick={() => void handleMergeOfflineMember(m)}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                    >
                      {merging ? 'Merging...' : 'Merge History'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMergeSourceId(null)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Non-Manager Self-Leave Mess */}
        {!isManager && currentMember && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Leaving removes your access to this mess workspace. Past entries stay in the mess history.
            </p>
            {confirmLeave ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={leaving}
                  onClick={() => void handleLeaveMess()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {leaving ? 'Leaving...' : 'Confirm Leave Mess'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Mess
              </button>
            )}
          </div>
        )}
      </section>

      {/* Mess Configuration & Meal Weights */}
      <form
        onSubmit={handleSaveMessSettings}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Weighted Meal Rules &amp; Preferences
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isManager
                ? 'Customize meal weights, currency, language, and daily cutoff hours'
                : 'Only the Mess Manager can edit mess-wide settings'}
            </p>
          </div>
          {settingsSaved && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="w-4 h-4" />
              Settings saved
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Mess Name
            </label>
            <input
              type="text"
              disabled={!isManager}
              value={messName}
              onChange={(e) => setMessName(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Currency
            </label>
            <select
              disabled={!isManager}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm disabled:opacity-60"
            >
              <option value="৳">৳ (BDT)</option>
              <option value="₹">₹ (INR)</option>
              <option value="$">$ (USD)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Labels Language
            </label>
            <select
              disabled={!isManager}
              value={language}
              onChange={(e) => setLanguage(e.target.value as AppLanguage)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm disabled:opacity-60"
            >
              <option value="bilingual">বাংলা + English</option>
              <option value="bn">বাংলা Only</option>
              <option value="en">English Only</option>
            </select>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-3">
          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 cursor-pointer">
            <input
              type="checkbox"
              disabled={!isManager}
              checked={cutoffEnabled}
              onChange={(e) => setCutoffEnabled(e.target.checked)}
              className="w-4 h-4 accent-teal-700"
            />
            Enforce daily meal cutoff hours for members
          </label>
          {cutoffEnabled && (
            <div className="grid grid-cols-2 gap-3 max-w-md">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Lunch Cutoff (24h)
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!isManager}
                  value={lunchCutoff}
                  onChange={(e) => setLunchCutoff(Number(e.target.value))}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Dinner Cutoff (24h)
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={!isManager}
                  value={dinnerCutoff}
                  onChange={(e) => setDinnerCutoff(Number(e.target.value))}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 cursor-pointer pt-1">
            <input
              type="checkbox"
              disabled={!isManager}
              checked={lockPastMealEdits}
              onChange={(e) => setLockPastMealEdits(e.target.checked)}
              className="w-4 h-4 accent-teal-700"
            />
            Prevent members from editing past dates&apos; meals (Manager can still adjust)
          </label>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Meal Types &amp; Weights (মিল ওয়েট)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {mealTypes.map((mt, idx) => (
              <div
                key={mt.id}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
              >
                <input
                  type="text"
                  disabled={!isManager}
                  value={mt.labelBn}
                  onChange={(e) =>
                    setMealTypes((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, labelBn: e.target.value } : x)),
                    )
                  }
                  className="w-20 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
                <input
                  type="text"
                  disabled={!isManager}
                  value={mt.labelEn}
                  onChange={(e) =>
                    setMealTypes((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, labelEn: e.target.value } : x)),
                    )
                  }
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
                <input
                  type="number"
                  step="0.25"
                  min="0.25"
                  max="5"
                  disabled={!isManager}
                  value={mt.weight}
                  onChange={(e) =>
                    setMealTypes((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, weight: Number(e.target.value) || 1 } : x,
                      ),
                    )
                  }
                  className="w-14 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-right"
                />
                {isManager && (
                  <button
                    type="button"
                    disabled={mealTypes.length <= 1}
                    onClick={() => handleRemoveMealType(idx)}
                    title={
                      mealTypes.length <= 1
                        ? 'Keep at least 1 dish type'
                        : `Remove ${mt.labelEn}`
                    }
                    aria-label={`Remove dish ${mt.labelEn}`}
                    className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {isManager && mealTypes.length < 12 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <input
                type="text"
                value={newDishBn}
                onChange={(e) => setNewDishBn(e.target.value)}
                placeholder="বাংলা নাম (e.g. খিচুড়ি)"
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                type="text"
                value={newDishEn}
                onChange={(e) => setNewDishEn(e.target.value)}
                placeholder="English (Khichuri)"
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                type="number"
                step="0.25"
                min="0.25"
                max="5"
                value={newDishWeight}
                onChange={(e) => setNewDishWeight(e.target.value)}
                className="w-20 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleAddMealType}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Dish
              </button>
            </div>
          )}
        </div>

        {isManager && (
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
};
