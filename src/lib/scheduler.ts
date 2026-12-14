import { MemberBazaarQuota, ScheduledBazaarSlot } from '../types';

export function getMonthDates(monthId: string, startDay = 1): string[] {
  const [y, m] = monthId.split('-').map(Number);
  if (!y || !m) return [];
  const daysInMonth = new Date(y, m, 0).getDate();
  const safeStart = Math.max(1, Math.min(daysInMonth, startDay));
  const dates: string[] = [];
  for (let d = safeStart; d <= daysInMonth; d += 1) {
    dates.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return dates;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface RotationScheduleResult {
  assignments: ScheduledBazaarSlot[];
  quotas: MemberBazaarQuota[];
  maxPeoplePerDate: number;
}

/**
 * Generates a fully automatic round-robin random bazaar schedule:
 * - Each bazaar session covers `daysPerSession` consecutive days (default 2).
 * - Round 1 shuffles all active members randomly.
 * - Round 2 shuffles all active members again in a new random order (avoiding back-to-back repeats)
 *   only after every member finishes Round 1, continuing in rounds until the whole month is covered.
 * - Guarantees at least 2 sessions for 1–2 day turns (or 1 full session for 3+ day turns) per member.
 */
export function generateRandomBazaarSchedule(params: {
  monthId: string;
  members: Array<{ id: string; displayName: string }>;
  startDay?: number;
  daysPerSession?: number;
}): RotationScheduleResult {
  const { monthId, members, startDay = 1, daysPerSession = 2 } = params;
  const availableDates = getMonthDates(monthId, startDay);
  if (availableDates.length === 0 || members.length === 0) {
    return { assignments: [], quotas: [], maxPeoplePerDate: 1 };
  }

  const safeDaysPerSession = Math.max(1, Math.min(15, Math.round(daysPerSession || 2)));

  const sessionCountByMember = new Map<string, number>();
  const dayCountByMember = new Map<string, number>();
  for (const m of members) {
    sessionCountByMember.set(m.id, 0);
    dayCountByMember.set(m.id, 0);
  }

  const nextShuffledRound = (lastMemberId: string) => {
    const shuffled = shuffle(members);
    if (shuffled.length > 1 && shuffled[0].id === lastMemberId) {
      const swapIdx = 1 + Math.floor(Math.random() * (shuffled.length - 1));
      [shuffled[0], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[0]];
    }
    return shuffled;
  };

  const assignments: ScheduledBazaarSlot[] = [];
  const slotCounts = new Array<number>(availableDates.length).fill(0);

  let dateIdx = 0;
  let lastMemberId = '';

  // Phase 1: Rotate all active members in fresh random rounds of `safeDaysPerSession`-day sessions across the month
  while (dateIdx < availableDates.length && assignments.length < 62) {
    const roundMembers = nextShuffledRound(lastMemberId);
    for (const member of roundMembers) {
      if (dateIdx >= availableDates.length || assignments.length >= 62) break;

      const sessionNum = (sessionCountByMember.get(member.id) || 0) + 1;
      const daysForSession = Math.min(
        safeDaysPerSession,
        availableDates.length - dateIdx,
        62 - assignments.length,
      );

      for (let k = 0; k < daysForSession; k += 1) {
        const dIdx = dateIdx + k;
        slotCounts[dIdx] += 1;
        assignments.push({
          date: availableDates[dIdx],
          memberId: member.id,
          memberName: member.displayName,
          turnNumber: sessionNum,
        });
      }

      sessionCountByMember.set(member.id, sessionNum);
      dayCountByMember.set(member.id, (dayCountByMember.get(member.id) || 0) + daysForSession);
      dateIdx += daysForSession;
      lastMemberId = member.id;
    }
  }

  // Phase 2: Ensure every member reaches the minimum session/day guarantee even when
  // active member count exceeds solo capacity for the remaining days of the month.
  const targetMinSessions = safeDaysPerSession <= 2 ? 2 : 1;
  const targetMinDays = Math.min(
    targetMinSessions * safeDaysPerSession,
    availableDates.length,
  );

  for (const member of shuffle(members)) {
    while (
      ((sessionCountByMember.get(member.id) || 0) < targetMinSessions ||
        (dayCountByMember.get(member.id) || 0) < targetMinDays) &&
      assignments.length < 62
    ) {
      const currentDays = dayCountByMember.get(member.id) || 0;
      const neededDays = Math.min(
        safeDaysPerSession,
        Math.max(1, targetMinDays - currentDays),
        availableDates.length,
        62 - assignments.length,
      );

      let bestStart = -1;
      let bestScore = Infinity;

      for (let i = 0; i <= availableDates.length - neededDays; i += 1) {
        let alreadyOnDate = false;
        let score = 0;
        let maxOnWindow = 0;
        for (let k = 0; k < neededDays; k += 1) {
          const d = availableDates[i + k];
          if (assignments.some((a) => a.date === d && a.memberId === member.id)) {
            alreadyOnDate = true;
            break;
          }
          score += slotCounts[i + k];
          if (slotCounts[i + k] > maxOnWindow) maxOnWindow = slotCounts[i + k];
        }
        if (alreadyOnDate || maxOnWindow >= 5) continue;
        if (score < bestScore) {
          bestScore = score;
          bestStart = i;
        }
      }

      if (bestStart < 0) break;

      const nextSession = (sessionCountByMember.get(member.id) || 0) + 1;
      for (let k = 0; k < neededDays; k += 1) {
        const dIdx = bestStart + k;
        slotCounts[dIdx] += 1;
        assignments.push({
          date: availableDates[dIdx],
          memberId: member.id,
          memberName: member.displayName,
          turnNumber: nextSession,
        });
      }
      sessionCountByMember.set(member.id, nextSession);
      dayCountByMember.set(member.id, currentDays + neededDays);
    }
  }

  const quotas: MemberBazaarQuota[] = members.map((m) => ({
    memberId: m.id,
    memberName: m.displayName,
    bazaarCount: sessionCountByMember.get(m.id) || 0,
    datesPerTurn: safeDaysPerSession,
  }));

  const maxPeoplePerDate = Math.max(1, Math.min(5, ...slotCounts));

  return {
    assignments: assignments
      .slice(0, 62)
      .sort((a, b) => a.date.localeCompare(b.date) || a.memberName.localeCompare(b.memberName)),
    quotas,
    maxPeoplePerDate,
  };
}

function parseDateUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return Date.UTC(y, m - 1, d);
}

/**
 * Normalizes a manually built or edited list of bazaar assignments:
 * - Deduplicates (date, memberId) pairs
 * - Sorts chronologically by date then member name
 * - Assigns consecutive turnNumber values per member (adjacent days stay in the same session)
 * - Recomputes per-member quotas and maxPeoplePerDate
 */
export function recomputeScheduleMetadata(params: {
  assignments: ScheduledBazaarSlot[];
  members: Array<{ id: string; displayName: string }>;
  daysPerSession: number;
}): RotationScheduleResult {
  const safeDaysPerSession = Math.max(1, Math.min(15, Math.round(params.daysPerSession || 2)));
  const memberNameMap = new Map(params.members.map((m) => [m.id, m.displayName]));

  const deduped = new Map<string, ScheduledBazaarSlot>();
  for (const slot of params.assignments) {
    if (!slot.date || !slot.memberId) continue;
    const key = `${slot.date}__${slot.memberId}`;
    if (!deduped.has(key)) {
      deduped.set(key, {
        date: slot.date,
        memberId: slot.memberId,
        memberName: memberNameMap.get(slot.memberId) || slot.memberName,
        turnNumber: 1,
      });
    }
  }

  const sorted = Array.from(deduped.values())
    .sort((a, b) => a.date.localeCompare(b.date) || a.memberName.localeCompare(b.memberName))
    .slice(0, 62);

  const lastDateByMember = new Map<string, number>();
  const sessionCountByMember = new Map<string, number>();
  const dateCounts = new Map<string, number>();

  const normalized: ScheduledBazaarSlot[] = sorted.map((slot) => {
    const utcMs = parseDateUtcMs(slot.date);
    const prevMs = lastDateByMember.get(slot.memberId);
    let turnNumber = sessionCountByMember.get(slot.memberId) || 0;
    if (prevMs === undefined || Math.round((utcMs - prevMs) / 86400000) > 1) {
      turnNumber += 1;
    }
    lastDateByMember.set(slot.memberId, utcMs);
    sessionCountByMember.set(slot.memberId, turnNumber);
    dateCounts.set(slot.date, (dateCounts.get(slot.date) || 0) + 1);
    return {
      ...slot,
      turnNumber,
    };
  });

  const quotas: MemberBazaarQuota[] = params.members.map((m) => ({
    memberId: m.id,
    memberName: m.displayName,
    bazaarCount: sessionCountByMember.get(m.id) || 0,
    datesPerTurn: safeDaysPerSession,
  }));

  const maxPeoplePerDate =
    dateCounts.size > 0
      ? Math.max(1, Math.min(5, ...Array.from(dateCounts.values())))
      : 1;

  return {
    assignments: normalized,
    quotas,
    maxPeoplePerDate,
  };
}

