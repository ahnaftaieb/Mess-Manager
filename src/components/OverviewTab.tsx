import React from 'react';
import { ArrowRight, CalendarClock, Plus, UtensilsCrossed } from 'lucide-react';
import {
  BazaarSchedulePlan,
  MessConfig,
  MessMember,
  MonthCalculationResult,
  MonthCycle,
} from '../types';
import { COPY, formatCurrency, formatMealTypeLabel, getTodayDateStr } from '../lib/i18n';

interface OverviewTabProps {
  mess: MessConfig;
  month: MonthCycle | null;
  currentMember: MessMember | undefined;
  actorUid?: string;
  calc: MonthCalculationResult;
  bazaarSchedule: BazaarSchedulePlan | null;
  onOpenAddBazaar: () => void;
  onOpenFixedBills: () => void;
  onNavigate: (tab: 'overview' | 'meals' | 'bazaar' | 'settlement' | 'settings') => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  mess,
  month,
  currentMember,
  actorUid,
  calc,
  bazaarSchedule,
  onOpenAddBazaar,
  onOpenFixedBills,
  onNavigate,
}) => {
  const t = COPY[mess.language];
  const isEmpty = calc.totalBazaarApproved === 0 && calc.totalWeightedMeals === 0 && calc.totalFixedBills === 0;
  const isLocked = month?.status === 'locked';
  const mySummary = calc.memberSummaries.find((s) => s.member.id === currentMember?.id);
  const todayStr = getTodayDateStr();
  const memberNameById = new Map(
    calc.memberSummaries.map((s) => [s.member.id, s.member.displayName]),
  );
  const resolveMemberName = (memberId: string, fallback: string) =>
    memberNameById.get(memberId) || fallback;
  const sortedAssignments = [...(bazaarSchedule?.assignments || [])].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const todaysDuties = sortedAssignments.filter((a) => a.date === todayStr);
  const myTodaysDuties = todaysDuties.filter(
    (d) =>
      (currentMember?.id && d.memberId === currentMember.id) ||
      (actorUid && d.memberId === actorUid),
  );
  const isMyBazaarToday = myTodaysDuties.length > 0;
  const upcomingDates = Array.from(
    new Set(sortedAssignments.filter((a) => a.date > todayStr).map((a) => a.date)),
  ).slice(0, 2);
  const upcomingGroups = upcomingDates.map((d) => ({
    date: d,
    names: sortedAssignments
      .filter((a) => a.date === d)
      .map((a) => resolveMemberName(a.memberId, a.memberName)),
  }));

  return (
    <div className="space-y-8">
      {/* Today's & Upcoming Bazaar Duty Strip (highlighted when assigned to current user) */}
      {(todaysDuties.length > 0 || upcomingGroups.length > 0) && (
        <section
          className={`rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-3 border ${
            isMyBazaarToday
              ? 'bg-teal-50/80 dark:bg-teal-950/35 border-teal-300 dark:border-teal-800'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              {isMyBazaarToday ? (
                <span>
                  <strong className="font-semibold text-teal-900 dark:text-teal-200">
                    Today is your bazaar turn ({todayStr}) · আজ আপনার বাজারের দিন
                  </strong>
                  <span className="ml-2 text-xs text-teal-800 dark:text-teal-300">
                    Session #{myTodaysDuties[0].turnNumber}
                    {todaysDuties.length > myTodaysDuties.length
                      ? ` · Paired with ${todaysDuties
                          .filter((d) => !myTodaysDuties.includes(d))
                          .map((d) => resolveMemberName(d.memberId, d.memberName))
                          .join(', ')}`
                      : ''}
                  </span>
                </span>
              ) : todaysDuties.length > 0 ? (
                <span>
                  <span className="text-slate-600 dark:text-slate-300">
                    Today&apos;s Bazaar ({todayStr}):{' '}
                  </span>
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    {todaysDuties.map((d) => resolveMemberName(d.memberId, d.memberName)).join(', ')}
                  </strong>
                </span>
              ) : (
                <span className="text-slate-600 dark:text-slate-300">Upcoming Bazaar Duties:</span>
              )}
            </div>
            {upcomingGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                {upcomingGroups.map((g) => (
                  <span key={g.date}>
                    <span className="font-mono">{g.date}</span>: {g.names.join(', ')}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {isMyBazaarToday && !isLocked && (
              <button
                type="button"
                onClick={onOpenAddBazaar}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Submit Today&apos;s Bazaar
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('bazaar')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              View Schedule
            </button>
          </div>
        </section>
      )}

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.totalBazaar}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('bazaar')}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              View Table →
            </button>
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(calc.totalBazaarApproved, mess.currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {calc.totalBazaarFlagged > 0
              ? `${formatCurrency(calc.totalBazaarFlagged, mess.currency)} flagged`
              : 'Approved bazaar pool'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.weightedMeals}
          </p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {calc.totalWeightedMeals.toFixed(2)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {calc.totalRawMeals} plates · {calc.activeMemberCount} active members
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.mealRate}
          </p>
          <p className="font-mono text-2xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
            {formatCurrency(calc.weightedMealRate, mess.currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Per 1.00 meal weight
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.fixedBills}
            </p>
            <button
              type="button"
              onClick={onOpenFixedBills}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Manage →
            </button>
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatCurrency(calc.totalFixedBills, mess.currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {calc.unpaidFixedBillsTotal > 0 && calc.collectedNextMonthFixedBillsTotal > 0
              ? `${formatCurrency(calc.unpaidFixedBillsTotal, mess.currency)} to be paid · ${formatCurrency(calc.collectedNextMonthFixedBillsTotal, mess.currency)} for next month`
              : calc.unpaidFixedBillsTotal > 0
                ? `${formatCurrency(calc.unpaidFixedBillsTotal, mess.currency)} to be paid in Settlement`
                : calc.collectedNextMonthFixedBillsTotal > 0
                  ? `${formatCurrency(calc.collectedNextMonthFixedBillsTotal, mess.currency)} collected for next month`
                  : calc.hasCustomFixedSplits && calc.hasCustomFixedExemptions
                    ? 'Custom shares & exemptions'
                    : calc.hasCustomFixedSplits
                      ? 'Custom per-member shares'
                      : calc.hasCustomFixedExemptions
                        ? 'Custom exemptions active'
                        : `${formatCurrency(calc.fixedSharePerMember, mess.currency)} per member`}
          </p>
        </div>
      </section>

      {/* Personal Status Strip + Empty State */}
      {isEmpty ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-teal-700 dark:text-teal-400">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              No entries yet for {month?.monthId}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Start by submitting your own bazaar items or selecting today&apos;s weighted meals.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {!isLocked && (
              <>
                <button
                  type="button"
                  onClick={onOpenAddBazaar}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Submit My First Bazaar
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('meals')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Log Today&apos;s Meals
                </button>
              </>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {mySummary && (
              <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Your Monthly Position · আপনার হিসাব
                    </p>
                    <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                      {mySummary.member.displayName}
                    </h2>
                  </div>
                  <div className="text-right">
                    <p
                      className={`font-mono text-xl font-bold tabular-nums ${
                        mySummary.netBalance > 0.5
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : mySummary.netBalance < -0.5
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {mySummary.netBalance > 0.5
                        ? `+${formatCurrency(mySummary.netBalance, mess.currency)}`
                        : mySummary.netBalance < -0.5
                          ? `-${formatCurrency(Math.abs(mySummary.netBalance), mess.currency)}`
                          : formatCurrency(0, mess.currency)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {mySummary.netBalance > 0.5
                        ? t.getsBack
                        : mySummary.netBalance < -0.5
                          ? t.needsToPay
                          : t.settled}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Weighted Meals</p>
                    <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {mySummary.weightedMeals.toFixed(2)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">You Spent</p>
                    <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {formatCurrency(mySummary.totalContributed, mess.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Your Total Bill</p>
                    <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {formatCurrency(mySummary.totalBill, mess.currency)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('meals')}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Log Today&apos;s Meal
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('settlement')}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    View Settlement
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </section>
            )}

            <section
              className={`${
                mySummary ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4`}
            >
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Live Cost Per Dish · প্রতি মিলের বর্তমান দাম
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Calculated automatically from meal weight × base meal rate
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {mess.mealTypes.map((mt) => (
                  <div
                    key={mt.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {formatMealTypeLabel(mt, mess.language)}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {mt.weight}×
                      </span>
                    </div>
                    <p className="font-mono text-base font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                      {formatCurrency(calc.weightedMealRate * mt.weight, mess.currency)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
