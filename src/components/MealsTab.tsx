import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Lock,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Utensils,
  Zap,
} from 'lucide-react';
import {
  DailyMenu,
  MealLog,
  MessConfig,
  MessMember,
  MonthCalculationResult,
  MonthCycle,
} from '../types';
import { calculateLogWeights, getMealWeightMap } from '../lib/calculations';
import { downloadCsv } from '../lib/csvExport';
import { COPY, formatMealTypeLabel, getTodayDateStr } from '../lib/i18n';
import {
  saveDayMealLogsBatch,
  saveMealLog,
  setDailyMenu,
  toggleMemberMealPaused,
} from '../lib/messService';

interface MealsTabProps {
  mess: MessConfig;
  month: MonthCycle | null;
  members: MessMember[];
  currentMember: MessMember | undefined;
  isManager: boolean;
  mealLogs: MealLog[];
  dailyMenus: DailyMenu[];
  calc: MonthCalculationResult;
  actor: User;
}

function shiftDate(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export const MealsTab: React.FC<MealsTabProps> = ({
  mess,
  month,
  members,
  currentMember,
  isManager,
  mealLogs,
  dailyMenus,
  calc,
  actor,
}) => {
  const t = COPY[mess.language];
  const todayStr = getTodayDateStr();
  const monthIdStr = month?.monthId || todayStr.slice(0, 7);
  const defaultMonthDate = todayStr.startsWith(monthIdStr)
    ? todayStr
    : `${monthIdStr}-01`;

  const [selectedDate, setSelectedDate] = useState(defaultMonthDate);
  const [tableDateFilter, setTableDateFilter] = useState<'all' | 'logged'>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [togglingAwayId, setTogglingAwayId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [batchFeedback, setBatchFeedback] = useState<string>('');
  const [mealError, setMealError] = useState<string>('');
  const [menuSaving, setMenuSaving] = useState(false);

  // Sync selected date when switching active month or mess
  useEffect(() => {
    const nextDefault = todayStr.startsWith(monthIdStr) ? todayStr : `${monthIdStr}-01`;
    setSelectedDate(nextDefault);
  }, [mess.id, monthIdStr, todayStr]);

  const weightMap = useMemo(() => getMealWeightMap(mess.mealTypes), [mess.mealTypes]);
  const isLocked = month?.status === 'locked';

  const currentMenu = dailyMenus.find((m) => m.date === selectedDate);
  const defaultLunch = currentMenu?.lunchTypeId || mess.mealTypes[0]?.id || 'sabji';
  const defaultDinner =
    currentMenu?.dinnerTypeId || mess.mealTypes[1]?.id || mess.mealTypes[0]?.id || 'dim';

  const [menuLunch, setMenuLunch] = useState(defaultLunch);
  const [menuDinner, setMenuDinner] = useState(defaultDinner);

  useEffect(() => {
    setMenuLunch(currentMenu?.lunchTypeId || mess.mealTypes[0]?.id || 'sabji');
    setMenuDinner(
      currentMenu?.dinnerTypeId || mess.mealTypes[1]?.id || mess.mealTypes[0]?.id || 'dim',
    );
  }, [currentMenu?.lunchTypeId, currentMenu?.dinnerTypeId, mess.mealTypes, selectedDate]);

  const activeLunchMenu = currentMenu?.lunchTypeId || menuLunch;
  const activeDinnerMenu = currentMenu?.dinnerTypeId || menuDinner;

  const logsForDate = useMemo(() => {
    const map: Record<string, MealLog> = {};
    for (const log of mealLogs) {
      if (log.date === selectedDate) {
        map[log.memberId] = log;
      }
    }
    return map;
  }, [mealLogs, selectedDate]);

  const yesterdayStr = shiftDate(selectedDate, -1);
  const logsForYesterday = useMemo(() => {
    const map: Record<string, MealLog> = {};
    for (const log of mealLogs) {
      if (log.date === yesterdayStr) {
        map[log.memberId] = log;
      }
    }
    return map;
  }, [mealLogs, yesterdayStr]);

  // Cutoff and past-date lock checks for non-managers
  const nowHour = new Date().getHours();
  const isToday = selectedDate === todayStr;
  const pastDateLocked =
    !isManager && Boolean(mess.lockPastMealEdits) && selectedDate < todayStr;
  const lunchCutoffPassed =
    !isManager &&
    (pastDateLocked ||
      (mess.mealCutoffEnabled && isToday && nowHour >= mess.lunchCutoffHour));
  const dinnerCutoffPassed =
    !isManager &&
    (pastDateLocked ||
      (mess.mealCutoffEnabled && isToday && nowHour >= mess.dinnerCutoffHour));

  const activeMembers = useMemo(() => {
    const list = members.filter((m) => m.active);
    return list.sort((a, b) => {
      if (a.id === currentMember?.id) return -1;
      if (b.id === currentMember?.id) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [members, currentMember?.id]);

  const mealEligibleMembers = useMemo(
    () => activeMembers.filter((m) => !m.mealPaused),
    [activeMembers],
  );
  const awayMembersCount = activeMembers.length - mealEligibleMembers.length;
  const actorName = currentMember?.displayName || actor.displayName || 'Member';

  const isActiveActor = isManager || Boolean(currentMember && currentMember.active !== false);

  const handleSaveMenu = async (lunchId: string, dinnerId: string) => {
    if (!month || isLocked) return;
    setMenuLunch(lunchId);
    setMenuDinner(dinnerId);
    setMenuSaving(true);
    setMealError('');
    try {
      await setDailyMenu({
        messId: mess.id,
        monthId: month.monthId,
        date: selectedDate,
        lunchTypeId: lunchId,
        dinnerTypeId: dinnerId,
        actorUid: actor.uid,
      });
    } catch (err) {
      setMealError(err instanceof Error ? err.message : 'Failed to update daily menu.');
    } finally {
      setMenuSaving(false);
    }
  };

  const handleUpdateMemberLog = async (
    member: MessMember,
    patch: Partial<{
      lunchTypeId: string;
      lunchQty: number;
      dinnerTypeId: string;
      dinnerQty: number;
    }>,
  ) => {
    if (!month || isLocked || !isActiveActor) return;
    if (!isManager && pastDateLocked) return;
    const existing = logsForDate[member.id];
    const nextLunchTypeId = patch.lunchTypeId ?? existing?.lunchTypeId ?? activeLunchMenu;
    const nextLunchQty = patch.lunchQty ?? existing?.lunchQty ?? 0;
    const nextDinnerTypeId = patch.dinnerTypeId ?? existing?.dinnerTypeId ?? activeDinnerMenu;
    const nextDinnerQty = patch.dinnerQty ?? existing?.dinnerQty ?? 0;

    setSavingId(member.id);
    setMealError('');
    try {
      await saveMealLog({
        messId: mess.id,
        monthId: month.monthId,
        date: selectedDate,
        memberId: member.id,
        lunchTypeId: nextLunchTypeId,
        lunchQty: nextLunchQty,
        dinnerTypeId: nextDinnerTypeId,
        dinnerQty: nextDinnerQty,
        actorUid: actor.uid,
        existingLog: existing,
      });
      setSavedFeedback(member.id);
      setTimeout(() => setSavedFeedback((prev) => (prev === member.id ? null : prev)), 1200);
    } catch (err) {
      setMealError(
        err instanceof Error
          ? `Could not save meal for ${member.displayName}: ${err.message}`
          : `Could not save meal for ${member.displayName}.`,
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleCopyYesterdaySingle = async (member: MessMember) => {
    const prevLog = logsForYesterday[member.id];
    if (!prevLog) return;
    const patch: Partial<{
      lunchTypeId: string;
      lunchQty: number;
      dinnerTypeId: string;
      dinnerQty: number;
    }> = {};
    if (!lunchCutoffPassed) {
      patch.lunchTypeId = prevLog.lunchTypeId || activeLunchMenu;
      patch.lunchQty = prevLog.lunchQty || 0;
    }
    if (!dinnerCutoffPassed) {
      patch.dinnerTypeId = prevLog.dinnerTypeId || activeDinnerMenu;
      patch.dinnerQty = prevLog.dinnerQty || 0;
    }
    await handleUpdateMemberLog(member, patch);
  };

  const handleToggleAway = async (member: MessMember) => {
    if (isLocked || (!isManager && member.id !== currentMember?.id)) return;
    setTogglingAwayId(member.id);
    setMealError('');
    try {
      await toggleMemberMealPaused({
        messId: mess.id,
        monthId: month?.monthId,
        member,
        mealPaused: !member.mealPaused,
        actor,
        actorName,
      });
      setSavedFeedback(member.id);
      setTimeout(() => setSavedFeedback((prev) => (prev === member.id ? null : prev)), 1200);
    } catch (err) {
      setMealError(
        err instanceof Error ? `Could not update away status: ${err.message}` : 'Could not update away status.',
      );
    } finally {
      setTogglingAwayId(null);
    }
  };

  const handleBatchCopyYesterdayAll = async () => {
    if (
      !month ||
      isLocked ||
      pastDateLocked ||
      !isActiveActor ||
      (lunchCutoffPassed && dinnerCutoffPassed)
    ) {
      return;
    }
    if (mealEligibleMembers.length === 0) {
      setBatchFeedback('All active members are currently marked Away.');
      setTimeout(() => setBatchFeedback(''), 3000);
      return;
    }
    const entries = mealEligibleMembers
      .map((member) => {
        const prev = logsForYesterday[member.id];
        if (!prev) return null;
        const existing = logsForDate[member.id];
        return {
          memberId: member.id,
          lunchTypeId: lunchCutoffPassed
            ? (existing?.lunchTypeId || activeLunchMenu)
            : (prev.lunchTypeId || activeLunchMenu),
          lunchQty: lunchCutoffPassed ? (existing?.lunchQty ?? 0) : (prev.lunchQty || 0),
          dinnerTypeId: dinnerCutoffPassed
            ? (existing?.dinnerTypeId || activeDinnerMenu)
            : (prev.dinnerTypeId || activeDinnerMenu),
          dinnerQty: dinnerCutoffPassed ? (existing?.dinnerQty ?? 0) : (prev.dinnerQty || 0),
          existingLog: existing,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (entries.length === 0) {
      setBatchFeedback(`No meals found on ${yesterdayStr} to copy.`);
      setTimeout(() => setBatchFeedback(''), 3000);
      return;
    }

    setBatchBusy(true);
    setMealError('');
    try {
      await saveDayMealLogsBatch({
        messId: mess.id,
        monthId: month.monthId,
        date: selectedDate,
        entries,
        actorUid: actor.uid,
      });
      setBatchFeedback(
        `Copied ${yesterdayStr}'s meals for ${entries.length} member(s)${
          awayMembersCount > 0 ? ` (${awayMembersCount} away skipped)` : ''
        }.`,
      );
      setTimeout(() => setBatchFeedback(''), 3000);
    } catch (err) {
      setMealError(err instanceof Error ? `Batch copy failed: ${err.message}` : 'Batch copy failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchSetAllOnePlusOne = async () => {
    if (
      !month ||
      isLocked ||
      pastDateLocked ||
      !isActiveActor ||
      (lunchCutoffPassed && dinnerCutoffPassed) ||
      activeMembers.length === 0
    ) {
      return;
    }
    if (mealEligibleMembers.length === 0) {
      setBatchFeedback('All active members are currently marked Away.');
      setTimeout(() => setBatchFeedback(''), 3000);
      return;
    }
    setBatchBusy(true);
    setMealError('');
    try {
      await saveDayMealLogsBatch({
        messId: mess.id,
        monthId: month.monthId,
        date: selectedDate,
        entries: mealEligibleMembers.map((m) => {
          const existing = logsForDate[m.id];
          return {
            memberId: m.id,
            lunchTypeId: lunchCutoffPassed
              ? (existing?.lunchTypeId || activeLunchMenu)
              : activeLunchMenu,
            lunchQty: lunchCutoffPassed ? (existing?.lunchQty ?? 0) : 1,
            dinnerTypeId: dinnerCutoffPassed
              ? (existing?.dinnerTypeId || activeDinnerMenu)
              : activeDinnerMenu,
            dinnerQty: dinnerCutoffPassed ? (existing?.dinnerQty ?? 0) : 1,
            existingLog: existing,
          };
        }),
        actorUid: actor.uid,
      });
      setBatchFeedback(
        `Set 1 Lunch + 1 Dinner for ${mealEligibleMembers.length} member(s)${
          awayMembersCount > 0 ? ` (${awayMembersCount} away skipped)` : ''
        }.`,
      );
      setTimeout(() => setBatchFeedback(''), 3000);
    } catch (err) {
      setMealError(err instanceof Error ? `Batch update failed: ${err.message}` : 'Batch update failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  const dayTotals = useMemo(() => {
    let raw = 0;
    let weighted = 0;
    for (const m of activeMembers) {
      const log = logsForDate[m.id];
      if (log) {
        const res = calculateLogWeights(log, weightMap);
        raw += res.rawCount;
        weighted += res.weightedTotal;
      }
    }
    return { raw, weighted };
  }, [activeMembers, logsForDate, weightMap]);

  const tableMembers = useMemo(() => {
    const memberIdsWithLogs = new Set(
      mealLogs
        .filter((l) => (l.lunchQty || 0) > 0 || (l.dinnerQty || 0) > 0)
        .map((l) => l.memberId),
    );
    return members
      .filter((m) => m.active || memberIdsWithLogs.has(m.id))
      .sort((a, b) => {
        if (a.id === currentMember?.id) return -1;
        if (b.id === currentMember?.id) return 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [currentMember?.id, mealLogs, members]);

  const mealLogMatrix = useMemo(() => {
    const map = new Map<string, Map<string, MealLog>>();
    for (const log of mealLogs) {
      if (!map.has(log.date)) {
        map.set(log.date, new Map());
      }
      map.get(log.date)!.set(log.memberId, log);
    }
    return map;
  }, [mealLogs]);

  const allMonthDates = useMemo(() => {
    const mId = month?.monthId || selectedDate.slice(0, 7);
    const [yStr, mStr] = mId.split('-');
    const year = Number(yStr);
    const monthNum = Number(mStr);
    if (!Number.isInteger(year) || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      return [] as string[];
    }
    const daysInMonth = new Date(year, monthNum, 0).getDate();
    const dates: string[] = [];
    for (let d = 1; d <= daysInMonth; d += 1) {
      dates.push(`${year}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return dates;
  }, [month?.monthId, selectedDate]);

  const minMonthDate = allMonthDates[0] || `${monthIdStr}-01`;
  const maxMonthDate = allMonthDates[allMonthDates.length - 1] || `${monthIdStr}-31`;

  const loggedDatesCount = useMemo(() => {
    let count = 0;
    for (const dt of allMonthDates) {
      const dayMap = mealLogMatrix.get(dt);
      if (!dayMap) continue;
      const hasMeal = Array.from(dayMap.values()).some(
        (l) => (l.lunchQty || 0) > 0 || (l.dinnerQty || 0) > 0,
      );
      if (hasMeal) count += 1;
    }
    return count;
  }, [allMonthDates, mealLogMatrix]);

  const visibleTableDates = useMemo(() => {
    if (tableDateFilter === 'all') return allMonthDates;
    return allMonthDates.filter((dt) => {
      const dayMap = mealLogMatrix.get(dt);
      if (!dayMap) return false;
      return Array.from(dayMap.values()).some(
        (l) => (l.lunchQty || 0) > 0 || (l.dinnerQty || 0) > 0,
      );
    });
  }, [allMonthDates, mealLogMatrix, tableDateFilter]);

  const memberColumnTotals = useMemo(() => {
    const totals = new Map<
      string,
      { lunchPlates: number; dinnerPlates: number; weightedTotal: number }
    >();
    for (const m of tableMembers) {
      totals.set(m.id, { lunchPlates: 0, dinnerPlates: 0, weightedTotal: 0 });
    }
    for (const log of mealLogs) {
      if (!log.date.startsWith(`${monthIdStr}-`)) continue;
      const entry = totals.get(log.memberId);
      if (!entry) continue;
      entry.lunchPlates += log.lunchQty || 0;
      entry.dinnerPlates += log.dinnerQty || 0;
      entry.weightedTotal += calculateLogWeights(log, weightMap).weightedTotal;
    }
    return totals;
  }, [mealLogs, monthIdStr, tableMembers, weightMap]);

  const tableFooterTotals = useMemo(() => {
    let plates = 0;
    let weighted = 0;
    for (const tot of memberColumnTotals.values()) {
      plates += tot.lunchPlates + tot.dinnerPlates;
      weighted += tot.weightedTotal;
    }
    return { plates, weighted };
  }, [memberColumnTotals]);

  const handleExportMealCsv = () => {
    const headers = [
      'Date',
      ...tableMembers.flatMap((m) => [`${m.displayName} (Lunch)`, `${m.displayName} (Dinner)`]),
      'Day Weighted Total',
    ];
    const rows = visibleTableDates.map((dateStr) => {
      const dayMap = mealLogMatrix.get(dateStr);
      let rowWeighted = 0;
      const cols: (string | number)[] = [dateStr];
      for (const m of tableMembers) {
        const log = dayMap?.get(m.id);
        if (log) {
          rowWeighted += calculateLogWeights(log, weightMap).weightedTotal;
        }
        cols.push(log?.lunchQty ?? 0, log?.dinnerQty ?? 0);
      }
      cols.push(rowWeighted.toFixed(2));
      return cols;
    });
    const safeMess = mess.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    downloadCsv(`${safeMess}_${monthIdStr}_meals.csv`, headers, rows);
  };

  return (
    <div className="space-y-6">
      {/* Date Navigation & Day Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedDate <= minMonthDate}
              onClick={() => setSelectedDate((d) => (d > minMonthDate ? shiftDate(d, -1) : d))}
              aria-label="Previous day"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              min={minMonthDate}
              max={maxMonthDate}
              value={selectedDate}
              onChange={(e) => {
                const v = e.target.value;
                if (v && v >= minMonthDate && v <= maxMonthDate) {
                  setSelectedDate(v);
                }
              }}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={selectedDate >= maxMonthDate}
              onClick={() => setSelectedDate((d) => (d < maxMonthDate ? shiftDate(d, 1) : d))}
              aria-label="Next day"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {todayStr.startsWith(`${monthIdStr}-`) && selectedDate !== todayStr && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayStr)}
                className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
              >
                Today
              </button>
            )}
          </div>

          <div className="flex items-center gap-4 text-sm">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Day Plates: </span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {dayTotals.raw}
              </span>
            </div>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Weighted Total: </span>
              <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                {dayTotals.weighted.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {(mess.mealCutoffEnabled || mess.lockPastMealEdits) && (
          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
            {mess.mealCutoffEnabled && (
              <span>
                Daily Cutoff: Lunch {String(mess.lunchCutoffHour).padStart(2, '0')}:00 · Dinner{' '}
                {String(mess.dinnerCutoffHour).padStart(2, '0')}:00
              </span>
            )}
            {mess.lockPastMealEdits && (
              <span>Past-day meal edits locked for non-managers</span>
            )}
          </div>
        )}
      </section>

      {/* Today's Mess Menu Picker */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Utensils className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Menu for {selectedDate} · আজকের মেনু
            </h2>
          </div>
          {menuSaving && (
            <span className="text-xs text-slate-500 dark:text-slate-400">Saving menu...</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
              {t.lunch}
            </span>
            <select
              disabled={isLocked || pastDateLocked}
              value={activeLunchMenu}
              onChange={(e) => void handleSaveMenu(e.target.value, activeDinnerMenu)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              {mess.mealTypes.map((mt) => (
                <option key={mt.id} value={mt.id}>
                  {formatMealTypeLabel(mt, mess.language)} ({mt.weight}×)
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
              {t.dinner}
            </span>
            <select
              disabled={isLocked || pastDateLocked}
              value={activeDinnerMenu}
              onChange={(e) => void handleSaveMenu(activeLunchMenu, e.target.value)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              {mess.mealTypes.map((mt) => (
                <option key={mt.id} value={mt.id}>
                  {formatMealTypeLabel(mt, mess.language)} ({mt.weight}×)
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Per-Member Daily Weighted Meal Grid */}
      <section className="space-y-3">
        {isLocked && (
          <div className="flex items-center gap-2 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs font-medium text-amber-800 dark:text-amber-200">
            <Lock className="w-4 h-4 shrink-0" />
            <span>This month is locked. Meal counts are read-only unless reopened by the manager.</span>
          </div>
        )}

        {!isLocked && pastDateLocked && (
          <div className="flex items-center gap-2 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs font-medium text-amber-800 dark:text-amber-200">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Past date edits ({selectedDate}) are locked by the Mess Manager. Ask the manager if an adjustment is needed.
            </span>
          </div>
        )}

        {mealError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            <span>{mealError}</span>
            <button
              type="button"
              onClick={() => setMealError('')}
              className="text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {isActiveActor &&
          !isLocked &&
          !pastDateLocked &&
          activeMembers.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <span>Quick Fill ({selectedDate}):</span>
              {awayMembersCount > 0 && (
                <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  {awayMembersCount} away skipped
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {batchFeedback && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 mr-1">
                  {batchFeedback}
                </span>
              )}
              <button
                type="button"
                disabled={
                  batchBusy ||
                  mealEligibleMembers.length === 0 ||
                  (lunchCutoffPassed && dinnerCutoffPassed)
                }
                onClick={() => void handleBatchCopyYesterdayAll()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Copy Yesterday (All Active)
              </button>
              <button
                type="button"
                disabled={
                  batchBusy ||
                  mealEligibleMembers.length === 0 ||
                  (lunchCutoffPassed && dinnerCutoffPassed)
                }
                onClick={() => void handleBatchSetAllOnePlusOne()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Set All 1L + 1D
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3">
          {activeMembers.map((member) => {
            const log = logsForDate[member.id];
            const prevDayLog = logsForYesterday[member.id];
            const isSelf = member.id === currentMember?.id;
            const isAway = Boolean(member.mealPaused);
            const canToggleAway = !isLocked && (isManager || isSelf);
            const canEdit = Boolean(month) && !isLocked && !pastDateLocked && isActiveActor;
            const lunchQty = log?.lunchQty ?? 0;
            const dinnerQty = log?.dinnerQty ?? 0;
            const lunchTypeId = log?.lunchTypeId || activeLunchMenu;
            const dinnerTypeId = log?.dinnerTypeId || activeDinnerMenu;

            const rowCalc = calculateLogWeights(
              { lunchTypeId, lunchQty, dinnerTypeId, dinnerQty },
              weightMap,
            );

            return (
              <div
                key={member.id}
                className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 sm:p-5 space-y-4 ${
                  isAway
                    ? 'border-amber-300/80 dark:border-amber-800/70 bg-amber-50/20 dark:bg-amber-950/10'
                    : isSelf
                      ? 'border-teal-600/50 dark:border-teal-500/40'
                      : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {member.displayName}
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {isSelf ? '· You' : member.isOfflineMember ? '· Offline Member' : ''}
                    </span>
                    {isAway && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        <PauseCircle className="w-3 h-3" />
                        Away · Meal Off
                      </span>
                    )}
                    {savingId === member.id && (
                      <span className="text-xs text-slate-400">Saving...</span>
                    )}
                    {savedFeedback === member.id && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <Check className="w-3.5 h-3.5" />
                        Saved
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canToggleAway && (
                      <button
                        type="button"
                        disabled={togglingAwayId === member.id}
                        onClick={() => void handleToggleAway(member)}
                        title={
                          isAway
                            ? 'Resume daily meals (include in batch fills again)'
                            : 'Pause meals while away (stays included in fixed bills)'
                        }
                        className={`min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                          isAway
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:text-amber-700 dark:hover:text-amber-300 hover:border-amber-300'
                        }`}
                      >
                        {isAway ? (
                          <>
                            <PlayCircle className="w-3.5 h-3.5" />
                            {togglingAwayId === member.id ? 'Updating...' : 'Resume Meals'}
                          </>
                        ) : (
                          <>
                            <PauseCircle className="w-3.5 h-3.5" />
                            {togglingAwayId === member.id ? 'Updating...' : 'Mark Away'}
                          </>
                        )}
                      </button>
                    )}

                    {canEdit && !isAway && (
                      <>
                        {prevDayLog && (
                          <button
                            type="button"
                            disabled={savingId === member.id}
                            onClick={() => void handleCopyYesterdaySingle(member)}
                            title={`Copy from ${yesterdayStr}`}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Copy Yesterday
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={savingId === member.id}
                          onClick={() =>
                            void handleUpdateMemberLog(member, {
                              ...(lunchCutoffPassed
                                ? {}
                                : { lunchTypeId: activeLunchMenu, lunchQty: 1 }),
                              ...(dinnerCutoffPassed
                                ? {}
                                : { dinnerTypeId: activeDinnerMenu, dinnerQty: 1 }),
                            })
                          }
                          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                        >
                          1L + 1D
                        </button>
                      </>
                    )}
                    <div className="text-right font-mono text-sm font-bold text-teal-700 dark:text-teal-400 tabular-nums ml-1">
                      {rowCalc.weightedTotal.toFixed(2)} pts
                    </div>
                  </div>
                </div>

                {isAway && (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 rounded-xl px-3 py-2">
                    Meals paused while away — batch quick-fills skip {member.displayName} automatically, while fixed bills continue as usual.
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
                  {/* Lunch Slot */}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/45 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {t.lunch}
                        {lunchCutoffPassed && !isManager ? ' (Locked)' : ''}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                        {lunchQty > 0
                          ? `${(lunchQty * (weightMap[lunchTypeId]?.weight ?? 1)).toFixed(2)} pts`
                          : 'Off'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        disabled={!canEdit || lunchCutoffPassed}
                        value={lunchTypeId}
                        onChange={(e) =>
                          void handleUpdateMemberLog(member, {
                            lunchTypeId: e.target.value,
                            lunchQty: lunchQty === 0 ? 1 : lunchQty,
                          })
                        }
                        aria-label={`${member.displayName} lunch dish`}
                        className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
                      >
                        {mess.mealTypes.map((mt) => (
                          <option key={mt.id} value={mt.id}>
                            {formatMealTypeLabel(mt, mess.language)} ({mt.weight}×)
                          </option>
                        ))}
                      </select>

                      <div className="inline-flex items-center h-11 shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                        <button
                          type="button"
                          disabled={!canEdit || lunchCutoffPassed || lunchQty <= 0}
                          onClick={() =>
                            void handleUpdateMemberLog(member, { lunchQty: Math.max(0, lunchQty - 1) })
                          }
                          aria-label="Decrease lunch"
                          className="h-full w-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-9 h-full flex items-center justify-center border-x border-slate-200 dark:border-slate-700 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {lunchQty}
                        </span>
                        <button
                          type="button"
                          disabled={!canEdit || lunchCutoffPassed || lunchQty >= 10}
                          onClick={() =>
                            void handleUpdateMemberLog(member, {
                              lunchTypeId,
                              lunchQty: lunchQty + 1,
                            })
                          }
                          aria-label="Increase lunch"
                          className="h-full w-10 flex items-center justify-center bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Dinner Slot */}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/45 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {t.dinner}
                        {dinnerCutoffPassed && !isManager ? ' (Locked)' : ''}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                        {dinnerQty > 0
                          ? `${(dinnerQty * (weightMap[dinnerTypeId]?.weight ?? 1)).toFixed(2)} pts`
                          : 'Off'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        disabled={!canEdit || dinnerCutoffPassed}
                        value={dinnerTypeId}
                        onChange={(e) =>
                          void handleUpdateMemberLog(member, {
                            dinnerTypeId: e.target.value,
                            dinnerQty: dinnerQty === 0 ? 1 : dinnerQty,
                          })
                        }
                        aria-label={`${member.displayName} dinner dish`}
                        className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
                      >
                        {mess.mealTypes.map((mt) => (
                          <option key={mt.id} value={mt.id}>
                            {formatMealTypeLabel(mt, mess.language)} ({mt.weight}×)
                          </option>
                        ))}
                      </select>

                      <div className="inline-flex items-center h-11 shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                        <button
                          type="button"
                          disabled={!canEdit || dinnerCutoffPassed || dinnerQty <= 0}
                          onClick={() =>
                            void handleUpdateMemberLog(member, { dinnerQty: Math.max(0, dinnerQty - 1) })
                          }
                          aria-label="Decrease dinner"
                          className="h-full w-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-9 h-full flex items-center justify-center border-x border-slate-200 dark:border-slate-700 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {dinnerQty}
                        </span>
                        <button
                          type="button"
                          disabled={!canEdit || dinnerCutoffPassed || dinnerQty >= 10}
                          onClick={() =>
                            void handleUpdateMemberLog(member, {
                              dinnerTypeId,
                              dinnerQty: dinnerQty + 1,
                            })
                          }
                          aria-label="Increase dinner"
                          className="h-full w-10 flex items-center justify-center bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Meal Data Table (Dates x Members with Lunch & Dinner Sub-Columns) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.mealTableTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Daily lunch &amp; dinner counts per member for {month?.monthId}. Click any date row to jump to that day above.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportMealCsv}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {t.exportCsv}
            </button>

            <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
              <button
                type="button"
                onClick={() => setTableDateFilter('all')}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  tableDateFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                All Days ({allMonthDates.length})
              </button>
              <button
                type="button"
                onClick={() => setTableDateFilter('logged')}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  tableDateFilter === 'logged'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Logged Only ({loggedDatesCount})
              </button>
            </div>
          </div>
        </div>

        {visibleTableDates.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No meals logged yet for {month?.monthId}. Switch to &quot;All Days&quot; or add meals above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50/90 dark:bg-slate-800/60">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 py-2.5 px-4 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] whitespace-nowrap"
                  >
                    {t.date}
                  </th>
                  {tableMembers.map((m) => (
                    <th
                      key={m.id}
                      colSpan={2}
                      className="py-2 px-3 text-center border-r border-slate-200 dark:border-slate-700 whitespace-nowrap"
                    >
                      <span>{m.displayName}</span>
                      {m.id === currentMember?.id && (
                        <span className="ml-1 font-normal text-teal-700 dark:text-teal-400">
                          (You)
                        </span>
                      )}
                    </th>
                  ))}
                  <th rowSpan={2} className="py-2.5 px-4 text-right whitespace-nowrap">
                    Day Total
                  </th>
                </tr>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-800/40">
                  {tableMembers.map((m) => (
                    <React.Fragment key={m.id}>
                      <th className="py-1.5 px-2.5 text-center border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                        {t.lunch}
                      </th>
                      <th className="py-1.5 px-2.5 text-center border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                        {t.dinner}
                      </th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {visibleTableDates.map((dateStr) => {
                  const dayMap = mealLogMatrix.get(dateStr);
                  let rowWeighted = 0;
                  let rowPlates = 0;
                  const isSelectedRow = dateStr === selectedDate;

                  return (
                    <tr
                      key={dateStr}
                      onClick={() => setSelectedDate(dateStr)}
                      title={`Click to view or edit ${dateStr}`}
                      className={`cursor-pointer transition-colors ${
                        isSelectedRow
                          ? 'bg-teal-50/70 dark:bg-teal-950/25'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 py-2.5 px-4 font-mono tabular-nums border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] whitespace-nowrap ${
                          isSelectedRow
                            ? 'bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 font-semibold'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {dateStr}
                      </td>
                      {tableMembers.map((m) => {
                        const log = dayMap?.get(m.id);
                        const lQty = log?.lunchQty ?? 0;
                        const dQty = log?.dinnerQty ?? 0;
                        if (log) {
                          const w = calculateLogWeights(log, weightMap);
                          rowWeighted += w.weightedTotal;
                          rowPlates += w.rawCount;
                        }
                        const lType = log?.lunchTypeId ? weightMap[log.lunchTypeId] : undefined;
                        const dType = log?.dinnerTypeId ? weightMap[log.dinnerTypeId] : undefined;

                        return (
                          <React.Fragment key={m.id}>
                            <td className="py-2 px-2.5 text-center border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                              {lQty > 0 ? (
                                <div className="leading-tight">
                                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                    {lQty}
                                  </span>
                                  {lType && (
                                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                                      {lType.labelEn}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300 dark:text-slate-700">—</span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-center border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                              {dQty > 0 ? (
                                <div className="leading-tight">
                                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                    {dQty}
                                  </span>
                                  {dType && (
                                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                                      {dType.labelEn}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300 dark:text-slate-700">—</span>
                              )}
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td className="py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {rowPlates > 0 ? (
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {rowWeighted.toFixed(2)} pts
                          </span>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/60 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <td className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 py-2.5 px-4 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] whitespace-nowrap">
                    Total Plates
                  </td>
                  {tableMembers.map((m) => {
                    const tot = memberColumnTotals.get(m.id);
                    return (
                      <React.Fragment key={m.id}>
                        <td className="py-2.5 px-2.5 text-center font-mono tabular-nums border-r border-slate-100 dark:border-slate-800 whitespace-nowrap">
                          {tot?.lunchPlates ?? 0}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono tabular-nums border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                          {tot?.dinnerPlates ?? 0}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {tableFooterTotals.plates} plates
                  </td>
                </tr>
                <tr className="border-t border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/60 text-xs font-semibold text-teal-700 dark:text-teal-400">
                  <td className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 py-2.5 px-4 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    Weighted Total
                  </td>
                  {tableMembers.map((m) => {
                    const tot = memberColumnTotals.get(m.id);
                    return (
                      <td
                        key={m.id}
                        colSpan={2}
                        className="py-2.5 px-3 text-center font-mono tabular-nums border-r border-slate-200 dark:border-slate-700 whitespace-nowrap"
                      >
                        {(tot?.weightedTotal ?? 0).toFixed(2)} pts
                      </td>
                    );
                  })}
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {tableFooterTotals.weighted.toFixed(2)} pts
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
