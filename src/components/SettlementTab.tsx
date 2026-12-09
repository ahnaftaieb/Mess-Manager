import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Check, Copy, Download, Lock, Printer, Save, Unlock } from 'lucide-react';
import {
  MessConfig,
  MessMember,
  MonthCalculationResult,
  MonthCycle,
  UNPAID_FIXED_BILL_ID,
} from '../types';
import { formatMonthlySummaryText } from '../lib/calculations';
import { downloadCsv } from '../lib/csvExport';
import { COPY, formatCurrency, formatMonthLabel } from '../lib/i18n';
import { saveMonthCarryForwardAndNotes, toggleMonthLock } from '../lib/messService';

interface SettlementTabProps {
  mess: MessConfig;
  month: MonthCycle | null;
  currentMember: MessMember | undefined;
  isManager: boolean;
  calc: MonthCalculationResult;
  actor: User;
}

export const SettlementTab: React.FC<SettlementTabProps> = ({
  mess,
  month,
  currentMember,
  isManager,
  calc,
  actor,
}) => {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const [carryInput, setCarryInput] = useState(
    String(month?.openingCarryForward ?? 0),
  );
  const [notesInput, setNotesInput] = useState(month?.notes || '');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSaved, setMetaSaved] = useState(false);

  useEffect(() => {
    setCarryInput(String(month?.openingCarryForward ?? 0));
    setNotesInput(month?.notes || '');
  }, [mess.id, month?.monthId, month?.openingCarryForward, month?.notes]);

  const t = COPY[mess.language];
  const isLocked = month?.status === 'locked';
  const actorName = currentMember?.displayName || actor.displayName || 'Manager';

  const handleCopySummary = async () => {
    if (!month) return;
    const text = formatMonthlySummaryText(mess, month.monthId, calc, month);
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleToggleLock = async () => {
    if (!month || !isManager) return;
    setBusy(true);
    try {
      await toggleMonthLock({
        messId: mess.id,
        monthId: month.monthId,
        nextStatus: isLocked ? 'open' : 'locked',
        actor,
        actorName,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || !isManager || isLocked) return;
    setSavingMeta(true);
    try {
      await saveMonthCarryForwardAndNotes({
        messId: mess.id,
        monthId: month.monthId,
        openingCarryForward: Number(carryInput) || 0,
        notes: notesInput,
        actor,
        actorName,
      });
      setMetaSaved(true);
      setTimeout(() => setMetaSaved(false), 2000);
    } finally {
      setSavingMeta(false);
    }
  };

  const showBillsPaidColumn =
    calc.paidByMemberFixedBillsTotal > 0 || calc.totalSharedItemsApproved > 0;

  const handleExportCsv = () => {
    const headers = [
      'Member',
      'Weighted Meals',
      'Meal Cost',
      ...calc.fixedBills.map((b) => b.title.split('·')[0].trim()),
      'Fixed Total',
      ...(calc.totalSharedItemsApproved > 0 ? ['Shared Items'] : []),
      'Total Bill',
      'Bazaar Paid',
      'Deposits Paid',
      ...(showBillsPaidColumn ? ['Bills Paid'] : []),
      'Total Paid',
      'Net Balance',
      'Status',
    ];
    const rows = calc.memberSummaries.map((s) => {
      const status =
        s.netBalance > 0.5 ? 'Gets Back' : s.netBalance < -0.5 ? 'Needs to Pay' : 'Settled';
      return [
        s.member.displayName,
        s.weightedMeals.toFixed(2),
        s.mealCost.toFixed(2),
        ...calc.fixedBills.map((b) => (s.fixedBillBreakdown[b.id] || 0).toFixed(2)),
        s.fixedShare.toFixed(2),
        ...(calc.totalSharedItemsApproved > 0 ? [s.sharedItemsShare.toFixed(2)] : []),
        s.totalBill.toFixed(2),
        s.bazaarSpent.toFixed(2),
        s.depositsPaid.toFixed(2),
        ...(showBillsPaidColumn ? [(s.fixedPaid + s.sharedItemsPaid).toFixed(2)] : []),
        s.totalContributed.toFixed(2),
        s.netBalance.toFixed(2),
        status,
      ];
    });
    const safeMess = mess.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    downloadCsv(`${safeMess}_${month?.monthId || 'settlement'}_statement.csv`, headers, rows);
  };

  const totalMemberPaid = calc.memberSummaries.reduce((sum, s) => sum + s.totalContributed, 0);
  const totalMemberBillsPaid = calc.memberSummaries.reduce(
    (sum, s) => sum + s.fixedPaid + s.sharedItemsPaid,
    0,
  );
  const totalMemberBill = calc.memberSummaries.reduce((sum, s) => sum + s.totalBill, 0);
  const totalNet = calc.memberSummaries.reduce((sum, s) => sum + s.netBalance, 0);

  return (
    <div className="space-y-6">
      {/* Month Lock & Export Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 print:border-0 print:p-0 print:pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-200 print:inline hidden">
              {mess.name} ·
            </span>
            <span>{month ? formatMonthLabel(month.monthId) : ''}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                isLocked
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-teal-700 dark:text-teal-400'
              }
            >
              {isLocked ? 'Locked & Finalized' : 'Open Cycle (Live)'}
            </span>
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.settlementTitle}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied for WhatsApp' : 'Copy WhatsApp Summary'}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {t.exportCsv}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            {t.printPdf}
          </button>

          {isManager && month && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleToggleLock()}
              className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                isLocked
                  ? 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800'
              }`}
            >
              {isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              {isLocked ? 'Reopen Month' : 'Lock Month'}
            </button>
          )}
        </div>
      </section>

      {/* Opening Carry-Forward & Month Notes */}
      {(isManager ||
        Math.abs(month?.openingCarryForward || 0) > 0.01 ||
        Boolean(month?.notes?.trim())) && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Opening Carry-Forward &amp; Month Notes
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Track cash carried from last month and record month-end handoff notes (included in WhatsApp summary)
              </p>
            </div>
            {metaSaved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5" />
                Saved
              </span>
            )}
          </div>

          {isManager && !isLocked ? (
            <form onSubmit={handleSaveMeta} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Opening Cash ({mess.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={carryInput}
                  onChange={(e) => setCarryInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="md:col-span-7">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Month Notes (visible to all members)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="e.g., Carried 500 taka cash from last month; gas bill paid mid-month."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div className="md:col-span-2 print:hidden">
                <button
                  type="submit"
                  disabled={savingMeta}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingMeta ? 'Saving...' : 'Save Note'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
              {Math.abs(month?.openingCarryForward || 0) > 0.01 && (
                <span>
                  Opening Carry-Forward:{' '}
                  <strong className="font-mono">
                    {formatCurrency(month?.openingCarryForward || 0, mess.currency)}
                  </strong>
                </span>
              )}
              {month?.notes?.trim() && (
                <span className="text-slate-600 dark:text-slate-300">{month.notes}</span>
              )}
            </div>
          )}
        </section>
      )}

      {/* Complete Final Output Table with Separate Columns for Each Fixed Expense & Paid Breakdown */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print:border-slate-300">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.finalStatement}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Weighted Meal Rate: {formatCurrency(calc.weightedMealRate, mess.currency)} / 1.00 unit ·{' '}
            {calc.totalFixedBills > 0
              ? `Fixed Bills: ${formatCurrency(calc.totalFixedBills, mess.currency)} (${
                  calc.unpaidFixedBillsTotal > 0
                    ? `${formatCurrency(calc.unpaidFixedBillsTotal, mess.currency)} to be paid`
                    : 'all covered'
                })`
              : 'No fixed bills added'}
            {calc.totalSharedItemsApproved > 0
              ? ` · Shared Items: ${formatCurrency(calc.sharedItemsSharePerMember, mess.currency)} / member`
              : ''}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-5 whitespace-nowrap print:static print:border-r-0 print:shadow-none">
                  {t.member}
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Meals (Wt)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Meal Cost</th>
                {calc.fixedBills.map((bill) => {
                  const shortTitle = bill.title.split('·')[0].trim();
                  const isUnpaid =
                    !bill.paidByMemberId || bill.paidByMemberId === UNPAID_FIXED_BILL_ID;
                  return (
                    <th key={bill.id} className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-medium text-slate-700 dark:text-slate-200">
                        {shortTitle}
                      </div>
                      <div className="text-[10px] font-normal text-slate-400">
                        {isUnpaid ? 'To Be Paid' : `Paid: ${bill.paidByName}`}
                      </div>
                    </th>
                  );
                })}
                <th className="py-3 px-3 text-right whitespace-nowrap">Fixed Total</th>
                {calc.totalSharedItemsApproved > 0 && (
                  <th className="py-3 px-3 text-right whitespace-nowrap">Shared Items</th>
                )}
                <th className="py-3 px-3 text-right whitespace-nowrap">{t.totalBill}</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Bazaar</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Deposits</th>
                {showBillsPaidColumn && (
                  <th className="py-3 px-3 text-right whitespace-nowrap">Bills Paid</th>
                )}
                <th className="py-3 px-3 text-right whitespace-nowrap">{t.totalPaid}</th>
                <th className="py-3 px-5 text-right whitespace-nowrap">{t.finalOutput}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {calc.memberSummaries.map((s) => (
                <tr key={s.member.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap print:static print:border-r-0 print:shadow-none">
                    {s.member.displayName}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {s.weightedMeals.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatCurrency(s.mealCost, mess.currency)}
                  </td>
                  {calc.fixedBills.map((bill) => {
                    const share = s.fixedBillBreakdown[bill.id] || 0;
                    return (
                      <td
                        key={bill.id}
                        className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap"
                      >
                        {share > 0 ? formatCurrency(share, mess.currency) : '—'}
                      </td>
                    );
                  })}
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {formatCurrency(s.fixedShare, mess.currency)}
                  </td>
                  {calc.totalSharedItemsApproved > 0 && (
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatCurrency(s.sharedItemsShare, mess.currency)}
                    </td>
                  )}
                  <td className="py-3.5 px-3 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {formatCurrency(s.totalBill, mess.currency)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {s.bazaarSpent > 0 ? formatCurrency(s.bazaarSpent, mess.currency) : '—'}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {s.depositsPaid > 0 ? formatCurrency(s.depositsPaid, mess.currency) : '—'}
                  </td>
                  {showBillsPaidColumn && (
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {s.fixedPaid + s.sharedItemsPaid > 0
                        ? formatCurrency(s.fixedPaid + s.sharedItemsPaid, mess.currency)
                        : '—'}
                    </td>
                  )}
                  <td className="py-3.5 px-3 text-right font-mono font-medium tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {formatCurrency(s.totalContributed, mess.currency)}
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                    {s.netBalance > 0.5 ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        +{formatCurrency(s.netBalance, mess.currency)} · {t.getsBack}
                      </span>
                    ) : s.netBalance < -0.5 ? (
                      <span className="text-rose-600 dark:text-rose-400">
                        -{formatCurrency(Math.abs(s.netBalance), mess.currency)} · {t.needsToPay}
                      </span>
                    ) : (
                      <span className="text-slate-500">{t.settled}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/60 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <td className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-5 whitespace-nowrap print:static print:border-r-0 print:shadow-none">
                  Total
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {calc.totalWeightedMeals.toFixed(2)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(calc.totalBazaarApproved, mess.currency)}
                </td>
                {calc.fixedBills.map((bill) => (
                  <td
                    key={bill.id}
                    className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap"
                  >
                    {formatCurrency(bill.amount, mess.currency)}
                  </td>
                ))}
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(calc.totalFixedBills, mess.currency)}
                </td>
                {calc.totalSharedItemsApproved > 0 && (
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatCurrency(calc.totalSharedItemsApproved, mess.currency)}
                  </td>
                )}
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(totalMemberBill, mess.currency)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(calc.totalBazaarApproved, mess.currency)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(calc.totalDeposits, mess.currency)}
                </td>
                {showBillsPaidColumn && (
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatCurrency(totalMemberBillsPaid, mess.currency)}
                  </td>
                )}
                <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(totalMemberPaid, mess.currency)}
                </td>
                <td className="py-3 px-5 text-right font-mono tabular-nums whitespace-nowrap">
                  {totalNet < -0.5
                    ? `-${formatCurrency(Math.abs(totalNet), mess.currency)} due`
                    : totalNet > 0.5
                      ? `+${formatCurrency(totalNet, mess.currency)} pool`
                      : 'Balanced'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
};
