import {
  BazaarEntry,
  DepositEntry,
  FixedBill,
  MealLog,
  MealType,
  MemberSettlementSummary,
  MessConfig,
  MessMember,
  MonthCalculationResult,
  MonthCycle,
  NEXT_MONTH_FIXED_BILL_ID,
  SharedMessItem,
  UNPAID_FIXED_BILL_ID,
} from '../types';
import { formatCurrency, formatMealTypeLabel, formatMonthLabel } from './i18n';

export function getMealWeightMap(mealTypes: MealType[]): Record<string, MealType> {
  const map: Record<string, MealType> = {};
  for (const mt of mealTypes) {
    map[mt.id] = mt;
  }
  return map;
}

export function calculateLogWeights(
  log: Pick<MealLog, 'lunchTypeId' | 'lunchQty' | 'dinnerTypeId' | 'dinnerQty'>,
  weightMap: Record<string, MealType>,
): { rawCount: number; weightedTotal: number; lunchWeight: number; dinnerWeight: number } {
  const lunchType = log.lunchTypeId ? weightMap[log.lunchTypeId] : undefined;
  const dinnerType = log.dinnerTypeId ? weightMap[log.dinnerTypeId] : undefined;

  const lunchWeight = log.lunchQty > 0 && lunchType ? log.lunchQty * lunchType.weight : 0;
  const dinnerWeight = log.dinnerQty > 0 && dinnerType ? log.dinnerQty * dinnerType.weight : 0;

  const rawCount = (log.lunchQty || 0) + (log.dinnerQty || 0);
  const weightedTotal = lunchWeight + dinnerWeight;

  return { rawCount, weightedTotal, lunchWeight, dinnerWeight };
}

export function calculateMonthSettlement(params: {
  members: MessMember[];
  mealTypes: MealType[];
  bazaarEntries: BazaarEntry[];
  mealLogs: MealLog[];
  fixedBills: FixedBill[];
  sharedItems?: SharedMessItem[];
  deposits: DepositEntry[];
  monthId?: string;
}): MonthCalculationResult {
  const {
    members,
    mealTypes,
    bazaarEntries,
    mealLogs,
    fixedBills,
    sharedItems = [],
    deposits,
    monthId,
  } = params;
  const weightMap = getMealWeightMap(mealTypes);

  let totalBazaarApproved = 0;
  let totalBazaarFlagged = 0;

  const bazaarByMember: Record<string, { spent: number; count: number }> = {};
  for (const entry of bazaarEntries) {
    if (entry.status === 'flagged') {
      totalBazaarFlagged += entry.amount;
      continue;
    }
    totalBazaarApproved += entry.amount;
    if (!bazaarByMember[entry.memberId]) {
      bazaarByMember[entry.memberId] = { spent: 0, count: 0 };
    }
    bazaarByMember[entry.memberId].spent += entry.amount;
    bazaarByMember[entry.memberId].count += 1;
  }

  let totalSharedItemsApproved = 0;
  let totalSharedItemsFlagged = 0;
  const sharedItemsPaidByMember: Record<string, number> = {};
  for (const item of sharedItems) {
    if (item.status === 'flagged') {
      totalSharedItemsFlagged += item.amount;
      continue;
    }
    totalSharedItemsApproved += item.amount;
    sharedItemsPaidByMember[item.memberId] =
      (sharedItemsPaidByMember[item.memberId] || 0) + item.amount;
  }

  const activeMembers = members.filter((m) => m.active);
  const activeMemberCount = activeMembers.length;
  const fixedPayingMembers = activeMembers.filter((m) => !m.exemptFromFixedBills);

  let totalFixedBills = 0;
  let unpaidFixedBillsTotal = 0;
  let collectedNextMonthFixedBillsTotal = 0;
  let paidByMemberFixedBillsTotal = 0;
  const fixedPaidByMember: Record<string, number> = {};
  const fixedShareByMember: Record<string, number> = {};
  const fixedBreakdownByMember: Record<string, Record<string, number>> = {};
  let hasCustomFixedExemptions = activeMembers.some((m) => Boolean(m.exemptFromFixedBills));
  let hasCustomFixedSplits = false;
  const memberById = new Map<string, MessMember>(members.map((m) => [m.id, m]));

  const recordMemberBillShare = (memberId: string, billId: string, share: number) => {
    fixedShareByMember[memberId] = (fixedShareByMember[memberId] || 0) + share;
    if (!fixedBreakdownByMember[memberId]) {
      fixedBreakdownByMember[memberId] = {};
    }
    fixedBreakdownByMember[memberId][billId] =
      (fixedBreakdownByMember[memberId][billId] || 0) + share;
  };

  for (const bill of fixedBills) {
    totalFixedBills += bill.amount;
    const isNextMonthCollection = bill.paidByMemberId === NEXT_MONTH_FIXED_BILL_ID;
    const isPaidBySpecificMember =
      Boolean(bill.paidByMemberId) &&
      bill.paidByMemberId !== UNPAID_FIXED_BILL_ID &&
      !isNextMonthCollection &&
      memberById.has(bill.paidByMemberId);

    if (isPaidBySpecificMember) {
      paidByMemberFixedBillsTotal += bill.amount;
      fixedPaidByMember[bill.paidByMemberId] =
        (fixedPaidByMember[bill.paidByMemberId] || 0) + bill.amount;
    } else if (isNextMonthCollection) {
      collectedNextMonthFixedBillsTotal += bill.amount;
    } else {
      unpaidFixedBillsTotal += bill.amount;
    }

    const excludedSet = new Set(bill.excludedMemberIds || []);
    if (excludedSet.size > 0) {
      hasCustomFixedExemptions = true;
    }

    if (bill.splitMode === 'custom' && bill.customShares && bill.customShares.length > 0) {
      hasCustomFixedSplits = true;
      let eligibleShares = bill.customShares.filter((s) => {
        const member = memberById.get(s.memberId);
        return (
          member &&
          !member.exemptFromFixedBills &&
          !excludedSet.has(s.memberId) &&
          s.amount > 0
        );
      });
      if (eligibleShares.length === 0) {
        eligibleShares = bill.customShares.filter(
          (s) => memberById.has(s.memberId) && s.amount > 0,
        );
      }

      const customSum = eligibleShares.reduce((sum, s) => sum + s.amount, 0);
      if (customSum > 0) {
        const scale = Math.abs(customSum - bill.amount) < 0.01 ? 1 : bill.amount / customSum;
        for (const share of eligibleShares) {
          recordMemberBillShare(share.memberId, bill.id, share.amount * scale);
        }
        continue;
      }
    }

    let sharers = fixedPayingMembers.filter((m) => !excludedSet.has(m.id));
    if (sharers.length === 0) {
      sharers = activeMembers.filter((m) => !excludedSet.has(m.id));
    }
    if (sharers.length === 0) {
      sharers = fixedPayingMembers.length > 0 ? fixedPayingMembers : activeMembers;
    }

    if (sharers.length > 0) {
      const share = bill.amount / sharers.length;
      for (const sharer of sharers) {
        recordMemberBillShare(sharer.id, bill.id, share);
      }
    }
  }

  let totalDeposits = 0;
  const depositsByMember: Record<string, number> = {};
  for (const dep of deposits) {
    totalDeposits += dep.amount;
    depositsByMember[dep.memberId] = (depositsByMember[dep.memberId] || 0) + dep.amount;
  }

  const mealsByMember: Record<
    string,
    {
      raw: number;
      weighted: number;
    }
  > = {};

  let totalWeightedMeals = 0;
  let totalRawMeals = 0;

  for (const log of mealLogs) {
    if (!memberById.has(log.memberId)) continue;
    if (monthId && !log.date.startsWith(`${monthId}-`)) continue;
    if (!mealsByMember[log.memberId]) {
      mealsByMember[log.memberId] = { raw: 0, weighted: 0 };
    }
    const calc = calculateLogWeights(log, weightMap);
    mealsByMember[log.memberId].raw += calc.rawCount;
    mealsByMember[log.memberId].weighted += calc.weightedTotal;
    totalWeightedMeals += calc.weightedTotal;
    totalRawMeals += calc.rawCount;
  }

  const weightedMealRate = totalWeightedMeals > 0 ? totalBazaarApproved / totalWeightedMeals : 0;
  const fixedBasisCount =
    fixedPayingMembers.length > 0 ? fixedPayingMembers.length : activeMemberCount;
  const fixedSharePerMember = fixedBasisCount > 0 ? totalFixedBills / fixedBasisCount : 0;
  const sharedItemsSharePerMember =
    activeMemberCount > 0 ? totalSharedItemsApproved / activeMemberCount : 0;

  const memberSummaries: MemberSettlementSummary[] = members.map((member) => {
    const mealData = mealsByMember[member.id] || { raw: 0, weighted: 0 };
    const bazaarData = bazaarByMember[member.id] || { spent: 0, count: 0 };
    const fixedPaid = fixedPaidByMember[member.id] || 0;
    const sharedItemsPaid = sharedItemsPaidByMember[member.id] || 0;
    const depositsPaid = depositsByMember[member.id] || 0;

    const mealCost = mealData.weighted * weightedMealRate;
    const fixedShare = fixedShareByMember[member.id] || 0;
    const fixedBillBreakdown = fixedBreakdownByMember[member.id] || {};
    const sharedItemsShare = member.active ? sharedItemsSharePerMember : 0;
    const totalBill = mealCost + fixedShare + sharedItemsShare;
    const totalContributed = bazaarData.spent + fixedPaid + sharedItemsPaid + depositsPaid;
    const netBalance = totalContributed - totalBill;

    return {
      member,
      mealCountRaw: mealData.raw,
      weightedMeals: mealData.weighted,
      bazaarSpent: bazaarData.spent,
      bazaarCount: bazaarData.count,
      fixedPaid,
      sharedItemsPaid,
      depositsPaid,
      totalContributed,
      mealCost,
      fixedShare,
      fixedBillBreakdown,
      sharedItemsShare,
      totalBill,
      netBalance,
    };
  });

  return {
    totalBazaarApproved,
    totalBazaarFlagged,
    totalWeightedMeals,
    totalRawMeals,
    weightedMealRate,
    fixedBills,
    totalFixedBills,
    unpaidFixedBillsTotal,
    collectedNextMonthFixedBillsTotal,
    paidByMemberFixedBillsTotal,
    fixedSharePerMember,
    hasCustomFixedExemptions,
    hasCustomFixedSplits,
    totalSharedItemsApproved,
    totalSharedItemsFlagged,
    sharedItemsSharePerMember,
    totalDeposits,
    activeMemberCount,
    memberSummaries,
  };
}



export function formatMonthlySummaryText(
  mess: MessConfig,
  monthId: string,
  calc: MonthCalculationResult,
  month?: MonthCycle | null,
): string {
  const c = mess.currency;
  const lines: string[] = [
    `*${mess.name} — ${formatMonthLabel(monthId)}*`,
    `--------------------------------`,
    `Total Bazaar: ${formatCurrency(calc.totalBazaarApproved, c)}`,
    `Total Weighted Meals: ${calc.totalWeightedMeals.toFixed(2)}`,
    `Base Meal Rate (1.0): ${formatCurrency(calc.weightedMealRate, c)}`,
  ];

  if (month && Math.abs(month.openingCarryForward || 0) > 0.01) {
    lines.push(`Opening Carry-Forward: ${formatCurrency(month.openingCarryForward, c)}`);
  }
  if (month?.notes?.trim()) {
    lines.push(`Notes: ${month.notes.trim()}`);
  }

  if (calc.totalFixedBills > 0) {
    lines.push(
      calc.hasCustomFixedSplits || calc.hasCustomFixedExemptions
        ? `Fixed Bills: ${formatCurrency(calc.totalFixedBills, c)} (custom per-member shares / exemptions applied)`
        : `Fixed Bills: ${formatCurrency(calc.totalFixedBills, c)} (${formatCurrency(calc.fixedSharePerMember, c)}/member)`,
    );
    for (const bill of calc.fixedBills) {
      const statusLabel =
        !bill.paidByMemberId || bill.paidByMemberId === UNPAID_FIXED_BILL_ID
          ? 'To Be Paid'
          : bill.paidByMemberId === NEXT_MONTH_FIXED_BILL_ID
            ? 'Collected for Next Month'
            : `Paid by ${bill.paidByName}`;
      lines.push(`  • ${bill.title}: ${formatCurrency(bill.amount, c)} (${statusLabel})`);
    }
  }

  if (calc.totalSharedItemsApproved > 0) {
    lines.push(
      `Shared Mess Items: ${formatCurrency(calc.totalSharedItemsApproved, c)} (${formatCurrency(calc.sharedItemsSharePerMember, c)}/member)`,
    );
  }

  lines.push('', '*Dish Rates:*');
  for (const mt of mess.mealTypes) {
    lines.push(
      `- ${formatMealTypeLabel(mt, mess.language)} (${mt.weight}x): ${formatCurrency(calc.weightedMealRate * mt.weight, c)}`,
    );
  }

  lines.push('', '*Member Summary:*');
  for (const s of calc.memberSummaries) {
    const tag =
      s.netBalance > 0.5
        ? `+${formatCurrency(s.netBalance, c)} (Gets Back)`
        : s.netBalance < -0.5
          ? `-${formatCurrency(Math.abs(s.netBalance), c)} (Pays)`
          : 'Settled';
    const billParts = calc.fixedBills
      .map((b) => {
        const amt = s.fixedBillBreakdown[b.id] || 0;
        return amt > 0 ? `${b.title.split('·')[0].trim()}: ${formatCurrency(amt, c)}` : '';
      })
      .filter(Boolean)
      .join(', ');
    const extraPaid = s.fixedPaid + s.sharedItemsPaid;
    const paidDetail = `Bazaar ${formatCurrency(s.bazaarSpent, c)}${s.depositsPaid > 0 ? ` + Dep ${formatCurrency(s.depositsPaid, c)}` : ''}${extraPaid > 0 ? ` + Bills ${formatCurrency(extraPaid, c)}` : ''}`;
    lines.push(
      `- ${s.member.displayName}: ${s.weightedMeals.toFixed(2)} meals · Meal ${formatCurrency(s.mealCost, c)} · Fixed ${formatCurrency(s.fixedShare, c)}${billParts ? ` (${billParts})` : ''} · Shared ${formatCurrency(s.sharedItemsShare, c)} · Paid ${formatCurrency(s.totalContributed, c)} [${paidDetail}] · Bill ${formatCurrency(s.totalBill, c)} -> ${tag}`,
    );
  }

  return lines.join('\n');
}
