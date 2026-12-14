import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  Copy,
  Dices,
  Download,
  Edit2,
  Flag,
  History,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AuditLogEntry,
  BazaarCategory,
  BazaarEntry,
  BazaarSchedulePlan,
  DepositEntry,
  FixedBill,
  FixedBillCategory,
  FixedBillMemberShare,
  FixedBillSplitMode,
  MemberBazaarQuota,
  MessConfig,
  MessMember,
  MonthCycle,
  NEXT_MONTH_FIXED_BILL_ID,
  ScheduledBazaarSlot,
  SharedItemCategory,
  SharedMessItem,
  UNPAID_FIXED_BILL_ID,
} from '../types';
import {
  addDeposit,
  addFixedBill,
  addSharedItem,
  deleteBazaarEntry,
  deleteDeposit,
  deleteFixedBill,
  deleteSharedItem,
  fetchAuditLogs,
  loadPreviousOrDefaultFixedBills,
  saveBazaarSchedule,
  saveMonthBillsAsDefaults,
  toggleBazaarFlag,
  toggleSharedItemFlag,
  updateFixedBill,
  updateMemberProfile,
  updateSharedItem,
} from '../lib/messService';
import {
  generateRandomBazaarSchedule,
  getMonthDates,
  recomputeScheduleMetadata,
} from '../lib/scheduler';
import { downloadCsv } from '../lib/csvExport';
import { COPY, formatCurrency, getTodayDateStr } from '../lib/i18n';

interface BazaarTabProps {
  mess: MessConfig;
  month: MonthCycle | null;
  members: MessMember[];
  currentMember: MessMember | undefined;
  isManager: boolean;
  bazaarEntries: BazaarEntry[];
  sharedItems: SharedMessItem[];
  fixedBills: FixedBill[];
  deposits: DepositEntry[];
  bazaarSchedule: BazaarSchedulePlan | null;
  subTab: 'bazaar' | 'shared' | 'schedule' | 'bills' | 'audit';
  onSubTabChange: (tab: 'bazaar' | 'shared' | 'schedule' | 'bills' | 'audit') => void;
  actor: User;
  onOpenAddBazaar: () => void;
  onEditBazaar: (entry: BazaarEntry) => void;
}

export const BazaarTab: React.FC<BazaarTabProps> = ({
  mess,
  month,
  members,
  currentMember,
  isManager,
  bazaarEntries,
  sharedItems,
  fixedBills,
  deposits,
  bazaarSchedule,
  subTab,
  onSubTabChange,
  actor,
  onOpenAddBazaar,
  onEditBazaar,
}) => {
  const setSubTab = onSubTabChange;
  const [searchTerm, setSearchTerm] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'flagged' | 'unitemized'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | BazaarCategory>('all');
  const [expandedEntryIds, setExpandedEntryIds] = useState<Record<string, boolean>>({});

  // Fixed bill form & quick-copy state (Manager only)
  const [billTitle, setBillTitle] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billCategory, setBillCategory] = useState<FixedBillCategory>('rent');
  const [billPaidBy, setBillPaidBy] = useState<string>(UNPAID_FIXED_BILL_ID);
  const [newBillSplitMode, setNewBillSplitMode] = useState<FixedBillSplitMode>('equal');
  const [newBillCustomShares, setNewBillCustomShares] = useState<Record<string, string>>({});
  const [newBillExcludedIds, setNewBillExcludedIds] = useState<string[]>([]);
  const [copyingBills, setCopyingBills] = useState(false);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [billsFeedback, setBillsFeedback] = useState('');

  // Inline fixed bill editor (for amount, payer, custom shares, or per-bill member exemptions)
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [editBillTitle, setEditBillTitle] = useState('');
  const [editBillAmount, setEditBillAmount] = useState('');
  const [editBillCategory, setEditBillCategory] = useState<FixedBillCategory>('rent');
  const [editBillPaidBy, setEditBillPaidBy] = useState('');
  const [editBillSplitMode, setEditBillSplitMode] = useState<FixedBillSplitMode>('equal');
  const [editBillCustomShares, setEditBillCustomShares] = useState<Record<string, string>>({});
  const [editBillExcludedIds, setEditBillExcludedIds] = useState<string[]>([]);
  const [savingBillEdit, setSavingBillEdit] = useState(false);

  // Self-only Deposit form state (Logged-in user only)
  const [depAmount, setDepAmount] = useState('');
  const [depDate, setDepDate] = useState(getTodayDateStr());
  const [depNote, setDepNote] = useState('');

  // Self-only Shared Mess Items state (Room cleanser, pesticide, etc.)
  const [sharedTitle, setSharedTitle] = useState('');
  const [sharedAmount, setSharedAmount] = useState('');
  const [sharedDate, setSharedDate] = useState(getTodayDateStr());
  const [sharedCategory, setSharedCategory] = useState<SharedItemCategory>('cleaning');
  const [sharedNote, setSharedNote] = useState('');
  const [editingSharedItem, setEditingSharedItem] = useState<SharedMessItem | null>(null);
  const [savingShared, setSavingShared] = useState(false);

  // Inline flag reason state
  const [flaggingBazaarId, setFlaggingBazaarId] = useState<string | null>(null);
  const [flagBazaarReason, setFlagBazaarReason] = useState('');
  const [flagBazaarBusy, setFlagBazaarBusy] = useState(false);
  const [flagBazaarError, setFlagBazaarError] = useState('');

  const [flaggingSharedId, setFlaggingSharedId] = useState<string | null>(null);
  const [flagSharedReason, setFlagSharedReason] = useState('');
  const [flagSharedBusy, setFlagSharedBusy] = useState(false);
  const [flagSharedError, setFlagSharedError] = useState('');

  // Inline delete confirmation state (bazaar:<id>, shared:<id>, bill:<id>, deposit:<id>)
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  // Random Bazaar Scheduler state
  const activeMembers = useMemo(() => members.filter((m) => m.active), [members]);
  const [startDay, setStartDay] = useState(1);
  const [daysPerSessionInput, setDaysPerSessionInput] = useState('2');
  const [draftDaysPerTurn, setDraftDaysPerTurn] = useState<number | null>(null);
  const [draftAssignments, setDraftAssignments] = useState<ScheduledBazaarSlot[] | null>(null);
  const [draftQuotas, setDraftQuotas] = useState<MemberBazaarQuota[] | null>(null);
  const [draftMaxPeople, setDraftMaxPeople] = useState<number | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [swapIndexA, setSwapIndexA] = useState(0);
  const [swapIndexB, setSwapIndexB] = useState(1);
  const [swapFeedback, setSwapFeedback] = useState('');
  const [manualMemberId, setManualMemberId] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [manualDaysInput, setManualDaysInput] = useState('1');
  const [manualReplaceDate, setManualReplaceDate] = useState(true);
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleFeedback, setScheduleFeedback] = useState('');

  // Audit logs
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditCategory, setAuditCategory] = useState<
    'all' | 'bazaar' | 'shared' | 'bills' | 'schedule' | 'members'
  >('all');

  const t = COPY[mess.language];
  const isLocked = month?.status === 'locked';
  const actorName = currentMember?.displayName || actor.displayName || 'Member';
  const todayStr = getTodayDateStr();

  // Keep scheduler & date defaults synced when switching mess or month
  useEffect(() => {
    const mId = month?.monthId || todayStr.slice(0, 7);
    const defaultDate = todayStr.startsWith(mId) ? todayStr : `${mId}-01`;
    setDepDate(defaultDate);
    setSharedDate(defaultDate);
    setManualDate(defaultDate);
    setManualDaysInput('1');
    setDraftAssignments(null);
    setDraftQuotas(null);
    setDraftMaxPeople(null);
    setDraftDaysPerTurn(null);
    setDaysPerSessionInput(String(bazaarSchedule?.datesPerTurn || 2));
    setSwapIndexA(0);
    setSwapIndexB(1);
    setSwapFeedback('');
    setScheduleError('');
    setScheduleFeedback('');
    setFlaggingBazaarId(null);
    setFlaggingSharedId(null);
    setConfirmDeleteKey(null);
  }, [mess.id, month?.monthId, todayStr]);

  useEffect(() => {
    if (activeMembers.length === 0) {
      setManualMemberId('');
      return;
    }
    if (!activeMembers.some((m) => m.id === manualMemberId)) {
      setManualMemberId(activeMembers[0].id);
    }
  }, [activeMembers, manualMemberId]);

  useEffect(() => {
    if (bazaarSchedule?.datesPerTurn && !draftAssignments) {
      setDaysPerSessionInput(
        String(Math.max(1, Math.min(15, Math.round(bazaarSchedule.datesPerTurn)))),
      );
    }
  }, [bazaarSchedule?.datesPerTurn, draftAssignments]);

  const todaysMyDuties = useMemo(
    () =>
      (bazaarSchedule?.assignments || []).filter(
        (a) =>
          a.date === todayStr &&
          (a.memberId === actor.uid || (currentMember?.id && a.memberId === currentMember.id)),
      ),
    [bazaarSchedule?.assignments, currentMember?.id, actor.uid, todayStr],
  );

  useEffect(() => {
    if (subTab !== 'audit' || !month) return;
    let cancelled = false;
    setLoadingAudit(true);
    void fetchAuditLogs(mess.id, month.monthId)
      .then((logs) => {
        if (!cancelled) {
          setAuditLogs(logs as unknown as AuditLogEntry[]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAudit(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, mess.id, month]);

  const fullMonthDates = useMemo(
    () => (month ? getMonthDates(month.monthId, 1) : []),
    [month],
  );
  const monthDatesCount = useMemo(
    () => (month ? getMonthDates(month.monthId, startDay).length : 30),
    [month, startDay],
  );

  const parsedDaysPerSession = Math.max(
    1,
    Math.min(15, Math.round(Number(daysPerSessionInput) || 2)),
  );
  const effectiveDaysPerSession =
    draftDaysPerTurn ?? bazaarSchedule?.datesPerTurn ?? parsedDaysPerSession;
  const displayedAssignments = draftAssignments ?? bazaarSchedule?.assignments ?? [];

  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.displayName])),
    [members],
  );
  const resolveMemberName = (memberId: string, fallback: string) =>
    memberNameById.get(memberId) || fallback;

  const scheduleMemberStats = useMemo(() => {
    const daysMap = new Map<string, number>();
    const turnsMap = new Map<string, Set<number>>();
    for (const slot of displayedAssignments) {
      daysMap.set(slot.memberId, (daysMap.get(slot.memberId) || 0) + 1);
      const set = turnsMap.get(slot.memberId) || new Set<number>();
      set.add(slot.turnNumber);
      turnsMap.set(slot.memberId, set);
    }
    return activeMembers.map((m) => {
      const days = daysMap.get(m.id) || 0;
      const sessions = turnsMap.get(m.id)?.size || 0;
      return {
        memberId: m.id,
        memberName: m.displayName,
        sessions,
        days,
      };
    });
  }, [activeMembers, displayedAssignments]);

  const bazaarDashboard = useMemo(() => {
    let totalApproved = 0;
    let totalFlagged = 0;
    let approvedCount = 0;
    let flaggedCount = 0;
    let itemizedCount = 0;
    let quickTotalCount = 0;

    const scheduledMap = new Map<string, number>();
    for (const q of bazaarSchedule?.quotas || []) {
      scheduledMap.set(q.memberId, q.bazaarCount);
    }

    const byMember = new Map<
      string,
      {
        memberId: string;
        memberName: string;
        isSelf: boolean;
        approvedCount: number;
        flaggedCount: number;
        approvedTotal: number;
        flaggedTotal: number;
        itemizedCount: number;
        quickCount: number;
        latestDate: string;
        scheduledTrips: number | null;
      }
    >();

    for (const m of members) {
      if (!m.active && !bazaarEntries.some((e) => e.memberId === m.id)) continue;
      byMember.set(m.id, {
        memberId: m.id,
        memberName: m.displayName,
        isSelf: m.uid === actor.uid || m.id === actor.uid,
        approvedCount: 0,
        flaggedCount: 0,
        approvedTotal: 0,
        flaggedTotal: 0,
        itemizedCount: 0,
        quickCount: 0,
        latestDate: '',
        scheduledTrips: scheduledMap.has(m.id) ? (scheduledMap.get(m.id) ?? null) : null,
      });
    }

    for (const entry of bazaarEntries) {
      const hasItems = Boolean(entry.items && entry.items.length > 0);
      if (hasItems) itemizedCount += 1;
      else quickTotalCount += 1;

      const existing = byMember.get(entry.memberId) || {
        memberId: entry.memberId,
        memberName: resolveMemberName(entry.memberId, entry.memberName),
        isSelf: entry.memberId === actor.uid,
        approvedCount: 0,
        flaggedCount: 0,
        approvedTotal: 0,
        flaggedTotal: 0,
        itemizedCount: 0,
        quickCount: 0,
        latestDate: '',
        scheduledTrips: scheduledMap.has(entry.memberId)
          ? (scheduledMap.get(entry.memberId) ?? null)
          : null,
      };

      if (hasItems) existing.itemizedCount += 1;
      else existing.quickCount += 1;

      if (!existing.latestDate || entry.date > existing.latestDate) {
        existing.latestDate = entry.date;
      }

      if (entry.status === 'flagged') {
        totalFlagged += entry.amount;
        flaggedCount += 1;
        existing.flaggedCount += 1;
        existing.flaggedTotal += entry.amount;
      } else {
        totalApproved += entry.amount;
        approvedCount += 1;
        existing.approvedCount += 1;
        existing.approvedTotal += entry.amount;
      }

      byMember.set(entry.memberId, existing);
    }

    const memberStats = Array.from(byMember.values())
      .map((row) => ({
        ...row,
        sharePct: totalApproved > 0 ? (row.approvedTotal / totalApproved) * 100 : 0,
        avgPerTrip: row.approvedCount > 0 ? row.approvedTotal / row.approvedCount : 0,
      }))
      .sort((a, b) => b.approvedTotal - a.approvedTotal || a.memberName.localeCompare(b.memberName));

    return {
      totalApproved,
      totalFlagged,
      approvedCount,
      flaggedCount,
      itemizedCount,
      quickTotalCount,
      avgPerTrip: approvedCount > 0 ? totalApproved / approvedCount : 0,
      memberStats,
    };
  }, [actor.uid, bazaarEntries, bazaarSchedule?.quotas, members, memberNameById]);

  const filteredBazaar = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return bazaarEntries.filter((entry) => {
      if (memberFilter !== 'all' && entry.memberId !== memberFilter) return false;
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (statusFilter === 'approved' && entry.status === 'flagged') return false;
      if (statusFilter === 'flagged' && entry.status !== 'flagged') return false;
      if (statusFilter === 'unitemized' && entry.items && entry.items.length > 0) return false;
      if (!q) return true;
      const itemMatch =
        entry.items?.some(
          (item) =>
            item.name.toLowerCase().includes(q) || item.quantity.toLowerCase().includes(q),
        ) ?? false;
      const liveName = memberNameById.get(entry.memberId) || entry.memberName;
      return (
        itemMatch ||
        entry.note.toLowerCase().includes(q) ||
        liveName.toLowerCase().includes(q) ||
        entry.date.includes(q)
      );
    });
  }, [bazaarEntries, categoryFilter, memberFilter, memberNameById, searchTerm, statusFilter]);

  const filteredVerifiedTotal = useMemo(
    () =>
      filteredBazaar
        .filter((e) => e.status !== 'flagged')
        .reduce((sum, e) => sum + e.amount, 0),
    [filteredBazaar],
  );

  const handleLoadAudit = async () => {
    setSubTab('audit');
    if (!month) return;
    setLoadingAudit(true);
    try {
      const logs = await fetchAuditLogs(mess.id, month.monthId);
      setAuditLogs(logs as unknown as AuditLogEntry[]);
    } finally {
      setLoadingAudit(false);
    }
  };

  const handleGenerateRandom = () => {
    if (!month) return;
    setDaysPerSessionInput(String(parsedDaysPerSession));
    const result = generateRandomBazaarSchedule({
      monthId: month.monthId,
      members: activeMembers.map((m) => ({ id: m.id, displayName: m.displayName })),
      startDay,
      daysPerSession: parsedDaysPerSession,
    });
    setDraftAssignments(result.assignments);
    setDraftQuotas(result.quotas);
    setDraftMaxPeople(result.maxPeoplePerDate);
    setDraftDaysPerTurn(parsedDaysPerSession);
    setSwapFeedback('');
    setScheduleError('');
    setScheduleFeedback('');
  };

  const applyManualScheduleUpdate = (
    rawAssignments: ScheduledBazaarSlot[],
    feedbackText?: string,
  ) => {
    const normalized = recomputeScheduleMetadata({
      assignments: rawAssignments,
      members: activeMembers.map((m) => ({ id: m.id, displayName: m.displayName })),
      daysPerSession: effectiveDaysPerSession,
    });
    setDraftAssignments(normalized.assignments);
    setDraftQuotas(normalized.quotas);
    setDraftMaxPeople(normalized.maxPeoplePerDate);
    setDraftDaysPerTurn(effectiveDaysPerSession);
    setSwapIndexA(0);
    setSwapIndexB(normalized.assignments.length > 1 ? 1 : 0);
    setScheduleError('');
    setScheduleFeedback(feedbackText || '');
    setSwapFeedback('');
  };

  const handleManualAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || !isManager || isLocked) return;
    const member = activeMembers.find((m) => m.id === manualMemberId);
    if (!member) {
      setScheduleError('Select an active member first.');
      return;
    }
    if (!manualDate || !manualDate.startsWith(`${month.monthId}-`)) {
      setScheduleError(`Pick a date inside ${month.monthId}.`);
      return;
    }

    const daysCount = Math.max(1, Math.min(15, Math.round(Number(manualDaysInput) || 1)));
    const startIdx = fullMonthDates.indexOf(manualDate);
    if (startIdx < 0) {
      setScheduleError(`Date ${manualDate} is outside ${month.monthId}.`);
      return;
    }
    const targetDates = fullMonthDates.slice(startIdx, startIdx + daysCount);
    const targetSet = new Set(targetDates);

    const baseList = manualReplaceDate
      ? displayedAssignments.filter((slot) => !targetSet.has(slot.date))
      : [...displayedAssignments];

    for (const d of targetDates) {
      const sameDateCount = baseList.filter((s) => s.date === d).length;
      const alreadyAssigned = baseList.some((s) => s.date === d && s.memberId === member.id);
      if (alreadyAssigned) continue;
      if (sameDateCount >= 5) {
        setScheduleError(`Date ${d} already has the maximum of 5 assigned shoppers.`);
        return;
      }
      if (baseList.length >= 62) {
        setScheduleError('A monthly roster can have at most 62 slots. Remove an existing slot first.');
        return;
      }
      baseList.push({
        date: d,
        memberId: member.id,
        memberName: member.displayName,
        turnNumber: 1,
      });
    }

    const dateLabel =
      targetDates.length === 1
        ? targetDates[0]
        : `${targetDates[0]} to ${targetDates[targetDates.length - 1]}`;
    applyManualScheduleUpdate(
      baseList,
      `Assigned ${member.displayName} for ${dateLabel}. Click Publish Schedule to save.`,
    );
  };

  const handleChangeSlotMember = (slotIndex: number, newMemberId: string) => {
    if (!isManager || isLocked) return;
    const target = displayedAssignments[slotIndex];
    const member = activeMembers.find((m) => m.id === newMemberId);
    if (!target || !member || target.memberId === newMemberId) return;

    const duplicateOnDate = displayedAssignments.some(
      (s, idx) => idx !== slotIndex && s.date === target.date && s.memberId === newMemberId,
    );
    if (duplicateOnDate) {
      setScheduleError(`${member.displayName} is already assigned on ${target.date}.`);
      return;
    }

    const next = displayedAssignments.map((slot, idx) =>
      idx === slotIndex
        ? { ...slot, memberId: member.id, memberName: member.displayName }
        : slot,
    );
    applyManualScheduleUpdate(
      next,
      `Updated ${target.date} to ${member.displayName}. Click Publish Schedule to save.`,
    );
  };

  const handleRemoveSlot = (slotIndex: number) => {
    if (!isManager || isLocked) return;
    const target = displayedAssignments[slotIndex];
    if (!target) return;
    const next = displayedAssignments.filter((_, idx) => idx !== slotIndex);
    applyManualScheduleUpdate(
      next,
      `Removed ${target.date} (${resolveMemberName(target.memberId, target.memberName)}). Click Publish Schedule to save.`,
    );
  };

  const handleClearSchedule = () => {
    if (!isManager || isLocked) return;
    applyManualScheduleUpdate(
      [],
      'Cleared all dates. Assign manually or Generate Random, then click Publish Schedule to save.',
    );
  };

  const handleDiscardScheduleDraft = () => {
    setDraftAssignments(null);
    setDraftQuotas(null);
    setDraftMaxPeople(null);
    setDraftDaysPerTurn(null);
    setSwapFeedback('');
    setScheduleError('');
    setScheduleFeedback('');
  };

  const handleSaveSchedule = async () => {
    if (!month || isLocked || !isManager) return;
    if (draftAssignments === null && displayedAssignments.length === 0) return;
    setSavingSchedule(true);
    setScheduleError('');
    try {
      const turnDaysToSave = Math.max(
        1,
        Math.min(
          15,
          Math.round(draftDaysPerTurn ?? bazaarSchedule?.datesPerTurn ?? parsedDaysPerSession),
        ),
      );
      const quotasToSave: MemberBazaarQuota[] =
        draftQuotas ??
        scheduleMemberStats.map((s) => ({
          memberId: s.memberId,
          memberName: s.memberName,
          bazaarCount: s.sessions,
          datesPerTurn: turnDaysToSave,
        }));
      const dateLoad = new Map<string, number>();
      for (const a of displayedAssignments) {
        dateLoad.set(a.date, (dateLoad.get(a.date) || 0) + 1);
      }
      const computedMaxPeople = Math.max(
        1,
        Math.min(5, draftMaxPeople ?? (dateLoad.size > 0 ? Math.max(...Array.from(dateLoad.values())) : 1)),
      );
      await saveBazaarSchedule({
        messId: mess.id,
        monthId: month.monthId,
        datesPerTurn: turnDaysToSave,
        maxPeoplePerDate: computedMaxPeople,
        quotas: quotasToSave,
        assignments: displayedAssignments,
        actor,
        actorName,
        existingPlan: bazaarSchedule,
      });
      setDraftAssignments(null);
      setDraftQuotas(null);
      setDraftMaxPeople(null);
      setDraftDaysPerTurn(null);
      setSwapFeedback('');
      setScheduleFeedback('Schedule published for all members.');
      setTimeout(() => setScheduleFeedback(''), 3000);
    } catch (err) {
      setScheduleError(
        err instanceof Error ? err.message : 'Could not publish schedule. Please try again.',
      );
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSwapDutyDates = () => {
    if (!isManager || isLocked || displayedAssignments.length < 2) return;
    if (swapIndexA === swapIndexB) return;
    const slotA = displayedAssignments[swapIndexA];
    const slotB = displayedAssignments[swapIndexB];
    if (!slotA || !slotB) return;

    const next = displayedAssignments.map((slot, idx) => {
      if (idx === swapIndexA) {
        return { ...slot, memberId: slotB.memberId, memberName: slotB.memberName };
      }
      if (idx === swapIndexB) {
        return { ...slot, memberId: slotA.memberId, memberName: slotA.memberName };
      }
      return slot;
    });
    const normalized = recomputeScheduleMetadata({
      assignments: next,
      members: activeMembers.map((m) => ({ id: m.id, displayName: m.displayName })),
      daysPerSession: effectiveDaysPerSession,
    });
    setDraftAssignments(normalized.assignments);
    setDraftQuotas(normalized.quotas);
    setDraftMaxPeople(normalized.maxPeoplePerDate);
    setDraftDaysPerTurn(effectiveDaysPerSession);
    setScheduleError('');
    setScheduleFeedback('');
    setSwapFeedback(
      `Swapped ${slotA.date} (${resolveMemberName(slotA.memberId, slotA.memberName)}) ↔ ${slotB.date} (${resolveMemberName(slotB.memberId, slotB.memberName)}). Click Publish Schedule to save.`,
    );
  };

  const handleExportBazaarCsv = () => {
    const headers = [
      'Date',
      'Member',
      'Category',
      'Items / Note',
      'Amount',
      'Status',
      'Flag Reason',
    ];
    const rows = filteredBazaar.map((entry) => [
      entry.date,
      resolveMemberName(entry.memberId, entry.memberName),
      entry.category.replace(/_/g, ' '),
      entry.items && entry.items.length > 0
        ? entry.items.map((it) => `${it.name} (${it.quantity}) - ${it.price}`).join('; ')
        : entry.note,
      entry.amount,
      entry.status,
      entry.flagReason || '',
    ]);
    const safeMess = mess.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    downloadCsv(`${safeMess}_${month?.monthId || 'bazaar'}_bazaar.csv`, headers, rows);
  };

  const handleSubmitBazaarFlag = async (entry: BazaarEntry) => {
    if (!month) return;
    const reason = flagBazaarReason.trim();
    if (reason.length < 2) {
      setFlagBazaarError('Enter a short reason (at least 2 characters).');
      return;
    }
    setFlagBazaarBusy(true);
    setFlagBazaarError('');
    try {
      await toggleBazaarFlag({
        messId: mess.id,
        monthId: month.monthId,
        entry,
        reason,
        actor,
        actorName,
      });
      setFlaggingBazaarId(null);
      setFlagBazaarReason('');
    } catch (err) {
      setFlagBazaarError(err instanceof Error ? err.message : 'Failed to flag entry.');
    } finally {
      setFlagBazaarBusy(false);
    }
  };

  const handleSubmitSharedFlag = async (item: SharedMessItem) => {
    if (!month) return;
    const reason = flagSharedReason.trim();
    if (reason.length < 2) {
      setFlagSharedError('Enter a short reason (at least 2 characters).');
      return;
    }
    setFlagSharedBusy(true);
    setFlagSharedError('');
    try {
      await toggleSharedItemFlag({
        messId: mess.id,
        monthId: month.monthId,
        item,
        reason,
        actor,
        actorName,
      });
      setFlaggingSharedId(null);
      setFlagSharedReason('');
    } catch (err) {
      setFlagSharedError(err instanceof Error ? err.message : 'Failed to flag item.');
    } finally {
      setFlagSharedBusy(false);
    }
  };

  const formatAuditTime = (ts: unknown): string => {
    if (!ts) return '';
    try {
      if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
        return (ts as { toDate: () => Date }).toDate().toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
      if (typeof (ts as { seconds?: number }).seconds === 'number') {
        return new Date((ts as { seconds: number }).seconds * 1000).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    } catch {
      return '';
    }
    return '';
  };

  const filteredAuditLogs = useMemo(() => {
    if (auditCategory === 'all') return auditLogs;
    return auditLogs.filter((log) => {
      const a = log.action || '';
      if (auditCategory === 'bazaar') return a.startsWith('BAZAAR_');
      if (auditCategory === 'shared') return a.startsWith('SHARED_ITEM_');
      if (auditCategory === 'bills') {
        return (
          a.startsWith('FIXED_BILL_') ||
          a.startsWith('RECURRING_BILLS_') ||
          a.startsWith('PREVIOUS_BILLS_') ||
          a.startsWith('DEPOSIT_')
        );
      }
      if (auditCategory === 'schedule') {
        return a.startsWith('MONTH_') || a.includes('SCHEDULE');
      }
      if (auditCategory === 'members') {
        return (
          a.startsWith('MESS_') ||
          a.startsWith('MANAGER_') ||
          a.startsWith('MEMBER_') ||
          a.startsWith('OFFLINE_MEMBER_')
        );
      }
      return true;
    });
  }, [auditCategory, auditLogs]);

  const payingMembersList = useMemo(() => {
    const nonExempt = activeMembers.filter((m) => !m.exemptFromFixedBills);
    return nonExempt.length > 0 ? nonExempt : activeMembers;
  }, [activeMembers]);

  const buildEqualShareStrings = (totalAmount: number, list: MessMember[]): Record<string, string> => {
    const result: Record<string, string> = {};
    if (list.length === 0) return result;
    if (!totalAmount || totalAmount <= 0) {
      for (const m of list) result[m.id] = '';
      return result;
    }
    const base = Math.floor((totalAmount / list.length) * 100) / 100;
    const remainder = Math.round((totalAmount - base * list.length) * 100) / 100;
    list.forEach((m, idx) => {
      const val = idx === 0 ? Math.round((base + remainder) * 100) / 100 : base;
      result[m.id] = val > 0 ? String(val) : '';
    });
    return result;
  };

  const sumShareMap = (shareMap: Record<string, string>, list: MessMember[]): number =>
    Math.round(
      list.reduce((sum, m) => sum + Math.max(0, Number(shareMap[m.id]) || 0), 0) * 100,
    ) / 100;

  const toFixedBillMemberShares = (
    shareMap: Record<string, string>,
    list: MessMember[],
  ): FixedBillMemberShare[] =>
    list.map((m) => ({
      memberId: m.id,
      amount: Math.max(0, Math.round((Number(shareMap[m.id]) || 0) * 100) / 100),
    }));

  const handleAddBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || isLocked || !isManager) return;
    const customSharesPayload =
      newBillSplitMode === 'custom'
        ? toFixedBillMemberShares(newBillCustomShares, payingMembersList)
        : [];
    const amt =
      newBillSplitMode === 'custom'
        ? sumShareMap(newBillCustomShares, payingMembersList)
        : Number(billAmount);
    const isSpecialPaidStatus =
      billPaidBy === UNPAID_FIXED_BILL_ID || billPaidBy === NEXT_MONTH_FIXED_BILL_ID;
    const payer = isSpecialPaidStatus
      ? null
      : members.find((m) => m.id === billPaidBy) || null;
    const collectionStatus =
      billPaidBy === NEXT_MONTH_FIXED_BILL_ID ? 'next_month' : 'unpaid';
    if (!amt || amt <= 0 || !billTitle.trim()) return;
    await addFixedBill({
      messId: mess.id,
      monthId: month.monthId,
      title: billTitle.trim(),
      amount: amt,
      paidByMember: payer,
      collectionStatus,
      category: billCategory,
      splitMode: newBillSplitMode,
      customShares: customSharesPayload,
      excludedMemberIds: newBillSplitMode === 'equal' ? newBillExcludedIds : [],
      actor,
      actorName,
    });
    setBillTitle('');
    setBillAmount('');
    setNewBillSplitMode('equal');
    setNewBillCustomShares({});
    setNewBillExcludedIds([]);
  };

  const handleCopyLastMonth = async () => {
    if (!month || isLocked || !isManager) return;
    setCopyingBills(true);
    setBillsFeedback('');
    try {
      const { addedCount, source } = await loadPreviousOrDefaultFixedBills({
        messId: mess.id,
        monthId: month.monthId,
        templates: mess.fixedBillTemplates,
        existingBills: fixedBills,
        actor,
        actorName,
      });
      if (addedCount > 0 && source === 'previous_month') {
        setBillsFeedback(`Copied ${addedCount} bill(s) from last month.`);
      } else if (addedCount > 0 && source === 'defaults') {
        setBillsFeedback(`Loaded ${addedCount} saved default bill(s).`);
      } else if (source === 'previous_month') {
        setBillsFeedback('All bills from last month are already in this month.');
      } else {
        setBillsFeedback('No bills found in last month or saved defaults yet — add bills below.');
      }
      setTimeout(() => setBillsFeedback(''), 3500);
    } finally {
      setCopyingBills(false);
    }
  };

  const handleSaveAsDefaults = async () => {
    if (!isManager || fixedBills.length === 0) return;
    setSavingDefaults(true);
    setBillsFeedback('');
    try {
      const savedCount = await saveMonthBillsAsDefaults({
        messId: mess.id,
        bills: fixedBills,
      });
      setBillsFeedback(`Saved ${savedCount} bill(s) as monthly defaults.`);
      setTimeout(() => setBillsFeedback(''), 3000);
    } finally {
      setSavingDefaults(false);
    }
  };

  const startEditBill = (bill: FixedBill) => {
    setEditingBillId(bill.id);
    setEditBillTitle(bill.title);
    setEditBillAmount(String(bill.amount));
    setEditBillCategory(bill.category);
    setEditBillPaidBy(bill.paidByMemberId || UNPAID_FIXED_BILL_ID);
    const mode: FixedBillSplitMode = bill.splitMode === 'custom' ? 'custom' : 'equal';
    setEditBillSplitMode(mode);
    if (mode === 'custom' && bill.customShares && bill.customShares.length > 0) {
      const shareMap: Record<string, string> = {};
      for (const s of bill.customShares) {
        shareMap[s.memberId] = s.amount > 0 ? String(s.amount) : '';
      }
      setEditBillCustomShares(shareMap);
    } else {
      setEditBillCustomShares(buildEqualShareStrings(bill.amount, payingMembersList));
    }
    setEditBillExcludedIds(bill.excludedMemberIds || []);
  };

  const handleSaveBillEdit = async (billId: string) => {
    if (!month || isLocked || !isManager) return;
    const customSharesPayload =
      editBillSplitMode === 'custom'
        ? toFixedBillMemberShares(editBillCustomShares, payingMembersList)
        : [];
    const amt =
      editBillSplitMode === 'custom'
        ? sumShareMap(editBillCustomShares, payingMembersList)
        : Number(editBillAmount);
    const isSpecialEditStatus =
      editBillPaidBy === UNPAID_FIXED_BILL_ID || editBillPaidBy === NEXT_MONTH_FIXED_BILL_ID;
    const payer = isSpecialEditStatus
      ? null
      : members.find((m) => m.id === editBillPaidBy) || null;
    const collectionStatus =
      editBillPaidBy === NEXT_MONTH_FIXED_BILL_ID ? 'next_month' : 'unpaid';
    if (!amt || amt <= 0 || !editBillTitle.trim()) return;
    setSavingBillEdit(true);
    try {
      await updateFixedBill({
        messId: mess.id,
        monthId: month.monthId,
        billId,
        title: editBillTitle.trim(),
        amount: amt,
        paidByMember: payer,
        collectionStatus,
        category: editBillCategory,
        splitMode: editBillSplitMode,
        customShares: customSharesPayload,
        excludedMemberIds: editBillSplitMode === 'equal' ? editBillExcludedIds : [],
        actor,
        actorName,
      });
      setEditingBillId(null);
    } finally {
      setSavingBillEdit(false);
    }
  };

  const handleAddOwnDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || isLocked) return;
    const amt = Number(depAmount);
    if (!amt || amt <= 0) return;
    await addDeposit({
      messId: mess.id,
      monthId: month.monthId,
      date: depDate,
      amount: amt,
      note: depNote.trim(),
      actor,
      actorName,
    });
    setDepAmount('');
    setDepNote('');
  };

  const handleSaveSharedItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || isLocked) return;
    const amt = Number(sharedAmount);
    if (!amt || amt <= 0 || !sharedTitle.trim()) return;
    setSavingShared(true);
    try {
      if (editingSharedItem) {
        await updateSharedItem({
          messId: mess.id,
          monthId: month.monthId,
          itemId: editingSharedItem.id,
          date: sharedDate,
          title: sharedTitle.trim(),
          amount: amt,
          note: sharedNote.trim(),
          category: sharedCategory,
          status: editingSharedItem.status,
          actor,
          actorName,
        });
        setEditingSharedItem(null);
      } else {
        await addSharedItem({
          messId: mess.id,
          monthId: month.monthId,
          date: sharedDate,
          title: sharedTitle.trim(),
          amount: amt,
          note: sharedNote.trim(),
          category: sharedCategory,
          actor,
          actorName,
        });
      }
      setSharedTitle('');
      setSharedAmount('');
      setSharedNote('');
    } finally {
      setSavingShared(false);
    }
  };

  const startEditSharedItem = (item: SharedMessItem) => {
    setEditingSharedItem(item);
    setSharedTitle(item.title);
    setSharedAmount(String(item.amount));
    setSharedDate(item.date);
    setSharedCategory(item.category);
    setSharedNote(item.note || '');
  };

  const cancelEditSharedItem = () => {
    setEditingSharedItem(null);
    setSharedTitle('');
    setSharedAmount('');
    setSharedNote('');
    setSharedDate(getTodayDateStr());
    setSharedCategory('cleaning');
  };

  const totalSharedApproved = useMemo(
    () => sharedItems.filter((x) => x.status !== 'flagged').reduce((sum, x) => sum + x.amount, 0),
    [sharedItems],
  );
  const sharedPerActiveMember =
    activeMembers.length > 0 ? totalSharedApproved / activeMembers.length : 0;

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('bazaar')}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'bazaar'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            Bazaar Entries ({bazaarEntries.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('shared')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'shared'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Shared Items · যৌথ খরচ ({sharedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('schedule')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'schedule'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            Bazaar Schedule · রুটিন
          </button>
          <button
            type="button"
            onClick={() => setSubTab('bills')}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'bills'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            Fixed Bills & Deposits ({fixedBills.length + deposits.length})
          </button>
          <button
            type="button"
            onClick={() => void handleLoadAudit()}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'audit'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Audit Log
          </button>
        </div>
      </div>

      {/* Today's Personal Bazaar Duty Banner */}
      {todaysMyDuties.length > 0 && (subTab === 'bazaar' || subTab === 'schedule') && (
        <section className="rounded-2xl px-5 py-4 bg-teal-50/80 dark:bg-teal-950/35 border border-teal-300 dark:border-teal-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <CalendarClock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>
              <strong className="font-semibold text-teal-900 dark:text-teal-200">
                Today is your bazaar turn ({todayStr}) · আজ আপনার বাজারের দিন
              </strong>
              <span className="ml-2 text-xs text-teal-800 dark:text-teal-300">
                Session #{todaysMyDuties[0].turnNumber}
              </span>
            </span>
          </div>
          {!isLocked && (
            <button
              type="button"
              onClick={onOpenAddBazaar}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Submit Today&apos;s Bazaar
            </button>
          )}
        </section>
      )}

      {/* SUB-TAB 1: BAZAAR TRANSPARENCY DASHBOARD & DATA TABLE */}
      {subTab === 'bazaar' && (
        <div className="space-y-6">
          {/* 4-Card Transparency KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Verified Bazaar Pool
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatCurrency(bazaarDashboard.totalApproved, mess.currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {bazaarDashboard.approvedCount} verified trip(s)
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Average / Trip
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                {formatCurrency(bazaarDashboard.avgPerTrip, mess.currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Helps spot unusual single-trip spikes
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Itemized Breakdown
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {bazaarDashboard.itemizedCount} / {bazaarEntries.length}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {bazaarDashboard.quickTotalCount > 0
                  ? `${bazaarDashboard.quickTotalCount} quick total(s) without item list`
                  : 'All entries itemized'}
              </p>
            </div>

            <div
              className={`border rounded-2xl p-4 sm:p-5 space-y-1 ${
                bazaarDashboard.flaggedCount > 0
                  ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Flagged / Under Review
              </p>
              <p
                className={`font-mono text-xl sm:text-2xl font-bold tabular-nums ${
                  bazaarDashboard.flaggedCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {formatCurrency(bazaarDashboard.totalFlagged, mess.currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {bazaarDashboard.flaggedCount > 0
                  ? `${bazaarDashboard.flaggedCount} flagged · excluded from credit`
                  : 'No disputed entries'}
              </p>
            </div>
          </section>

          {/* Member Bazaar Comparison Dashboard Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Member Bazaar Transparency · কার কত বাজার
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Everyone can view every member&apos;s total, trip count, and item receipts. Click a member row to inspect their entries; flag any suspicious amount to exclude it from settlement.
                </p>
              </div>
              {memberFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setMemberFilter('all')}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  Show All Members
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                    <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-5 whitespace-nowrap">
                      Member
                    </th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Trips</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Verified Bazaar</th>
                    <th className="py-3 px-4 whitespace-nowrap min-w-[140px]">Share of Total</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Avg / Trip</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Receipts</th>
                    <th className="py-3 px-5 text-right whitespace-nowrap">Last Bazaar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {bazaarDashboard.memberStats.map((stat) => {
                    const isSelectedMember = memberFilter === stat.memberId;
                    return (
                      <tr
                        key={stat.memberId}
                        onClick={() =>
                          setMemberFilter((prev) =>
                            prev === stat.memberId ? 'all' : stat.memberId,
                          )
                        }
                        title="Click to filter table below by this member"
                        className={`cursor-pointer transition-colors ${
                          isSelectedMember
                            ? 'bg-teal-50/70 dark:bg-teal-950/25'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td
                          className={`sticky left-0 z-10 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap ${
                            isSelectedMember
                              ? 'bg-teal-50 dark:bg-teal-950'
                              : 'bg-white dark:bg-slate-900'
                          }`}
                        >
                          <span>{stat.memberName}</span>
                          {stat.isSelf && (
                            <span className="ml-1.5 text-xs font-normal text-teal-700 dark:text-teal-400">
                              (You)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          <span>
                            {stat.approvedCount}
                            {stat.scheduledTrips !== null ? ` / ${stat.scheduledTrips}` : ''}
                          </span>
                          {stat.flaggedCount > 0 && (
                            <span className="ml-1.5 text-xs text-amber-600 dark:text-amber-400">
                              (+{stat.flaggedCount} flagged)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatCurrency(stat.approvedTotal, mess.currency)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden min-w-[70px]">
                              <div
                                className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-all"
                                style={{ width: `${Math.min(100, Math.round(stat.sharePct))}%` }}
                              />
                            </div>
                            <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 w-11 text-right">
                              {stat.sharePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {stat.approvedCount > 0
                            ? formatCurrency(stat.avgPerTrip, mess.currency)
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-right text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {stat.itemizedCount + stat.quickCount === 0 ? (
                            '—'
                          ) : (
                            <span>
                              {stat.itemizedCount} itemized
                              {stat.quickCount > 0 ? (
                                <span className="text-amber-600 dark:text-amber-400">
                                  {' '}
                                  · {stat.quickCount} quick
                                </span>
                              ) : (
                                ''
                              )}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {stat.latestDate || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/60 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <td className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-5 whitespace-nowrap">
                      Total
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {bazaarDashboard.approvedCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(bazaarDashboard.totalApproved, mess.currency)}
                    </td>
                    <td className="py-3 px-4 font-mono text-right tabular-nums whitespace-nowrap">
                      100.0%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(bazaarDashboard.avgPerTrip, mess.currency)}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {bazaarDashboard.itemizedCount} itemized · {bazaarDashboard.quickTotalCount} quick
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* All Bazaar Entries Data Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {t.bazaarTableTitle}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Every member&apos;s submitted items, weights, prices, and peer verification status
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportBazaarCsv}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t.exportCsv}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                <div className="relative lg:col-span-5">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search item, member, or date..."
                    className="w-full min-h-[40px] pl-10 pr-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <select
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  className="lg:col-span-3 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="all">All Members</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as 'all' | 'approved' | 'flagged' | 'unitemized',
                    )
                  }
                  className="lg:col-span-2 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="all">All Statuses</option>
                  <option value="approved">Verified Only</option>
                  <option value="flagged">Flagged Only</option>
                  <option value="unitemized">Quick Total (No Items)</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | BazaarCategory)}
                  className="lg:col-span-2 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="all">All Categories</option>
                  <option value="daily_bazaar">Daily Bazaar</option>
                  <option value="rice_oil_bulk">Rice & Oil Bulk</option>
                  <option value="spices_gas">Spices & Extras</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            {filteredBazaar.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No bazaar entries match your filter.
                </p>
                {(searchTerm ||
                  memberFilter !== 'all' ||
                  statusFilter !== 'all' ||
                  categoryFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setMemberFilter('all');
                      setStatusFilter('all');
                      setCategoryFilter('all');
                    }}
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
                {!isLocked && bazaarEntries.length === 0 && (
                  <button
                    type="button"
                    onClick={onOpenAddBazaar}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Submit My First Bazaar
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                      <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-4 whitespace-nowrap">
                        Date
                      </th>
                      <th className="py-3 px-4 whitespace-nowrap">Member</th>
                      <th className="py-3 px-4 whitespace-nowrap">Category</th>
                      <th className="py-3 px-4 min-w-[260px]">Items &amp; Quantities</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Peer Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm align-top">
                    {filteredBazaar.map((entry) => {
                      const isOwnEntry =
                        !isLocked &&
                        entry.createdByUid === actor.uid &&
                        entry.memberId === actor.uid;
                      const canDeleteEntry = !isLocked && (isOwnEntry || isManager);
                      const isFlagged = entry.status === 'flagged';
                      const items = entry.items || [];
                      const hasItems = items.length > 0;
                      const isExpanded = Boolean(expandedEntryIds[entry.id]);
                      const visibleItems = isExpanded ? items : items.slice(0, 4);
                      const itemsSum = hasItems
                        ? Math.round(items.reduce((s, it) => s + (Number(it.price) || 0), 0) * 100) /
                          100
                        : 0;
                      const hasMismatch = hasItems && Math.abs(itemsSum - entry.amount) > 1;

                      return (
                        <tr
                          key={entry.id}
                          className={
                            isFlagged
                              ? 'bg-amber-50/50 dark:bg-amber-950/15'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td
                            className={`sticky left-0 z-10 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap ${
                              isFlagged
                                ? 'bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-200'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {entry.date}
                          </td>
                          <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {resolveMemberName(entry.memberId, entry.memberName)}
                            {entry.memberId === actor.uid && (
                              <span className="ml-1 text-xs font-normal text-teal-700 dark:text-teal-400">
                                (You)
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap capitalize">
                            {entry.category.replace(/_/g, ' ')}
                          </td>
                          <td className="py-3.5 px-4">
                            {hasItems ? (
                              <div className="space-y-1">
                                <ul className="space-y-0.5 text-xs">
                                  {visibleItems.map((item, idx) => (
                                    <li
                                      key={idx}
                                      className="flex items-center justify-between gap-3 text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800/60 pb-0.5 last:border-b-0 last:pb-0"
                                    >
                                      <span className="truncate">
                                        <span className="font-medium">{item.name}</span>
                                        {item.quantity ? (
                                          <span className="text-slate-500 dark:text-slate-400">
                                            {' '}
                                            ({item.quantity})
                                          </span>
                                        ) : null}
                                      </span>
                                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                                        {formatCurrency(item.price, mess.currency)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                                {items.length > 4 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedEntryIds((prev) => ({
                                        ...prev,
                                        [entry.id]: !prev[entry.id],
                                      }))
                                    }
                                    className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                  >
                                    {isExpanded
                                      ? 'Show fewer items'
                                      : `+${items.length - 4} more item(s)`}
                                  </button>
                                )}
                                {hasMismatch && (
                                  <p className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    Items sum ({formatCurrency(itemsSum, mess.currency)}) differs from claimed total
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <p className="text-xs text-slate-700 dark:text-slate-300 break-words">
                                  {entry.note || 'No item note provided'}
                                </p>
                                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                                  Quick total · no itemized price breakdown
                                </p>
                              </div>
                            )}
                            {isFlagged && entry.flagReason && (
                              <p className="mt-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                                Flagged{entry.flaggedByName ? ` by ${entry.flaggedByName}` : ''}:{' '}
                                {entry.flagReason}
                              </p>
                            )}
                          </td>
                          <td
                            className={`py-3.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              isFlagged
                                ? 'line-through text-slate-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {formatCurrency(entry.amount, mess.currency)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-xs font-medium">
                            {isFlagged ? (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <Flag className="w-3.5 h-3.5" />
                                Flagged
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Verified
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {!isLocked && month ? (
                              <div className="space-y-2">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isFlagged) {
                                        void toggleBazaarFlag({
                                          messId: mess.id,
                                          monthId: month.monthId,
                                          entry,
                                          actor,
                                          actorName,
                                        });
                                      } else if (flaggingBazaarId === entry.id) {
                                        setFlaggingBazaarId(null);
                                        setFlagBazaarError('');
                                      } else {
                                        setFlaggingBazaarId(entry.id);
                                        setFlagBazaarReason('');
                                        setFlagBazaarError('');
                                      }
                                    }}
                                    title={
                                      isFlagged
                                        ? 'Approve & include in settlement'
                                        : 'Flag suspicious or extra expense'
                                    }
                                    className={`min-h-[34px] px-2.5 py-1 inline-flex items-center gap-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                      isFlagged
                                        ? 'border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-400 hover:bg-amber-100/50'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-amber-700 hover:border-amber-300'
                                    }`}
                                  >
                                    <Flag className="w-3.5 h-3.5" />
                                    <span>{isFlagged ? 'Approve' : 'Flag'}</span>
                                  </button>

                                  {isOwnEntry && (
                                    <button
                                      type="button"
                                      onClick={() => onEditBazaar(entry)}
                                      title="Edit my entry"
                                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  {canDeleteEntry && (
                                    confirmDeleteKey === `bazaar:${entry.id}` ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={deletingKey === `bazaar:${entry.id}`}
                                          onClick={async () => {
                                            const key = `bazaar:${entry.id}`;
                                            setDeletingKey(key);
                                            try {
                                              await deleteBazaarEntry({
                                                messId: mess.id,
                                                monthId: month.monthId,
                                                entry,
                                                actor,
                                                actorName,
                                              });
                                              setConfirmDeleteKey(null);
                                            } finally {
                                              setDeletingKey(null);
                                            }
                                          }}
                                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                                        >
                                          {deletingKey === `bazaar:${entry.id}` ? 'Deleting...' : 'Confirm'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteKey(null)}
                                          className="min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(`bazaar:${entry.id}`)}
                                        title={isOwnEntry ? 'Delete my entry' : 'Clear bazaar entry (Manager)'}
                                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )
                                  )}
                                </div>

                                {flaggingBazaarId === entry.id && !isFlagged && (
                                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-left space-y-2 min-w-[220px]">
                                    <input
                                      type="text"
                                      maxLength={200}
                                      value={flagBazaarReason}
                                      onChange={(e) => setFlagBazaarReason(e.target.value)}
                                      placeholder="Reason (e.g. wrong price)"
                                      className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs"
                                    />
                                    {flagBazaarError && (
                                      <p className="text-[11px] text-rose-600 dark:text-rose-400">
                                        {flagBazaarError}
                                      </p>
                                    )}
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFlaggingBazaarId(null);
                                          setFlagBazaarError('');
                                        }}
                                        className="px-2 py-1 rounded-md text-[11px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={flagBazaarBusy}
                                        onClick={() => void handleSubmitBazaarFlag(entry)}
                                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                                      >
                                        {flagBazaarBusy ? 'Flagging...' : 'Confirm Flag'}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">Locked</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/60 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <td className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_6px_-3px_rgba(15,23,42,0.12)] py-3 px-4 whitespace-nowrap">
                        Total
                      </td>
                      <td colSpan={3} className="py-3 px-4">
                        Showing {filteredBazaar.length} entr{filteredBazaar.length === 1 ? 'y' : 'ies'} (Verified total)
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(filteredVerifiedTotal, mess.currency)}
                      </td>
                      <td colSpan={2} className="py-3 px-4" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB 1.5: SHARED MESS ITEMS (ROOM CLEANSER, PESTICIDE, ETC.) */}
      {subTab === 'shared' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingSharedItem
                  ? 'Edit My Shared Item'
                  : 'Add Shared Mess Item · মেসের যৌথ খরচ'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                For non-food mess supplies (room cleanser, pesticide, dish soap, water jar). Split equally across all {activeMembers.length} active members—does not change meal rate.
              </p>
            </div>

            {!isLocked ? (
              <form onSubmit={handleSaveSharedItem} className="space-y-3">
                <div className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-700 dark:text-slate-200 flex items-center">
                  Buyer: <strong className="ml-1.5">{actorName}</strong> (self-only entry)
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Item Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={sharedTitle}
                    onChange={(e) => setSharedTitle(e.target.value)}
                    placeholder="e.g. Room Cleanser, Pesticide, Dish Soap"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Amount ({mess.currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      max="500000"
                      required
                      value={sharedAmount}
                      onChange={(e) => setSharedAmount(e.target.value)}
                      placeholder="e.g. 320"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Date
                    </label>
                    <input
                      type="date"
                      required
                      value={sharedDate}
                      onChange={(e) => setSharedDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Category
                    </label>
                    <select
                      value={sharedCategory}
                      onChange={(e) => setSharedCategory(e.target.value as SharedItemCategory)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                    >
                      <option value="cleaning">Room Cleanser &amp; Cleaning</option>
                      <option value="pest_control">Pesticide / Mosquito Spray</option>
                      <option value="kitchen_supplies">Kitchen / Dish Soap</option>
                      <option value="household">Household / Tissue / Bulb</option>
                      <option value="other">Other Shared Item</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Note (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={sharedNote}
                      onChange={(e) => setSharedNote(e.target.value)}
                      placeholder="e.g. Harpic + Finis"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingShared}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {savingShared
                      ? 'Saving...'
                      : editingSharedItem
                        ? 'Save Changes'
                        : 'Submit Shared Item'}
                  </button>
                  {editingSharedItem && (
                    <button
                      type="button"
                      onClick={cancelEditSharedItem}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <p className="text-sm text-amber-700 dark:text-amber-400">
                This month is locked. Reopen the month in Settlement to add or edit shared items.
              </p>
            )}
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Shared Mess Supplies ({sharedItems.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Equal split across {activeMembers.length} active members:{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                    {formatCurrency(sharedPerActiveMember, mess.currency)} / member
                  </strong>
                </p>
              </div>
              <span className="font-mono text-base font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                Total: {formatCurrency(totalSharedApproved, mess.currency)}
              </span>
            </div>

            {sharedItems.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No shared mess items recorded yet for {month?.monthId}. Use the form on the left to add room cleanser, pesticide, dish soap, or other whole-mess supplies.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sharedItems.map((item) => {
                  const isOwnItem =
                    !isLocked &&
                    item.createdByUid === actor.uid &&
                    item.memberId === actor.uid;
                  const isFlagged = item.status === 'flagged';

                  return (
                    <div
                      key={item.id}
                      className={`p-4 sm:px-6 space-y-2.5 ${
                        isFlagged ? 'bg-amber-50/50 dark:bg-amber-950/15' : ''
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {item.title}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Bought by {resolveMemberName(item.memberId, item.memberName)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{item.date}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.category.replace(/_/g, ' ')}</span>
                            {isFlagged && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-amber-700 dark:text-amber-400">
                                  Flagged for review
                                </span>
                              </>
                            )}
                          </div>
                          {item.note && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
                              {item.note}
                            </p>
                          )}
                          {isFlagged && item.flagReason && (
                            <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                              Flagged{item.flaggedByName ? ` by ${item.flaggedByName}` : ''}:{' '}
                              {item.flagReason}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                          <span
                            className={`font-mono text-base font-bold tabular-nums ${
                              isFlagged
                                ? 'line-through text-slate-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {formatCurrency(item.amount, mess.currency)}
                          </span>

                          {!isLocked && month && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isFlagged) {
                                    void toggleSharedItemFlag({
                                      messId: mess.id,
                                      monthId: month.monthId,
                                      item,
                                      actor,
                                      actorName,
                                    });
                                  } else if (flaggingSharedId === item.id) {
                                    setFlaggingSharedId(null);
                                    setFlagSharedError('');
                                  } else {
                                    setFlaggingSharedId(item.id);
                                    setFlagSharedReason('');
                                    setFlagSharedError('');
                                  }
                                }}
                                title={isFlagged ? 'Approve entry' : 'Flag entry'}
                                className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                  isFlagged
                                    ? 'border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-400'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600'
                                }`}
                              >
                                <Flag className="w-4 h-4" />
                              </button>

                              {isOwnItem && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditSharedItem(item)}
                                    title="Edit my shared item"
                                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                  {confirmDeleteKey === `shared:${item.id}` ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={deletingKey === `shared:${item.id}`}
                                        onClick={async () => {
                                          const key = `shared:${item.id}`;
                                          setDeletingKey(key);
                                          try {
                                            await deleteSharedItem({
                                              messId: mess.id,
                                              monthId: month.monthId,
                                              item,
                                              actor,
                                              actorName,
                                            });
                                            setConfirmDeleteKey(null);
                                          } finally {
                                            setDeletingKey(null);
                                          }
                                        }}
                                        className="min-h-[38px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                                      >
                                        {deletingKey === `shared:${item.id}` ? 'Deleting...' : 'Confirm'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(null)}
                                        className="min-h-[38px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteKey(`shared:${item.id}`)}
                                      title="Delete my shared item"
                                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {flaggingSharedId === item.id && !isFlagged && (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            maxLength={200}
                            value={flagSharedReason}
                            onChange={(e) => setFlagSharedReason(e.target.value)}
                            placeholder="Short reason for flagging this item..."
                            className="flex-1 min-w-[180px] min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs"
                          />
                          <button
                            type="button"
                            disabled={flagSharedBusy}
                            onClick={() => void handleSubmitSharedFlag(item)}
                            className="min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                          >
                            {flagSharedBusy ? 'Flagging...' : 'Confirm Flag'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFlaggingSharedId(null);
                              setFlagSharedError('');
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          {flagSharedError && (
                            <p className="w-full text-[11px] text-rose-600 dark:text-rose-400">
                              {flagSharedError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB 2: INBUILT RANDOM BAZAAR DATE SCHEDULER */}
      {subTab === 'schedule' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Rotation Rules & Member Summary */}
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Random Bazaar Scheduler · বাজার রুটিন
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Every bazaar session covers{' '}
                <strong>
                  {parsedDaysPerSession} consecutive day{parsedDaysPerSession === 1 ? '' : 's'}
                </strong>
                . Members rotate in a fresh random order each round until the whole month is covered,
                with at least{' '}
                <strong>
                  {parsedDaysPerSession <= 2
                    ? `2 sessions (${parsedDaysPerSession * 2} days)`
                    : `1 session (${parsedDaysPerSession} days)`}
                </strong>{' '}
                per member.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Start Day of Month
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  disabled={!isManager || isLocked}
                  value={startDay}
                  onChange={(e) => setStartDay(Math.max(1, Math.min(28, Number(e.target.value) || 1)))}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Days per Session
                </label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  disabled={!isManager || isLocked}
                  value={daysPerSessionInput}
                  onChange={(e) => setDaysPerSessionInput(e.target.value)}
                  onBlur={() => setDaysPerSessionInput(String(parsedDaysPerSession))}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums disabled:opacity-60"
                />
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 flex flex-col justify-center">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Days Covered
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {monthDatesCount} day(s) · {effectiveDaysPerSession} day
                  {effectiveDaysPerSession === 1 ? '' : 's'}/session
                </span>
              </div>
            </div>

            {monthDatesCount <
              activeMembers.length *
                (parsedDaysPerSession <= 2 ? parsedDaysPerSession * 2 : parsedDaysPerSession) &&
              activeMembers.length > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                With {activeMembers.length} active members over {monthDatesCount} days, some dates automatically pair 2 shoppers so every member still gets at least{' '}
                {parsedDaysPerSession <= 2
                  ? `2 sessions (${parsedDaysPerSession * 2} days)`
                  : `1 session (${Math.min(parsedDaysPerSession, monthDatesCount)} days)`}
                .
              </p>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1">
                <span>Active Members ({activeMembers.length})</span>
                <span>Scheduled Sessions &amp; Days</span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30">
                {scheduleMemberStats.map((stat) => (
                  <div
                    key={stat.memberId}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs sm:text-sm"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {stat.memberName}
                      {(stat.memberId === actor.uid || stat.memberId === currentMember?.id) && (
                        <span className="ml-1.5 text-xs font-normal text-teal-700 dark:text-teal-400">
                          (You)
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {stat.days > 0
                        ? `${stat.sessions} session${stat.sessions === 1 ? '' : 's'} · ${stat.days} day${stat.days === 1 ? '' : 's'}`
                        : 'Pending generation'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {isManager && !isLocked && (
              <div className="space-y-4 pt-1">
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleGenerateRandom}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Dices className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    {displayedAssignments.length > 0 ? 'Shuffle Again' : 'Generate Random'}
                  </button>
                  <button
                    type="button"
                    disabled={
                      savingSchedule ||
                      (draftAssignments === null && displayedAssignments.length === 0)
                    }
                    onClick={() => void handleSaveSchedule()}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    {savingSchedule ? 'Saving...' : 'Publish Schedule'}
                  </button>
                </div>

                {/* Manual Date Assignment Form */}
                <form
                  onSubmit={handleManualAssign}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 space-y-3"
                >
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Manual Date Assignment · ম্যানুয়াল তারিখ নির্ধারণ
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Pick a member and date(s) to build a custom schedule or adjust a generated one.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Member
                      </label>
                      <select
                        value={manualMemberId}
                        onChange={(e) => setManualMemberId(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                      >
                        {activeMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Date
                        </label>
                        <input
                          type="date"
                          required
                          min={fullMonthDates[0] || `${month?.monthId || todayStr.slice(0, 7)}-01`}
                          max={
                            fullMonthDates[fullMonthDates.length - 1] ||
                            `${month?.monthId || todayStr.slice(0, 7)}-31`
                          }
                          value={manualDate}
                          onChange={(e) => setManualDate(e.target.value)}
                          className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-mono text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Days
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={15}
                          value={manualDaysInput}
                          onChange={(e) => setManualDaysInput(e.target.value)}
                          onBlur={() =>
                            setManualDaysInput(
                              String(
                                Math.max(1, Math.min(15, Math.round(Number(manualDaysInput) || 1))),
                              ),
                            )
                          }
                          className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={manualReplaceDate}
                        onChange={(e) => setManualReplaceDate(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 text-teal-700 focus:ring-teal-600"
                      />
                      <span>Replace existing assignee on same date(s)</span>
                    </label>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={activeMembers.length === 0}
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Assign Date(s)
                      </button>
                      {draftAssignments !== null && (
                        <button
                          type="button"
                          onClick={handleDiscardScheduleDraft}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Discard Draft
                        </button>
                      )}
                    </div>
                  </div>
                </form>

                {scheduleError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2"
                  >
                    {scheduleError}
                  </p>
                )}
                {scheduleFeedback && (
                  <p className="text-xs font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-xl px-3 py-2">
                    {scheduleFeedback}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Published / Preview Schedule Dates */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Monthly Bazaar Roster ({displayedAssignments.length} slots)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {draftAssignments !== null
                      ? 'Previewing unsaved changes — click Publish Schedule to save for all members'
                      : `Live published ${effectiveDaysPerSession}-day bazaar duty rotation for this month`}
                  </p>
                </div>
                {isManager && !isLocked && displayedAssignments.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSchedule}
                    className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {isManager && !isLocked && displayedAssignments.length >= 2 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={swapIndexA}
                      onChange={(e) => setSwapIndexA(Number(e.target.value))}
                      className="flex-1 min-w-[160px] min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      {displayedAssignments.map((s, i) => (
                        <option key={`a_${s.date}_${i}`} value={i}>
                          {s.date} — {resolveMemberName(s.memberId, s.memberName)} (Session #{s.turnNumber})
                        </option>
                      ))}
                    </select>
                    <ArrowLeftRight className="w-4 h-4 text-slate-400 shrink-0" />
                    <select
                      value={swapIndexB}
                      onChange={(e) => setSwapIndexB(Number(e.target.value))}
                      className="flex-1 min-w-[160px] min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      {displayedAssignments.map((s, i) => (
                        <option key={`b_${s.date}_${i}`} value={i}>
                          {s.date} — {resolveMemberName(s.memberId, s.memberName)} (Session #{s.turnNumber})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={swapIndexA === swapIndexB}
                      onClick={handleSwapDutyDates}
                      className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Swap Duties
                    </button>
                  </div>
                  {swapFeedback && (
                    <p className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                      {swapFeedback}
                    </p>
                  )}
                </div>
              )}
            </div>

            {displayedAssignments.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                {isManager
                  ? `Click "Generate Random" for ${parsedDaysPerSession}-day sessions, or use "Manual Date Assignment" to set dates yourself.`
                  : 'The Mess Manager has not published a bazaar schedule for this month yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
                {displayedAssignments.map((slot, idx) => {
                  const isTodaySlot = slot.date === todayStr;
                  const isMine = slot.memberId === actor.uid || slot.memberId === currentMember?.id;
                  const dayOfSession =
                    displayedAssignments
                      .slice(0, idx)
                      .filter((s) => s.memberId === slot.memberId && s.turnNumber === slot.turnNumber)
                      .length + 1;
                  const memberInActiveList = activeMembers.some((m) => m.id === slot.memberId);

                  return (
                    <div
                      key={`${slot.date}_${slot.memberId}_${idx}`}
                      className={`px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-sm ${
                        isTodaySlot
                          ? 'bg-teal-50/70 dark:bg-teal-950/30'
                          : dayOfSession === 1
                            ? 'bg-slate-50/40 dark:bg-slate-800/20'
                            : ''
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                          {slot.date}
                        </span>
                        {isTodaySlot && (
                          <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                            · Today
                          </span>
                        )}
                      </div>

                      {isManager && !isLocked ? (
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Assigned member for ${slot.date}`}
                            value={slot.memberId}
                            onChange={(e) => handleChangeSlotMember(idx, e.target.value)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs sm:text-sm font-semibold bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 ${
                              isMine
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {!memberInActiveList && (
                              <option value={slot.memberId}>
                                {resolveMemberName(slot.memberId, slot.memberName)}
                              </option>
                            )}
                            {activeMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.displayName}
                                {m.id === actor.uid || m.id === currentMember?.id ? ' (You)' : ''}
                              </option>
                            ))}
                          </select>
                          <span className="hidden sm:inline text-xs text-slate-400 whitespace-nowrap">
                            Session #{slot.turnNumber} · Day {dayOfSession}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSlot(idx)}
                            title={`Remove ${slot.date} assignment`}
                            aria-label={`Remove ${slot.date} assignment`}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="text-right">
                          <span
                            className={`font-semibold ${
                              isMine
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {resolveMemberName(slot.memberId, slot.memberName)}
                            {isMine ? ' (You)' : ''}
                          </span>
                          <span className="ml-2 text-xs text-slate-400">
                            Session #{slot.turnNumber} · Day {dayOfSession}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB 3: FIXED BILLS & SELF-ONLY DEPOSITS */}
      {subTab === 'bills' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Fixed Monthly Bills (Manager) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Shared Fixed Bills · ফিক্সড মাসিক বিল
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Rent, gas, electricity, Wi-Fi &amp; custom bills—split equally or by seat rent
                </p>
              </div>
              {isManager && !isLocked && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={copyingBills}
                    onClick={() => void handleCopyLastMonth()}
                    title="Copy fixed bills from last month (or load saved defaults)"
                    className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copyingBills ? 'Copying...' : 'Copy Last Month'}
                  </button>
                  {fixedBills.length > 0 && (
                    <button
                      type="button"
                      disabled={savingDefaults}
                      onClick={() => void handleSaveAsDefaults()}
                      title="Save this month's fixed bills as reusable monthly defaults"
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingDefaults ? 'Saving...' : 'Save as Defaults'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {billsFeedback && (
              <div className="px-3 py-2 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs font-medium text-teal-800 dark:text-teal-300">
                {billsFeedback}
              </div>
            )}

            {!isManager && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                Only the current Mess Manager (
                <strong className="text-slate-900 dark:text-slate-100">
                  {members.find((m) => m.uid === mess.managerUid || m.role === 'manager')?.displayName || 'Manager'}
                </strong>
                ) can add or edit fixed bills.
              </div>
            )}

            {/* Member Fixed-Bill Full Exemption Controls */}
            {activeMembers.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Member Fixed-Bill Status
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isManager ? 'Click to exempt joining/leaving members from all fixed bills' : 'Managed by Mess Manager'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeMembers.map((m) => {
                    const isExemptAll = Boolean(m.exemptFromFixedBills);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={!isManager || isLocked}
                        onClick={() =>
                          void updateMemberProfile({
                            messId: mess.id,
                            memberId: m.id,
                            displayName: m.displayName,
                            exemptFromFixedBills: !isExemptAll,
                          })
                        }
                        title={
                          isExemptAll
                            ? 'Exempt from ALL fixed bills (click to include)'
                            : 'Pays fixed bills (click to exempt from ALL fixed bills)'
                        }
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                          isExemptAll
                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        } ${isManager && !isLocked ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                      >
                        {m.displayName} · {isExemptAll ? 'Exempt (All)' : 'Pays'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Unified Add Fixed Bill Form */}
            {isManager && !isLocked && (
              <form onSubmit={handleAddBill} className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                    Quick fill:
                  </span>
                  {(
                    [
                      { label: 'House Rent', title: 'House Rent', category: 'rent' },
                      { label: 'Gas', title: 'Gas Bill', category: 'gas' },
                      { label: 'Electricity', title: 'Electricity Bill', category: 'electricity' },
                      { label: 'Wi-Fi', title: 'Wi-Fi Bill', category: 'wifi' },
                      { label: 'Cook / Maid', title: 'Cook / Maid', category: 'cook' },
                      { label: 'Water', title: 'Water Bill', category: 'water' },
                    ] as Array<{ label: string; title: string; category: FixedBillCategory }>
                  ).map((preset) => {
                    const isSelected = billTitle.trim() === preset.title && billCategory === preset.category;
                    return (
                      <button
                        key={preset.category}
                        type="button"
                        onClick={() => {
                          setBillTitle(preset.title);
                          setBillCategory(preset.category);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={billTitle}
                    onChange={(e) => setBillTitle(e.target.value)}
                    placeholder="Bill title (e.g. House Rent / Cook)"
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    readOnly={newBillSplitMode === 'custom'}
                    value={billAmount}
                    onChange={(e) => setBillAmount(e.target.value)}
                    placeholder={
                      newBillSplitMode === 'custom'
                        ? `Auto total (${mess.currency})`
                        : `Amount (${mess.currency})`
                    }
                    className={`min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums ${
                      newBillSplitMode === 'custom'
                        ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200'
                        : 'bg-slate-50 dark:bg-slate-800'
                    }`}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={billCategory}
                    onChange={(e) => setBillCategory(e.target.value as FixedBillCategory)}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  >
                    <option value="rent">House Rent</option>
                    <option value="cook">Cook / Maid</option>
                    <option value="gas">Gas</option>
                    <option value="electricity">Electricity</option>
                    <option value="wifi">Wi-Fi</option>
                    <option value="water">Water</option>
                    <option value="other">Other</option>
                  </select>
                  <select
                    value={billPaidBy}
                    onChange={(e) => setBillPaidBy(e.target.value)}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  >
                    <option value={UNPAID_FIXED_BILL_ID}>
                      To Be Paid (Goes to Settlement)
                    </option>
                    <option value={NEXT_MONTH_FIXED_BILL_ID}>
                      Collected for Next Month
                    </option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        Already paid by {m.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer"
                  >
                    Add Bill
                  </button>
                </div>

                {payingMembersList.length > 0 && (
                  <div className="space-y-2.5 pt-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setNewBillSplitMode('equal')}
                          className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                            newBillSplitMode === 'equal'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Equal Split
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewBillSplitMode('custom');
                            const existingSum = sumShareMap(newBillCustomShares, payingMembersList);
                            if (existingSum === 0 && Number(billAmount) > 0) {
                              setNewBillCustomShares(
                                buildEqualShareStrings(Number(billAmount), payingMembersList),
                              );
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                            newBillSplitMode === 'custom'
                              ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Custom per Member (Seat Rent)
                        </button>
                      </div>

                      {newBillSplitMode === 'custom' && Number(billAmount) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setNewBillCustomShares(
                              buildEqualShareStrings(Number(billAmount), payingMembersList),
                            )
                          }
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Split Total Equally
                        </button>
                      )}
                    </div>

                    {newBillSplitMode === 'equal' ? (
                      activeMembers.some((m) => !m.exemptFromFixedBills) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Split among:
                          </span>
                          {activeMembers
                            .filter((m) => !m.exemptFromFixedBills)
                            .map((m) => {
                              const included = !newBillExcludedIds.includes(m.id);
                              return (
                                <label
                                  key={m.id}
                                  className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={included}
                                    onChange={() => {
                                      setNewBillExcludedIds((prev) =>
                                        prev.includes(m.id)
                                          ? prev.filter((id) => id !== m.id)
                                          : [...prev, m.id],
                                      );
                                    }}
                                    className="accent-teal-700"
                                  />
                                  <span>{m.displayName}</span>
                                </label>
                              );
                            })}
                        </div>
                      )
                    ) : (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Set each member&apos;s exact share (higher/lower seat rent):</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            Total: {formatCurrency(sumShareMap(newBillCustomShares, payingMembersList), mess.currency)}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {payingMembersList.map((m) => (
                            <div key={m.id} className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                                {m.displayName}
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={newBillCustomShares[m.id] ?? ''}
                                onChange={(e) => {
                                  const nextMap = {
                                    ...newBillCustomShares,
                                    [m.id]: e.target.value,
                                  };
                                  setNewBillCustomShares(nextMap);
                                  const nextTotal = sumShareMap(nextMap, payingMembersList);
                                  setBillAmount(nextTotal > 0 ? String(nextTotal) : '');
                                }}
                                placeholder={`0 ${mess.currency}`}
                                className="w-28 min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-right"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </form>
            )}

            {/* Month's Fixed Bills List */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {fixedBills.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No fixed bills recorded for this month yet. Add a bill above or click &quot;Copy Last Month&quot; to reuse last month&apos;s bills.
                </p>
              ) : (
                fixedBills.map((bill) => {
                  const excludedIds = bill.excludedMemberIds || [];
                  const payingMembers = activeMembers.filter((m) => !m.exemptFromFixedBills);
                  const sharers = payingMembers.filter((m) => !excludedIds.includes(m.id));
                  const excludedNames = payingMembers
                    .filter((m) => excludedIds.includes(m.id))
                    .map((m) => m.displayName);
                  const isCustomBill =
                    bill.splitMode === 'custom' &&
                    bill.customShares &&
                    bill.customShares.length > 0;
                  const customShareSummary = isCustomBill
                    ? bill.customShares!
                        .filter((s) => s.amount > 0)
                        .map((s) => {
                          const name =
                            members.find((m) => m.id === s.memberId)?.displayName || 'Member';
                          return `${name}: ${formatCurrency(s.amount, mess.currency)}`;
                        })
                        .join(' · ')
                    : '';
                  const isEditingThis = editingBillId === bill.id;

                  return (
                    <div key={bill.id} className="py-3 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {bill.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {bill.paidByMemberId === UNPAID_FIXED_BILL_ID || !bill.paidByMemberId
                              ? 'To Be Paid (Settlement)'
                              : bill.paidByMemberId === NEXT_MONTH_FIXED_BILL_ID
                                ? 'Collected for Next Month'
                                : `Paid by ${resolveMemberName(bill.paidByMemberId, bill.paidByName)}`}{' '}
                            · {bill.category} ·{' '}
                            {isCustomBill
                              ? 'Custom per-member shares'
                              : `Split across ${sharers.length} member(s)`}
                            {!isCustomBill && excludedNames.length > 0
                              ? ` · Exempt: ${excludedNames.join(', ')}`
                              : ''}
                          </p>
                          {customShareSummary && (
                            <p className="text-[11px] font-mono text-teal-700 dark:text-teal-400 mt-0.5 break-words">
                              {customShareSummary}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 mr-1">
                            {formatCurrency(bill.amount, mess.currency)}
                          </span>
                          {isManager && !isLocked && (
                            <button
                              type="button"
                              onClick={() =>
                                isEditingThis ? setEditingBillId(null) : startEditBill(bill)
                              }
                              title="Edit amount, custom shares, or member exemptions"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {isManager && !isLocked && month && (
                            confirmDeleteKey === `bill:${bill.id}` ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingKey === `bill:${bill.id}`}
                                  onClick={async () => {
                                    const key = `bill:${bill.id}`;
                                    setDeletingKey(key);
                                    try {
                                      await deleteFixedBill({
                                        messId: mess.id,
                                        monthId: month.monthId,
                                        billId: bill.id,
                                        title: bill.title,
                                        actor,
                                        actorName,
                                      });
                                      setConfirmDeleteKey(null);
                                    } finally {
                                      setDeletingKey(null);
                                    }
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                                >
                                  {deletingKey === `bill:${bill.id}` ? 'Deleting...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(`bill:${bill.id}`)}
                                title="Delete fixed bill"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      {isEditingThis && isManager && !isLocked && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              maxLength={80}
                              value={editBillTitle}
                              onChange={(e) => setEditBillTitle(e.target.value)}
                              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                            />
                            <input
                              type="number"
                              step="0.01"
                              min="1"
                              readOnly={editBillSplitMode === 'custom'}
                              value={editBillAmount}
                              onChange={(e) => setEditBillAmount(e.target.value)}
                              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums ${
                                editBillSplitMode === 'custom'
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  : 'bg-white dark:bg-slate-900'
                              }`}
                            />
                            <select
                              value={editBillPaidBy}
                              onChange={(e) => setEditBillPaidBy(e.target.value)}
                              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                            >
                              <option value={UNPAID_FIXED_BILL_ID}>
                                To Be Paid (Goes to Settlement)
                              </option>
                              <option value={NEXT_MONTH_FIXED_BILL_ID}>
                                Collected for Next Month
                              </option>
                              {members.map((m) => (
                                <option key={m.id} value={m.id}>
                                  Already paid by {m.displayName}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setEditBillSplitMode('equal')}
                                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                                  editBillSplitMode === 'equal'
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                Equal Split
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditBillSplitMode('custom');
                                  const existingSum = sumShareMap(
                                    editBillCustomShares,
                                    payingMembersList,
                                  );
                                  if (existingSum === 0 && Number(editBillAmount) > 0) {
                                    setEditBillCustomShares(
                                      buildEqualShareStrings(
                                        Number(editBillAmount),
                                        payingMembersList,
                                      ),
                                    );
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                                  editBillSplitMode === 'custom'
                                    ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                Custom per Member (Seat Rent)
                              </button>
                            </div>

                            {editBillSplitMode === 'custom' && Number(editBillAmount) > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditBillCustomShares(
                                    buildEqualShareStrings(
                                      Number(editBillAmount),
                                      payingMembersList,
                                    ),
                                  )
                                }
                                className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                              >
                                Reset Equal
                              </button>
                            )}
                          </div>

                          {editBillSplitMode === 'equal' ? (
                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Uncheck any member who does NOT need to pay this bill:
                              </span>
                              <div className="flex flex-wrap gap-2.5">
                                {payingMembers.map((m) => {
                                  const included = !editBillExcludedIds.includes(m.id);
                                  return (
                                    <label
                                      key={m.id}
                                      className="inline-flex items-center gap-1.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={included}
                                        onChange={() => {
                                          setEditBillExcludedIds((prev) =>
                                            prev.includes(m.id)
                                              ? prev.filter((id) => id !== m.id)
                                              : [...prev, m.id],
                                          );
                                        }}
                                        className="accent-teal-700"
                                      />
                                      <span>{m.displayName}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Customize exact share per member (e.g. higher/lower seat rent):
                              </span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {payingMembersList.map((m) => (
                                  <div key={m.id} className="flex items-center justify-between gap-2">
                                    <span className="text-xs text-slate-800 dark:text-slate-200 truncate">
                                      {m.displayName}
                                    </span>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={editBillCustomShares[m.id] ?? ''}
                                      onChange={(e) => {
                                        const nextMap = {
                                          ...editBillCustomShares,
                                          [m.id]: e.target.value,
                                        };
                                        setEditBillCustomShares(nextMap);
                                        const nextTotal = sumShareMap(nextMap, payingMembersList);
                                        setEditBillAmount(nextTotal > 0 ? String(nextTotal) : '');
                                      }}
                                      placeholder={`0 ${mess.currency}`}
                                      className="w-28 min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-right"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingBillId(null)}
                              className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingBillEdit}
                              onClick={() => void handleSaveBillEdit(bill.id)}
                              className="min-h-[34px] px-3.5 py-1 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                            >
                              {savingBillEdit ? 'Saving...' : 'Save Bill'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* STRICT SELF-ONLY Advance Deposits */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                My Deposits · আমার জমা টাকা
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Members can only submit and manage their own deposits (never for others).
              </p>
            </div>

            {!isLocked && (
              <form onSubmit={handleAddOwnDeposit} className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200 flex items-center">
                    Depositor: <strong className="ml-1.5">{actorName}</strong>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={depAmount}
                    onChange={(e) => setDepAmount(e.target.value)}
                    placeholder={`Amount (${mess.currency})`}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="date"
                    value={depDate}
                    onChange={(e) => setDepDate(e.target.value)}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                  <input
                    type="text"
                    maxLength={200}
                    value={depNote}
                    onChange={(e) => setDepNote(e.target.value)}
                    placeholder="Note (e.g. bKash)"
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer"
                  >
                    Add My Deposit
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {deposits.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No deposits recorded yet.
                </p>
              ) : (
                deposits.map((dep) => {
                  const isOwnDeposit =
                    !isLocked &&
                    dep.createdByUid === actor.uid &&
                    dep.memberId === actor.uid;

                  return (
                    <div key={dep.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {resolveMemberName(dep.memberId, dep.memberName)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {dep.date} {dep.note ? `· ${dep.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatCurrency(dep.amount, mess.currency)}
                        </span>
                        {isOwnDeposit && month && (
                          confirmDeleteKey === `deposit:${dep.id}` ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingKey === `deposit:${dep.id}`}
                                onClick={async () => {
                                  const key = `deposit:${dep.id}`;
                                  setDeletingKey(key);
                                  try {
                                    await deleteDeposit({
                                      messId: mess.id,
                                      monthId: month.monthId,
                                      depositId: dep.id,
                                    });
                                    setConfirmDeleteKey(null);
                                  } finally {
                                    setDeletingKey(null);
                                  }
                                }}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                              >
                                {deletingKey === `deposit:${dep.id}` ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(`deposit:${dep.id}`)}
                              title="Delete my deposit"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 4: AUDIT LOG */}
      {subTab === 'audit' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Immutable Audit Log · হিসাবের ইতিহাস
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every bazaar edit, manager transfer, fixed bill change, and month lock is permanently logged
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs">
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'bazaar', label: 'Bazaar' },
                  { key: 'shared', label: 'Shared Items' },
                  { key: 'bills', label: 'Bills & Deposits' },
                  { key: 'schedule', label: 'Month' },
                  { key: 'members', label: 'Mess & Members' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setAuditCategory(tab.key)}
                  className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                    auditCategory === tab.key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loadingAudit ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">Loading history...</p>
          ) : filteredAuditLogs.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
              {auditLogs.length === 0
                ? 'No audit events yet.'
                : 'No audit events match this category filter.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAuditLogs.map((log) => {
                const timeStr = formatAuditTime(log.createdAt);
                return (
                  <div
                    key={log.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm text-slate-800 dark:text-slate-200">{log.summary}</p>
                      {timeStr && (
                        <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                          {timeStr}
                        </p>
                      )}
                    </div>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 shrink-0">
                      {log.action}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
