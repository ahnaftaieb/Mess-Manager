import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  AppLanguage,
  BazaarCategory,
  BazaarEntry,
  BazaarItem,
  BazaarSchedulePlan,
  DEFAULT_FIXED_BILL_TEMPLATES,
  DEFAULT_MEAL_TYPES,
  FixedBill,
  FixedBillCategory,
  FixedBillMemberShare,
  FixedBillSplitMode,
  FixedBillTemplate,
  MealLog,
  MealType,
  MemberBazaarQuota,
  MessConfig,
  MessMember,
  NEXT_MONTH_FIXED_BILL_ID,
  ScheduledBazaarSlot,
  SharedItemCategory,
  SharedMessItem,
  UNPAID_FIXED_BILL_ID,
  UserMembership,
} from '../types';
import { handleFirestoreError, OperationType } from './firestoreError';
import { getCurrentMonthStr } from './i18n';

function cleanStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function generateId(prefix = ''): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return prefix ? `${prefix}_${ts}_${rand}` : `${ts}_${rand}`;
}

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function sanitizeItems(items?: BazaarItem[]): BazaarItem[] {
  if (!items || items.length === 0) return [];
  return items
    .slice(0, 40)
    .map((item) => ({
      name: cleanStr(item.name || '', 80),
      quantity: cleanStr(item.quantity || '', 40),
      price: Math.round((Number(item.price) || 0) * 100) / 100,
    }))
    .filter((item) => item.name.length > 0 && item.price > 0);
}

const VALID_BILL_CATEGORIES: FixedBillCategory[] = [
  'rent',
  'cook',
  'gas',
  'electricity',
  'wifi',
  'water',
  'other',
];

function sanitizeCustomShares(shares?: FixedBillMemberShare[]): FixedBillMemberShare[] {
  if (!shares || shares.length === 0) return [];
  const byMember = new Map<string, number>();
  for (const s of shares.slice(0, 30)) {
    const safeMemberId = cleanStr(s.memberId || '', 128).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeMemberId) continue;
    const amt = Math.max(0, Math.min(1000000, Math.round((Number(s.amount) || 0) * 100) / 100));
    byMember.set(safeMemberId, amt);
  }
  return Array.from(byMember.entries()).map(([memberId, amount]) => ({ memberId, amount }));
}

function sanitizeFixedBillTemplates(templates?: FixedBillTemplate[]): FixedBillTemplate[] {
  if (!templates || templates.length === 0) return [];
  return templates
    .slice(0, 20)
    .map((tpl, idx) => {
      const safeId =
        cleanStr(tpl.id || '', 40).replace(/[^a-zA-Z0-9_-]/g, '') || `bill_${idx + 1}`;
      const category = VALID_BILL_CATEGORIES.includes(tpl.category) ? tpl.category : 'other';
      const splitMode: FixedBillSplitMode = tpl.splitMode === 'custom' ? 'custom' : 'equal';
      const cleanShares = splitMode === 'custom' ? sanitizeCustomShares(tpl.customShares) : [];
      const customTotal =
        cleanShares.length > 0
          ? Math.round(cleanShares.reduce((sum, s) => sum + s.amount, 0) * 100) / 100
          : 0;
      const defaultAmount = Math.max(
        0,
        Math.min(
          1000000,
          splitMode === 'custom' && customTotal > 0
            ? customTotal
            : Math.round((Number(tpl.defaultAmount) || 0) * 100) / 100,
        ),
      );
      const item: FixedBillTemplate = {
        id: safeId,
        title: cleanStr(tpl.title || '', 80),
        defaultAmount,
        category,
        splitMode,
      };
      if (cleanShares.length > 0) {
        item.customShares = cleanShares;
      }
      return item;
    })
    .filter((tpl) => tpl.title.length > 0);
}

function sanitizeExcludedMemberIds(ids?: string[]): string[] {
  if (!ids || ids.length === 0) return [];
  return Array.from(
    new Set(
      ids
        .slice(0, 30)
        .map((id) => cleanStr(id, 128).replace(/[^a-zA-Z0-9_-]/g, ''))
        .filter(Boolean),
    ),
  );
}

export async function syncUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: cleanStr(user.displayName || 'Mess Member', 80),
        email: cleanStr(user.email || '', 160),
        photoURL: cleanStr(user.photoURL || '', 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: cleanStr(user.displayName || 'Mess Member', 80),
        email: cleanStr(user.email || '', 160),
        photoURL: cleanStr(user.photoURL || '', 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserMemberships(uid: string): Promise<UserMembership[]> {
  const path = `users/${uid}/memberships`;
  try {
    const q = query(collection(db, 'users', uid, 'memberships'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserMembership);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMess(params: {
  user: User;
  messName: string;
  currency: string;
  language: AppLanguage;
  displayName?: string;
}): Promise<string> {
  const { user, messName, currency, language, displayName } = params;
  const messId = generateId('mess');
  const inviteCode = generateInviteCode();
  const activeMonth = getCurrentMonthStr();
  const safeName = cleanStr(messName, 80) || 'My Mess';
  const safeCurrency = cleanStr(currency, 6) || '৳';
  const safeCreatorName = cleanStr(displayName || user.displayName || '', 60) || 'Manager';

  const messPath = `messes/${messId}`;
  try {
    await setDoc(doc(db, 'messes', messId), {
      name: safeName,
      inviteCode,
      managerUid: user.uid,
      currency: safeCurrency,
      language,
      activeMonth,
      mealCutoffEnabled: false,
      lockPastMealEdits: false,
      lunchCutoffHour: 10,
      dinnerCutoffHour: 18,
      mealTypes: DEFAULT_MEAL_TYPES,
      fixedBillTemplates: DEFAULT_FIXED_BILL_TEMPLATES,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch = writeBatch(db);

    batch.set(doc(db, 'invites', inviteCode), {
      messId,
      messName: safeName,
      managerUid: user.uid,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'messes', messId, 'members', user.uid), {
      uid: user.uid,
      displayName: safeCreatorName,
      role: 'manager',
      active: true,
      isOfflineMember: false,
      exemptFromFixedBills: false,
      mealPaused: false,
      defaultLunchTypeId: 'sabji',
      defaultDinnerTypeId: 'dim',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'messes', messId, 'months', activeMonth), {
      monthId: activeMonth,
      status: 'open',
      openingCarryForward: 0,
      notes: '',
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', user.uid, 'memberships', messId), {
      messId,
      messName: safeName,
      role: 'manager',
      joinedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'messes', messId, 'months', activeMonth, 'auditLogs', generateId('log')), {
      action: 'MESS_CREATED',
      summary: `${safeCreatorName} created mess "${safeName}"`,
      actorUid: user.uid,
      actorName: safeCreatorName,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return messId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, messPath);
  }
}

export async function joinMessByInvite(
  user: User,
  rawCode: string,
  preferredName?: string,
): Promise<string> {
  const code = cleanStr(rawCode.toUpperCase().replace(/[^A-Z0-9]/g, ''), 12);
  if (!code) throw new Error('Please enter a valid invite code.');

  const invitePath = `invites/${code}`;
  let messId = '';
  let messName = '';
  let managerUid = '';

  try {
    const inviteSnap = await getDoc(doc(db, 'invites', code));
    if (!inviteSnap.exists()) {
      throw new Error('Invite code not found. Double-check with your mess manager.');
    }
    const data = inviteSnap.data() as { messId: string; messName: string; managerUid: string };
    messId = data.messId;
    messName = data.messName;
    managerUid = data.managerUid;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Invite code not found')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, invitePath);
  }

  const memberPath = `messes/${messId}/members/${user.uid}`;
  const safeDisplayName =
    cleanStr(preferredName || '', 60) || cleanStr(user.displayName || '', 60) || 'Member';
  try {
    const [existingMember, existingMembership] = await Promise.all([
      getDoc(doc(db, 'messes', messId, 'members', user.uid)),
      getDoc(doc(db, 'users', user.uid, 'memberships', messId)),
    ]);
    const role = managerUid === user.uid ? 'manager' : 'member';
    const batch = writeBatch(db);
    let hasWrites = false;

    if (!existingMember.exists()) {
      batch.set(doc(db, 'messes', messId, 'members', user.uid), {
        uid: user.uid,
        displayName: safeDisplayName,
        role,
        active: true,
        isOfflineMember: false,
        exemptFromFixedBills: false,
        mealPaused: false,
        defaultLunchTypeId: 'sabji',
        defaultDinnerTypeId: 'dim',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!existingMembership.exists()) {
      batch.set(doc(db, 'users', user.uid, 'memberships', messId), {
        messId,
        messName: cleanStr(messName, 80) || 'My Mess',
        role,
        joinedAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
    return messId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export async function transferManagerRole(params: {
  messId: string;
  monthId: string;
  currentManagerUid: string;
  currentManagerName: string;
  targetMember: MessMember;
}): Promise<void> {
  const { messId, monthId, currentManagerUid, currentManagerName, targetMember } = params;
  if (targetMember.isOfflineMember || !targetMember.uid) {
    throw new Error('Only a signed-in member with an active account can become Mess Manager.');
  }
  if (targetMember.uid === currentManagerUid) return;

  const path = `messes/${messId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', messId), {
      managerUid: targetMember.uid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'messes', messId, 'members', currentManagerUid), {
      role: 'member',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'messes', messId, 'members', targetMember.id), {
      role: 'manager',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'messes', messId, 'months', monthId, 'auditLogs', generateId('log')), {
      action: 'MANAGER_TRANSFERRED',
      summary: `${cleanStr(currentManagerName, 40)} transferred Mess Manager role to ${cleanStr(targetMember.displayName, 40)}`,
      actorUid: currentManagerUid,
      actorName: cleanStr(currentManagerName, 60),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addOfflineMember(
  messId: string,
  displayName: string,
): Promise<void> {
  const memberId = generateId('offline');
  const path = `messes/${messId}/members/${memberId}`;
  try {
    await setDoc(doc(db, 'messes', messId, 'members', memberId), {
      uid: '',
      displayName: cleanStr(displayName, 60),
      role: 'member',
      active: true,
      isOfflineMember: true,
      exemptFromFixedBills: false,
      mealPaused: false,
      defaultLunchTypeId: 'sabji',
      defaultDinnerTypeId: 'dim',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemberProfile(params: {
  messId: string;
  memberId: string;
  displayName: string;
  active?: boolean;
  exemptFromFixedBills?: boolean;
  mealPaused?: boolean;
  defaultLunchTypeId?: string;
  defaultDinnerTypeId?: string;
}): Promise<void> {
  const safeDisplayName = cleanStr(params.displayName, 60);
  if (!safeDisplayName) {
    throw new Error('Member name cannot be empty.');
  }
  const path = `messes/${params.messId}/members/${params.memberId}`;
  try {
    const payload: Record<string, unknown> = {
      displayName: safeDisplayName,
      updatedAt: serverTimestamp(),
    };
    if (typeof params.active === 'boolean') payload.active = params.active;
    if (typeof params.exemptFromFixedBills === 'boolean') {
      payload.exemptFromFixedBills = params.exemptFromFixedBills;
    }
    if (typeof params.mealPaused === 'boolean') {
      payload.mealPaused = params.mealPaused;
    }
    if (params.defaultLunchTypeId !== undefined) {
      payload.defaultLunchTypeId = cleanStr(params.defaultLunchTypeId, 40);
    }
    if (params.defaultDinnerTypeId !== undefined) {
      payload.defaultDinnerTypeId = cleanStr(params.defaultDinnerTypeId, 40);
    }
    await updateDoc(doc(db, 'messes', params.messId, 'members', params.memberId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleMemberMealPaused(params: {
  messId: string;
  monthId?: string;
  member: MessMember;
  mealPaused: boolean;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/members/${params.member.id}`;
  const safeActorName = cleanStr(params.actorName, 60) || 'Member';
  const safeMemberName = cleanStr(params.member.displayName, 60) || 'Member';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
      mealPaused: params.mealPaused,
      updatedAt: serverTimestamp(),
    });
    if (params.monthId) {
      batch.set(
        doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
        {
          action: params.mealPaused ? 'MEMBER_MEAL_PAUSED' : 'MEMBER_MEAL_RESUMED',
          summary: cleanStr(
            params.mealPaused
              ? `${safeActorName} marked ${safeMemberName} as Away (meals paused)`
              : `${safeActorName} resumed meals for ${safeMemberName}`,
            300,
          ),
          actorUid: params.actor.uid,
          actorName: safeActorName,
          createdAt: serverTimestamp(),
        },
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function renameMessMember(params: {
  messId: string;
  monthId: string;
  member: MessMember;
  newName: string;
  actor: User;
  actorName: string;
}): Promise<string> {
  const safeNewName = cleanStr(params.newName, 60);
  if (!safeNewName) {
    throw new Error('Please enter a valid member name.');
  }
  const previousName = cleanStr(params.member.displayName, 60) || 'Member';
  if (safeNewName === previousName) {
    return safeNewName;
  }

  const path = `messes/${params.messId}/members/${params.member.id}`;
  const safeActorName = cleanStr(params.actorName, 60) || 'Manager';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
      displayName: safeNewName,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'MEMBER_RENAMED',
        summary: cleanStr(
          `${safeActorName} renamed member "${previousName}" to "${safeNewName}"`,
          300,
        ),
        actorUid: params.actor.uid,
        actorName: safeActorName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
    return safeNewName;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeOfflineMember(messId: string, memberId: string): Promise<void> {
  const path = `messes/${messId}/members/${memberId}`;
  try {
    await deleteDoc(doc(db, 'messes', messId, 'members', memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeMemberFromMess(params: {
  messId: string;
  monthId: string;
  member: MessMember;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/members/${params.member.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messes', params.messId, 'members', params.member.id));
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'MEMBER_REMOVED',
        summary: `${cleanStr(params.actorName, 60)} removed ${cleanStr(params.member.displayName, 40)} from the mess`,
        actorUid: params.actor.uid,
        actorName: cleanStr(params.actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function leaveMessWorkspace(params: {
  messId: string;
  monthId: string;
  user: User;
  memberName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/members/${params.user.uid}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'MEMBER_LEFT',
        summary: `${cleanStr(params.memberName, 60)} left the mess`,
        actorUid: params.user.uid,
        actorName: cleanStr(params.memberName, 60),
        createdAt: serverTimestamp(),
      },
    );
    batch.delete(doc(db, 'messes', params.messId, 'members', params.user.uid));
    batch.delete(doc(db, 'users', params.user.uid, 'memberships', params.messId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function mergeOfflineMemberIntoAccount(params: {
  messId: string;
  monthId: string;
  offlineMember: MessMember;
  targetMember: MessMember;
  mealLogs: MealLog[];
  fixedBills: FixedBill[];
  bazaarSchedule: BazaarSchedulePlan | null;
  actor: User;
  actorName: string;
}): Promise<{ migratedMeals: number; updatedBills: number }> {
  const {
    messId,
    monthId,
    offlineMember,
    targetMember,
    mealLogs,
    fixedBills,
    bazaarSchedule,
    actor,
    actorName,
  } = params;
  const path = `messes/${messId}/members/${offlineMember.id}`;
  try {
    const batch = writeBatch(db);
    const targetLogsByDate = new Map<string, MealLog>();
    for (const log of mealLogs) {
      if (log.memberId === targetMember.id) {
        targetLogsByDate.set(log.date, log);
      }
    }

    let migratedMeals = 0;
    for (const log of mealLogs) {
      if (log.memberId !== offlineMember.id) continue;
      migratedMeals += 1;
      const existingTarget = targetLogsByDate.get(log.date);
      const targetRef = doc(
        db,
        'messes',
        messId,
        'months',
        monthId,
        'mealLogs',
        `${log.date}_${targetMember.id}`,
      );
      if (existingTarget) {
        batch.update(targetRef, {
          lunchQty: Math.min(10, (existingTarget.lunchQty || 0) + (log.lunchQty || 0)),
          dinnerQty: Math.min(10, (existingTarget.dinnerQty || 0) + (log.dinnerQty || 0)),
          updatedByUid: actor.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(targetRef, {
          date: log.date,
          memberId: targetMember.id,
          lunchTypeId: log.lunchTypeId,
          lunchQty: log.lunchQty || 0,
          dinnerTypeId: log.dinnerTypeId,
          dinnerQty: log.dinnerQty || 0,
          breakfastQty: 0,
          guestWeight: 0,
          guestNote: '',
          updatedByUid: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.delete(doc(db, 'messes', messId, 'months', monthId, 'mealLogs', log.id));
    }

    let updatedBills = 0;
    for (const bill of fixedBills) {
      const paidMatch = bill.paidByMemberId === offlineMember.id;
      const excludedMatch = (bill.excludedMemberIds || []).includes(offlineMember.id);
      const customMatch = (bill.customShares || []).some((s) => s.memberId === offlineMember.id);
      if (!paidMatch && !excludedMatch && !customMatch) continue;
      updatedBills += 1;
      const nextExcluded = Array.from(
        new Set(
          (bill.excludedMemberIds || []).map((id) =>
            id === offlineMember.id ? targetMember.id : id,
          ),
        ),
      );
      const mergedShareMap = new Map<string, number>();
      for (const s of bill.customShares || []) {
        const key = s.memberId === offlineMember.id ? targetMember.id : s.memberId;
        mergedShareMap.set(key, Math.round(((mergedShareMap.get(key) || 0) + s.amount) * 100) / 100);
      }
      const nextCustomShares = Array.from(mergedShareMap.entries()).map(([memberId, amount]) => ({
        memberId,
        amount,
      }));
      batch.update(doc(db, 'messes', messId, 'months', monthId, 'fixedBills', bill.id), {
        paidByMemberId: paidMatch ? targetMember.id : bill.paidByMemberId,
        paidByName: paidMatch ? cleanStr(targetMember.displayName, 60) : bill.paidByName,
        excludedMemberIds: nextExcluded,
        customShares: nextCustomShares,
        updatedAt: serverTimestamp(),
      });
    }

    if (bazaarSchedule) {
      const hasQuota = bazaarSchedule.quotas.some((q) => q.memberId === offlineMember.id);
      const hasAssign = bazaarSchedule.assignments.some((a) => a.memberId === offlineMember.id);
      if (hasQuota || hasAssign) {
        const nextQuotas = bazaarSchedule.quotas.map((q) =>
          q.memberId === offlineMember.id
            ? { ...q, memberId: targetMember.id, memberName: cleanStr(targetMember.displayName, 60) }
            : q,
        );
        const nextAssignments = bazaarSchedule.assignments.map((a) =>
          a.memberId === offlineMember.id
            ? { ...a, memberId: targetMember.id, memberName: cleanStr(targetMember.displayName, 60) }
            : a,
        );
        batch.update(doc(db, 'messes', messId, 'months', monthId, 'bazaarSchedule', 'plan'), {
          quotas: nextQuotas,
          assignments: nextAssignments,
          updatedByUid: actor.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.delete(doc(db, 'messes', messId, 'members', offlineMember.id));
    batch.set(
      doc(db, 'messes', messId, 'months', monthId, 'auditLogs', generateId('log')),
      {
        action: 'OFFLINE_MEMBER_MERGED',
        summary: `${cleanStr(actorName, 60)} merged offline profile "${cleanStr(offlineMember.displayName, 40)}" into ${cleanStr(targetMember.displayName, 40)} (${migratedMeals} meal log(s))`,
        actorUid: actor.uid,
        actorName: cleanStr(actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
    return { migratedMeals, updatedBills };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureMonthExists(
  messId: string,
  monthId: string,
  user: User,
): Promise<void> {
  const path = `messes/${messId}/months/${monthId}`;
  try {
    const ref = doc(db, 'messes', messId, 'months', monthId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        monthId,
        status: 'open',
        openingCarryForward: 0,
        notes: '',
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMessSettings(params: {
  messId: string;
  name: string;
  currency: string;
  language: AppLanguage;
  activeMonth: string;
  mealCutoffEnabled: boolean;
  lockPastMealEdits?: boolean;
  lunchCutoffHour: number;
  dinnerCutoffHour: number;
  mealTypes: MealType[];
  fixedBillTemplates?: FixedBillTemplate[];
}): Promise<void> {
  const path = `messes/${params.messId}`;
  try {
    const sanitizedTypes = params.mealTypes.slice(0, 12).map((mt) => ({
      id: cleanStr(mt.id, 30),
      labelBn: cleanStr(mt.labelBn, 30),
      labelEn: cleanStr(mt.labelEn, 30),
      weight: Number(mt.weight) || 1,
    }));
    const payload: Record<string, unknown> = {
      name: cleanStr(params.name, 80),
      currency: cleanStr(params.currency, 6),
      language: params.language,
      activeMonth: params.activeMonth,
      mealCutoffEnabled: params.mealCutoffEnabled,
      lockPastMealEdits: Boolean(params.lockPastMealEdits),
      lunchCutoffHour: Math.min(23, Math.max(0, Math.round(params.lunchCutoffHour))),
      dinnerCutoffHour: Math.min(23, Math.max(0, Math.round(params.dinnerCutoffHour))),
      mealTypes: sanitizedTypes,
      updatedAt: serverTimestamp(),
    };
    if (params.fixedBillTemplates !== undefined) {
      payload.fixedBillTemplates = sanitizeFixedBillTemplates(params.fixedBillTemplates);
    }
    await updateDoc(doc(db, 'messes', params.messId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMessFixedBillTemplates(
  messId: string,
  templates: FixedBillTemplate[],
): Promise<void> {
  const path = `messes/${messId}`;
  try {
    await updateDoc(doc(db, 'messes', messId), {
      fixedBillTemplates: sanitizeFixedBillTemplates(templates),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * STRICT SELF-ONLY: Logged-in user can only submit bazaar for their own account.
 */
export async function addBazaarEntry(params: {
  messId: string;
  monthId: string;
  date: string;
  amount: number;
  note: string;
  items?: BazaarItem[];
  category: BazaarCategory;
  actor: User;
  actorName: string;
}): Promise<void> {
  const entryId = generateId('baz');
  const path = `messes/${params.messId}/months/${params.monthId}/bazaar/${entryId}`;
  const cleanItems = sanitizeItems(params.items);
  const safeName = cleanStr(params.actorName, 60);

  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      memberId: params.actor.uid,
      memberName: safeName,
      date: params.date,
      amount: Math.round(params.amount * 100) / 100,
      note: cleanStr(params.note, 300),
      category: params.category,
      status: 'approved',
      createdByUid: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanItems.length > 0) {
      payload.items = cleanItems;
    }

    batch.set(doc(db, 'messes', params.messId, 'months', params.monthId, 'bazaar', entryId), payload);
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'BAZAAR_ADDED',
        summary: `${safeName} submitted own bazaar ${params.amount} (${params.date})${cleanItems.length > 0 ? ` · ${cleanItems.length} items` : ''}`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * STRICT SELF-ONLY: Only original logged-in creator can edit their own bazaar entry.
 */
export async function updateBazaarEntry(params: {
  messId: string;
  monthId: string;
  entryId: string;
  date: string;
  amount: number;
  note: string;
  items?: BazaarItem[];
  category: BazaarCategory;
  status: 'approved' | 'flagged';
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/bazaar/${params.entryId}`;
  const cleanItems = sanitizeItems(params.items);
  const safeName = cleanStr(params.actorName, 60);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId, 'bazaar', params.entryId), {
      date: params.date,
      amount: Math.round(params.amount * 100) / 100,
      note: cleanStr(params.note, 300),
      items: cleanItems,
      category: params.category,
      status: params.status,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'BAZAAR_UPDATED',
        summary: `${safeName} updated own bazaar (${params.date}, ${params.amount})`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleBazaarFlag(params: {
  messId: string;
  monthId: string;
  entry: BazaarEntry;
  reason?: string;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/bazaar/${params.entry.id}`;
  const nextStatus = params.entry.status === 'flagged' ? 'approved' : 'flagged';
  const safeReason = cleanStr(params.reason || '', 200);
  const safeName = cleanStr(params.actorName, 60);
  if (nextStatus === 'flagged' && safeReason.length < 2) {
    throw new Error('Please enter a short reason before flagging an entry.');
  }
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId, 'bazaar', params.entry.id), {
      status: nextStatus,
      flagReason: nextStatus === 'flagged' ? safeReason : '',
      flaggedByUid: nextStatus === 'flagged' ? params.actor.uid : '',
      flaggedByName: nextStatus === 'flagged' ? safeName : '',
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: nextStatus === 'flagged' ? 'BAZAAR_FLAGGED' : 'BAZAAR_APPROVED',
        summary:
          nextStatus === 'flagged'
            ? `${safeName} flagged ${params.entry.memberName}'s ${params.entry.amount} entry (${safeReason})`
            : `${safeName} approved ${params.entry.memberName}'s ${params.entry.amount} entry`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBazaarEntry(params: {
  messId: string;
  monthId: string;
  entry: BazaarEntry;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/bazaar/${params.entry.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messes', params.messId, 'months', params.monthId, 'bazaar', params.entry.id));
    const safeActorName = cleanStr(params.actorName, 60);
    const isSelfDelete = params.entry.memberId === params.actor.uid;
    const summary = isSelfDelete
      ? `${safeActorName} deleted own bazaar entry (${params.entry.amount})`
      : `${safeActorName} (Manager) cleared ${cleanStr(params.entry.memberName, 60)}'s bazaar entry (${params.entry.amount} on ${params.entry.date})`;

    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'BAZAAR_DELETED',
        summary: cleanStr(summary, 300),
        actorUid: params.actor.uid,
        actorName: safeActorName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveBazaarSchedule(params: {
  messId: string;
  monthId: string;
  datesPerTurn: number;
  maxPeoplePerDate: number;
  quotas: MemberBazaarQuota[];
  assignments: ScheduledBazaarSlot[];
  actor: User;
  actorName: string;
  existingPlan: BazaarSchedulePlan | null;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/bazaarSchedule/plan`;
  try {
    const ref = doc(db, 'messes', params.messId, 'months', params.monthId, 'bazaarSchedule', 'plan');
    const sanitizedQuotas = params.quotas.slice(0, 30).map((q) => ({
      memberId: q.memberId,
      memberName: cleanStr(q.memberName, 60),
      bazaarCount: Math.max(0, Math.round(q.bazaarCount)),
      datesPerTurn: Math.max(1, Math.round(q.datesPerTurn)),
    }));
    const sanitizedAssignments = params.assignments.slice(0, 62).map((a) => ({
      date: a.date,
      memberId: a.memberId,
      memberName: cleanStr(a.memberName, 60),
      turnNumber: Math.max(1, Math.round(a.turnNumber)),
    }));

    const existsInDb = params.existingPlan ? true : (await getDoc(ref)).exists();

    if (!existsInDb) {
      await setDoc(ref, {
        monthId: params.monthId,
        datesPerTurn: Math.max(1, Math.min(15, Math.round(params.datesPerTurn))),
        maxPeoplePerDate: Math.max(1, Math.min(5, Math.round(params.maxPeoplePerDate))),
        quotas: sanitizedQuotas,
        assignments: sanitizedAssignments,
        updatedByUid: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        datesPerTurn: Math.max(1, Math.min(15, Math.round(params.datesPerTurn))),
        maxPeoplePerDate: Math.max(1, Math.min(5, Math.round(params.maxPeoplePerDate))),
        quotas: sanitizedQuotas,
        assignments: sanitizedAssignments,
        updatedByUid: params.actor.uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setDailyMenu(params: {
  messId: string;
  monthId: string;
  date: string;
  lunchTypeId: string;
  dinnerTypeId: string;
  note?: string;
  actorUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/dailyMenus/${params.date}`;
  try {
    const ref = doc(db, 'messes', params.messId, 'months', params.monthId, 'dailyMenus', params.date);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        date: params.date,
        lunchTypeId: cleanStr(params.lunchTypeId, 40),
        dinnerTypeId: cleanStr(params.dinnerTypeId, 40),
        note: cleanStr(params.note || '', 160),
        updatedByUid: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        lunchTypeId: cleanStr(params.lunchTypeId, 40),
        dinnerTypeId: cleanStr(params.dinnerTypeId, 40),
        note: cleanStr(params.note || '', 160),
        updatedByUid: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMealLog(params: {
  messId: string;
  monthId: string;
  date: string;
  memberId: string;
  lunchTypeId: string;
  lunchQty: number;
  dinnerTypeId: string;
  dinnerQty: number;
  actorUid: string;
  existingLog?: MealLog;
}): Promise<void> {
  const logId = `${params.date}_${params.memberId}`;
  const path = `messes/${params.messId}/months/${params.monthId}/mealLogs/${logId}`;
  try {
    const ref = doc(db, 'messes', params.messId, 'months', params.monthId, 'mealLogs', logId);
    const existsInDb = params.existingLog ? true : (await getDoc(ref)).exists();
    if (!existsInDb) {
      await setDoc(ref, {
        date: params.date,
        memberId: params.memberId,
        lunchTypeId: cleanStr(params.lunchTypeId, 40),
        lunchQty: Math.max(0, Math.min(10, params.lunchQty)),
        dinnerTypeId: cleanStr(params.dinnerTypeId, 40),
        dinnerQty: Math.max(0, Math.min(10, params.dinnerQty)),
        breakfastQty: 0,
        guestWeight: 0,
        guestNote: '',
        updatedByUid: params.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        lunchTypeId: cleanStr(params.lunchTypeId, 40),
        lunchQty: Math.max(0, Math.min(10, params.lunchQty)),
        dinnerTypeId: cleanStr(params.dinnerTypeId, 40),
        dinnerQty: Math.max(0, Math.min(10, params.dinnerQty)),
        breakfastQty: 0,
        guestWeight: 0,
        guestNote: '',
        updatedByUid: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveDayMealLogsBatch(params: {
  messId: string;
  monthId: string;
  date: string;
  entries: Array<{
    memberId: string;
    lunchTypeId: string;
    lunchQty: number;
    dinnerTypeId: string;
    dinnerQty: number;
    existingLog?: MealLog;
  }>;
  actorUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/mealLogs`;
  if (params.entries.length === 0) return;
  try {
    const existenceChecks = await Promise.all(
      params.entries.map(async (entry) => {
        const logId = `${params.date}_${entry.memberId}`;
        const ref = doc(db, 'messes', params.messId, 'months', params.monthId, 'mealLogs', logId);
        const existsInDb = entry.existingLog ? true : (await getDoc(ref)).exists();
        return { entry, ref, existsInDb };
      }),
    );

    const batch = writeBatch(db);
    for (const { entry, ref, existsInDb } of existenceChecks) {
      if (!existsInDb) {
        batch.set(ref, {
          date: params.date,
          memberId: entry.memberId,
          lunchTypeId: cleanStr(entry.lunchTypeId, 40),
          lunchQty: Math.max(0, Math.min(10, entry.lunchQty)),
          dinnerTypeId: cleanStr(entry.dinnerTypeId, 40),
          dinnerQty: Math.max(0, Math.min(10, entry.dinnerQty)),
          breakfastQty: 0,
          guestWeight: 0,
          guestNote: '',
          updatedByUid: params.actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(ref, {
          lunchTypeId: cleanStr(entry.lunchTypeId, 40),
          lunchQty: Math.max(0, Math.min(10, entry.lunchQty)),
          dinnerTypeId: cleanStr(entry.dinnerTypeId, 40),
          dinnerQty: Math.max(0, Math.min(10, entry.dinnerQty)),
          breakfastQty: 0,
          guestWeight: 0,
          guestNote: '',
          updatedByUid: params.actorUid,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export type FixedBillCollectionStatus = 'unpaid' | 'next_month';

function resolveFixedBillPayerFields(
  paidByMember?: MessMember | null,
  collectionStatus: FixedBillCollectionStatus = 'unpaid',
): { paidByMemberId: string; paidByName: string } {
  if (paidByMember) {
    return {
      paidByMemberId: paidByMember.id,
      paidByName: cleanStr(paidByMember.displayName, 60),
    };
  }
  if (collectionStatus === 'next_month') {
    return {
      paidByMemberId: NEXT_MONTH_FIXED_BILL_ID,
      paidByName: 'Collected for Next Month',
    };
  }
  return {
    paidByMemberId: UNPAID_FIXED_BILL_ID,
    paidByName: 'To Be Paid',
  };
}

export async function addFixedBill(params: {
  messId: string;
  monthId: string;
  title: string;
  amount: number;
  paidByMember?: MessMember | null;
  collectionStatus?: FixedBillCollectionStatus;
  category: FixedBillCategory;
  splitMode?: FixedBillSplitMode;
  customShares?: FixedBillMemberShare[];
  excludedMemberIds?: string[];
  actor: User;
  actorName: string;
}): Promise<void> {
  const billId = generateId('bill');
  const path = `messes/${params.messId}/months/${params.monthId}/fixedBills/${billId}`;
  const excludedIds = sanitizeExcludedMemberIds(params.excludedMemberIds);
  const splitMode: FixedBillSplitMode = params.splitMode === 'custom' ? 'custom' : 'equal';
  const cleanShares = splitMode === 'custom' ? sanitizeCustomShares(params.customShares) : [];
  const { paidByMemberId, paidByName } = resolveFixedBillPayerFields(
    params.paidByMember,
    params.collectionStatus,
  );
  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      title: cleanStr(params.title, 80),
      amount: Math.round(params.amount * 100) / 100,
      paidByMemberId,
      paidByName,
      category: params.category,
      splitMode,
      createdByUid: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanShares.length > 0) {
      payload.customShares = cleanShares;
    }
    if (excludedIds.length > 0) {
      payload.excludedMemberIds = excludedIds;
    }
    batch.set(doc(db, 'messes', params.messId, 'months', params.monthId, 'fixedBills', billId), payload);
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'FIXED_BILL_ADDED',
        summary: `${cleanStr(params.actorName, 60)} added fixed bill "${cleanStr(params.title, 40)}" (${params.amount}${splitMode === 'custom' ? ', custom shares' : ''})`,
        actorUid: params.actor.uid,
        actorName: cleanStr(params.actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFixedBill(params: {
  messId: string;
  monthId: string;
  billId: string;
  title: string;
  amount: number;
  paidByMember?: MessMember | null;
  collectionStatus?: FixedBillCollectionStatus;
  category: FixedBillCategory;
  splitMode?: FixedBillSplitMode;
  customShares?: FixedBillMemberShare[];
  excludedMemberIds: string[];
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/fixedBills/${params.billId}`;
  const excludedIds = sanitizeExcludedMemberIds(params.excludedMemberIds);
  const splitMode: FixedBillSplitMode = params.splitMode === 'custom' ? 'custom' : 'equal';
  const cleanShares = splitMode === 'custom' ? sanitizeCustomShares(params.customShares) : [];
  const { paidByMemberId, paidByName } = resolveFixedBillPayerFields(
    params.paidByMember,
    params.collectionStatus,
  );
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId, 'fixedBills', params.billId), {
      title: cleanStr(params.title, 80),
      amount: Math.round(params.amount * 100) / 100,
      paidByMemberId,
      paidByName,
      category: params.category,
      splitMode,
      customShares: cleanShares,
      excludedMemberIds: excludedIds,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'FIXED_BILL_UPDATED',
        summary: `${cleanStr(params.actorName, 60)} updated fixed bill "${cleanStr(params.title, 40)}" (${params.amount}${splitMode === 'custom' ? ', custom shares' : ''})`,
        actorUid: params.actor.uid,
        actorName: cleanStr(params.actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function applyRecurringFixedBills(params: {
  messId: string;
  monthId: string;
  templates: FixedBillTemplate[];
  existingBills: FixedBill[];
  paidByMember?: MessMember | null;
  collectionStatus?: FixedBillCollectionStatus;
  actor: User;
  actorName: string;
}): Promise<number> {
  const existingTitles = new Set(params.existingBills.map((b) => b.title.trim().toLowerCase()));
  const toApply = sanitizeFixedBillTemplates(params.templates).filter(
    (tpl) => tpl.defaultAmount > 0 && !existingTitles.has(tpl.title.trim().toLowerCase()),
  );
  if (toApply.length === 0) return 0;

  const path = `messes/${params.messId}/months/${params.monthId}/fixedBills`;
  const { paidByMemberId, paidByName } = resolveFixedBillPayerFields(
    params.paidByMember,
    params.collectionStatus,
  );
  try {
    const batch = writeBatch(db);
    for (const tpl of toApply) {
      const billId = generateId('bill');
      const payload: Record<string, unknown> = {
        title: tpl.title,
        amount: tpl.defaultAmount,
        paidByMemberId,
        paidByName,
        category: tpl.category,
        splitMode: tpl.splitMode || 'equal',
        excludedMemberIds: [],
        createdByUid: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (tpl.splitMode === 'custom' && tpl.customShares && tpl.customShares.length > 0) {
        payload.customShares = tpl.customShares;
      }
      batch.set(doc(db, 'messes', params.messId, 'months', params.monthId, 'fixedBills', billId), payload);
    }
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'RECURRING_BILLS_APPLIED',
        summary: `${cleanStr(params.actorName, 60)} applied ${toApply.length} recurring fixed bills to ${params.monthId}`,
        actorUid: params.actor.uid,
        actorName: cleanStr(params.actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
    return toApply.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function getPreviousMonthStr(monthId: string): string {
  const [yStr, mStr] = monthId.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return monthId;
  }
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
}

export async function loadPreviousOrDefaultFixedBills(params: {
  messId: string;
  monthId: string;
  templates?: FixedBillTemplate[];
  existingBills: FixedBill[];
  actor: User;
  actorName: string;
}): Promise<{ addedCount: number; source: 'previous_month' | 'defaults' | 'none' }> {
  const prevMonthId = getPreviousMonthStr(params.monthId);
  const existingTitles = new Set(params.existingBills.map((b) => b.title.trim().toLowerCase()));

  if (prevMonthId !== params.monthId) {
    const prevPath = `messes/${params.messId}/months/${prevMonthId}/fixedBills`;
    try {
      const prevSnap = await getDocs(
        query(collection(db, 'messes', params.messId, 'months', prevMonthId, 'fixedBills'), limit(30)),
      );
      if (!prevSnap.empty) {
        const toCopy = prevSnap.docs
          .map((d) => d.data() as Partial<FixedBill>)
          .filter(
            (b) =>
              typeof b.title === 'string' &&
              b.title.trim().length > 0 &&
              (Number(b.amount) || 0) > 0 &&
              !existingTitles.has(b.title.trim().toLowerCase()),
          );

        if (toCopy.length === 0) {
          return { addedCount: 0, source: 'previous_month' };
        }

        const targetPath = `messes/${params.messId}/months/${params.monthId}/fixedBills`;
        try {
          const batch = writeBatch(db);
          for (const b of toCopy) {
            const billId = generateId('bill');
            const category =
              b.category && VALID_BILL_CATEGORIES.includes(b.category) ? b.category : 'other';
            const splitMode: FixedBillSplitMode = b.splitMode === 'custom' ? 'custom' : 'equal';
            const cleanShares = splitMode === 'custom' ? sanitizeCustomShares(b.customShares) : [];
            const excludedIds = sanitizeExcludedMemberIds(b.excludedMemberIds);

            const payload: Record<string, unknown> = {
              title: cleanStr(b.title || '', 80),
              amount: Math.round((Number(b.amount) || 0) * 100) / 100,
              paidByMemberId: UNPAID_FIXED_BILL_ID,
              paidByName: 'To Be Paid',
              category,
              splitMode,
              excludedMemberIds: splitMode === 'equal' ? excludedIds : [],
              createdByUid: params.actor.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (cleanShares.length > 0) {
              payload.customShares = cleanShares;
            }
            batch.set(
              doc(db, 'messes', params.messId, 'months', params.monthId, 'fixedBills', billId),
              payload,
            );
          }
          batch.set(
            doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
            {
              action: 'PREVIOUS_BILLS_COPIED',
              summary: `${cleanStr(params.actorName, 60)} copied ${toCopy.length} fixed bill(s) from ${prevMonthId}`,
              actorUid: params.actor.uid,
              actorName: cleanStr(params.actorName, 60),
              createdAt: serverTimestamp(),
            },
          );
          await batch.commit();
          return { addedCount: toCopy.length, source: 'previous_month' };
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, targetPath);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, prevPath);
    }
  }

  const addedFromDefaults = await applyRecurringFixedBills({
    messId: params.messId,
    monthId: params.monthId,
    templates: params.templates || [],
    existingBills: params.existingBills,
    paidByMember: null,
    actor: params.actor,
    actorName: params.actorName,
  });

  return {
    addedCount: addedFromDefaults,
    source: addedFromDefaults > 0 ? 'defaults' : 'none',
  };
}

export async function saveMonthBillsAsDefaults(params: {
  messId: string;
  bills: FixedBill[];
}): Promise<number> {
  const templates: FixedBillTemplate[] = params.bills.slice(0, 20).map((b, idx) => ({
    id: cleanStr(b.id || '', 40).replace(/[^a-zA-Z0-9_-]/g, '') || `bill_${idx + 1}`,
    title: b.title,
    defaultAmount: b.amount,
    category: b.category,
    splitMode: b.splitMode === 'custom' ? 'custom' : 'equal',
    ...(b.splitMode === 'custom' && b.customShares && b.customShares.length > 0
      ? { customShares: b.customShares }
      : {}),
  }));
  await updateMessFixedBillTemplates(params.messId, templates);
  return templates.length;
}

export async function deleteFixedBill(params: {
  messId: string;
  monthId: string;
  billId: string;
  title: string;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/fixedBills/${params.billId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messes', params.messId, 'months', params.monthId, 'fixedBills', params.billId));
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'FIXED_BILL_DELETED',
        summary: `${cleanStr(params.actorName, 60)} removed fixed bill "${cleanStr(params.title, 40)}"`,
        actorUid: params.actor.uid,
        actorName: cleanStr(params.actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * STRICT SELF-ONLY: Logged-in user can only record shared mess items they bought themselves.
 */
export async function addSharedItem(params: {
  messId: string;
  monthId: string;
  date: string;
  title: string;
  amount: number;
  note: string;
  category: SharedItemCategory;
  actor: User;
  actorName: string;
}): Promise<void> {
  const itemId = generateId('shared');
  const path = `messes/${params.messId}/months/${params.monthId}/sharedItems/${itemId}`;
  const safeName = cleanStr(params.actorName, 60);
  const safeTitle = cleanStr(params.title, 80);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'messes', params.messId, 'months', params.monthId, 'sharedItems', itemId), {
      memberId: params.actor.uid,
      memberName: safeName,
      date: params.date,
      title: safeTitle,
      amount: Math.round(params.amount * 100) / 100,
      note: cleanStr(params.note, 200),
      category: params.category,
      status: 'approved',
      createdByUid: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'SHARED_ITEM_ADDED',
        summary: `${safeName} submitted shared mess item "${safeTitle}" (${params.amount})`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSharedItem(params: {
  messId: string;
  monthId: string;
  itemId: string;
  date: string;
  title: string;
  amount: number;
  note: string;
  category: SharedItemCategory;
  status: 'approved' | 'flagged';
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/sharedItems/${params.itemId}`;
  const safeName = cleanStr(params.actorName, 60);
  const safeTitle = cleanStr(params.title, 80);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId, 'sharedItems', params.itemId), {
      date: params.date,
      title: safeTitle,
      amount: Math.round(params.amount * 100) / 100,
      note: cleanStr(params.note, 200),
      category: params.category,
      status: params.status,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'SHARED_ITEM_UPDATED',
        summary: `${safeName} updated shared mess item "${safeTitle}" (${params.amount})`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleSharedItemFlag(params: {
  messId: string;
  monthId: string;
  item: SharedMessItem;
  reason?: string;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/sharedItems/${params.item.id}`;
  const nextStatus = params.item.status === 'flagged' ? 'approved' : 'flagged';
  const safeName = cleanStr(params.actorName, 60);
  const safeReason = cleanStr(params.reason || '', 200);
  if (nextStatus === 'flagged' && safeReason.length < 2) {
    throw new Error('Please enter a short reason before flagging an item.');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId, 'sharedItems', params.item.id), {
      status: nextStatus,
      flagReason: nextStatus === 'flagged' ? safeReason : '',
      flaggedByUid: nextStatus === 'flagged' ? params.actor.uid : '',
      flaggedByName: nextStatus === 'flagged' ? safeName : '',
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: nextStatus === 'flagged' ? 'SHARED_ITEM_FLAGGED' : 'SHARED_ITEM_APPROVED',
        summary:
          nextStatus === 'flagged'
            ? `${safeName} flagged ${params.item.memberName}'s shared item "${cleanStr(params.item.title, 40)}" (${safeReason})`
            : `${safeName} approved ${params.item.memberName}'s shared item "${cleanStr(params.item.title, 40)}"`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSharedItem(params: {
  messId: string;
  monthId: string;
  item: SharedMessItem;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/sharedItems/${params.item.id}`;
  const safeName = cleanStr(params.actorName, 60);

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messes', params.messId, 'months', params.monthId, 'sharedItems', params.item.id));
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'SHARED_ITEM_DELETED',
        summary: `${safeName} deleted shared mess item "${cleanStr(params.item.title, 40)}" (${params.item.amount})`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * STRICT SELF-ONLY: Logged-in user can only record their own deposit.
 */
export async function addDeposit(params: {
  messId: string;
  monthId: string;
  date: string;
  amount: number;
  note: string;
  actor: User;
  actorName: string;
}): Promise<void> {
  const depId = generateId('dep');
  const path = `messes/${params.messId}/months/${params.monthId}/deposits/${depId}`;
  const safeName = cleanStr(params.actorName, 60);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'messes', params.messId, 'months', params.monthId, 'deposits', depId), {
      memberId: params.actor.uid,
      memberName: safeName,
      date: params.date,
      amount: Math.round(params.amount * 100) / 100,
      note: cleanStr(params.note, 200),
      createdByUid: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'DEPOSIT_ADDED',
        summary: `${safeName} recorded own deposit of ${params.amount}`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDeposit(params: {
  messId: string;
  monthId: string;
  depositId: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}/deposits/${params.depositId}`;
  try {
    await deleteDoc(doc(db, 'messes', params.messId, 'months', params.monthId, 'deposits', params.depositId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleMonthLock(params: {
  messId: string;
  monthId: string;
  nextStatus: 'open' | 'locked';
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId), {
      status: params.nextStatus,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: params.nextStatus === 'locked' ? 'MONTH_LOCKED' : 'MONTH_REOPENED',
        summary: `${cleanStr(params.actorName, 60)} ${params.nextStatus === 'locked' ? 'locked' : 'reopened'} month ${params.monthId}`,
        actorUid: params.actor.uid,
        actorName: cleanStr(params.actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveMonthCarryForwardAndNotes(params: {
  messId: string;
  monthId: string;
  openingCarryForward: number;
  notes: string;
  actor: User;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/months/${params.monthId}`;
  const clampedCarry = Math.max(-1000000, Math.min(1000000, Math.round(params.openingCarryForward * 100) / 100));
  const safeNotes = cleanStr(params.notes, 300);
  const safeName = cleanStr(params.actorName, 60);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', params.messId, 'months', params.monthId), {
      openingCarryForward: clampedCarry,
      notes: safeNotes,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'messes', params.messId, 'months', params.monthId, 'auditLogs', generateId('log')),
      {
        action: 'MONTH_CARRY_FORWARD_UPDATED',
        summary: `${safeName} updated opening carry-forward (${clampedCarry}) & notes for ${params.monthId}`,
        actorUid: params.actor.uid,
        actorName: safeName,
        createdAt: serverTimestamp(),
      },
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAuditLogs(messId: string, monthId: string) {
  const path = `messes/${messId}/months/${monthId}/auditLogs`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'months', monthId, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function resetMonthData(params: {
  messId: string;
  monthId: string;
  actor: User;
  actorName: string;
}): Promise<number> {
  const { messId, monthId, actor, actorName } = params;
  const subcollections = [
    'bazaar',
    'mealLogs',
    'dailyMenus',
    'bazaarSchedule',
    'fixedBills',
    'sharedItems',
    'deposits',
    'settlements',
  ] as const;

  let totalCleared = 0;
  for (const sub of subcollections) {
    const colPath = `messes/${messId}/months/${monthId}/${sub}`;
    while (true) {
      try {
        const snap = await getDocs(
          query(collection(db, 'messes', messId, 'months', monthId, sub), limit(400)),
        );
        if (snap.empty) break;
        const batch = writeBatch(db);
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
        totalCleared += snap.size;
        if (snap.size < 400) break;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, colPath);
      }
    }
  }

  const monthPath = `messes/${messId}/months/${monthId}`;
  try {
    const finalBatch = writeBatch(db);
    finalBatch.update(doc(db, 'messes', messId, 'months', monthId), {
      openingCarryForward: 0,
      notes: '',
      updatedAt: serverTimestamp(),
    });
    finalBatch.set(
      doc(db, 'messes', messId, 'months', monthId, 'auditLogs', generateId('log')),
      {
        action: 'MONTH_RESET',
        summary: cleanStr(
          `${cleanStr(actorName, 60)} reset month ${monthId} (${totalCleared} record${totalCleared === 1 ? '' : 's'} cleared)`,
          300,
        ),
        actorUid: actor.uid,
        actorName: cleanStr(actorName, 60),
        createdAt: serverTimestamp(),
      },
    );
    await finalBatch.commit();

    return totalCleared;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, monthPath);
  }
}

