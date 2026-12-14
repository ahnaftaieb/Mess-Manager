export type AppLanguage = 'bilingual' | 'en' | 'bn';

export interface MealType {
  id: string;
  labelBn: string;
  labelEn: string;
  weight: number;
}

export const DEFAULT_MEAL_TYPES: MealType[] = [
  { id: 'sabji', labelBn: 'সবজি', labelEn: 'Sabji', weight: 1 },
  { id: 'dim', labelBn: 'ডিম', labelEn: 'Dim', weight: 1 },
  { id: 'mach', labelBn: 'মাছ', labelEn: 'Mach', weight: 1.25 },
  { id: 'murgi', labelBn: 'মুরগি', labelEn: 'Murgi', weight: 1.25 },
  { id: 'polao', labelBn: 'পোলাও', labelEn: 'Polao', weight: 1.5 },
  { id: 'special', labelBn: 'স্পেশাল', labelEn: 'Special', weight: 1.5 },
];

export type FixedBillCategory = 'rent' | 'cook' | 'gas' | 'electricity' | 'wifi' | 'water' | 'other';

export const UNPAID_FIXED_BILL_ID = '__unpaid__';
export const NEXT_MONTH_FIXED_BILL_ID = '__next_month__';

export type FixedBillSplitMode = 'equal' | 'custom';

export interface FixedBillMemberShare {
  memberId: string;
  amount: number;
}

export interface FixedBillTemplate {
  id: string;
  title: string;
  defaultAmount: number;
  category: FixedBillCategory;
  splitMode?: FixedBillSplitMode;
  customShares?: FixedBillMemberShare[];
}

export const DEFAULT_FIXED_BILL_TEMPLATES: FixedBillTemplate[] = [
  { id: 'rent', title: 'House Rent · বাসা ভাড়া', defaultAmount: 0, category: 'rent' },
  { id: 'gas', title: 'Gas · গ্যাস', defaultAmount: 0, category: 'gas' },
  { id: 'electricity', title: 'Electricity · বিদ্যুৎ', defaultAmount: 0, category: 'electricity' },
  { id: 'wifi', title: 'Wi-Fi · ওয়াই-ফাই', defaultAmount: 0, category: 'wifi' },
];

export interface UserMembership {
  messId: string;
  messName: string;
  role: 'manager' | 'member';
  joinedAt?: unknown;
}

export interface MessConfig {
  id: string;
  name: string;
  inviteCode: string;
  managerUid: string;
  currency: string;
  language: AppLanguage;
  activeMonth: string;
  mealCutoffEnabled: boolean;
  lockPastMealEdits?: boolean;
  lunchCutoffHour: number;
  dinnerCutoffHour: number;
  mealTypes: MealType[];
  fixedBillTemplates?: FixedBillTemplate[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessMember {
  id: string;
  uid: string;
  displayName: string;
  role: 'manager' | 'member';
  active: boolean;
  isOfflineMember: boolean;
  exemptFromFixedBills?: boolean;
  mealPaused?: boolean;
  defaultLunchTypeId?: string;
  defaultDinnerTypeId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MonthCycle {
  id: string;
  monthId: string;
  status: 'open' | 'locked';
  openingCarryForward: number;
  notes?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BazaarCategory = 'daily_bazaar' | 'rice_oil_bulk' | 'spices_gas' | 'other';

export interface BazaarItem {
  name: string;
  quantity: string;
  price: number;
}

export interface BazaarEntry {
  id: string;
  memberId: string;
  memberName: string;
  date: string;
  amount: number;
  note: string;
  items?: BazaarItem[];
  category: BazaarCategory;
  status: 'approved' | 'flagged';
  flagReason?: string;
  flaggedByUid?: string;
  flaggedByName?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemberBazaarQuota {
  memberId: string;
  memberName: string;
  bazaarCount: number;
  datesPerTurn: number;
}

export interface ScheduledBazaarSlot {
  date: string;
  memberId: string;
  memberName: string;
  turnNumber: number;
}

export interface BazaarSchedulePlan {
  id: string;
  monthId: string;
  datesPerTurn: number;
  maxPeoplePerDate: number;
  quotas: MemberBazaarQuota[];
  assignments: ScheduledBazaarSlot[];
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyMenu {
  id: string;
  date: string;
  lunchTypeId: string;
  dinnerTypeId: string;
  note?: string;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface MealLog {
  id: string;
  date: string;
  memberId: string;
  lunchTypeId: string;
  lunchQty: number;
  dinnerTypeId: string;
  dinnerQty: number;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SharedItemCategory =
  | 'cleaning'
  | 'pest_control'
  | 'kitchen_supplies'
  | 'household'
  | 'other';

export interface SharedMessItem {
  id: string;
  memberId: string;
  memberName: string;
  date: string;
  title: string;
  amount: number;
  note: string;
  category: SharedItemCategory;
  status: 'approved' | 'flagged';
  flagReason?: string;
  flaggedByUid?: string;
  flaggedByName?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FixedBill {
  id: string;
  title: string;
  amount: number;
  paidByMemberId: string;
  paidByName: string;
  category: FixedBillCategory;
  splitMode?: FixedBillSplitMode;
  customShares?: FixedBillMemberShare[];
  excludedMemberIds?: string[];
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DepositEntry {
  id: string;
  memberId: string;
  memberName: string;
  date: string;
  amount: number;
  note: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  summary: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export interface MemberSettlementSummary {
  member: MessMember;
  mealCountRaw: number;
  weightedMeals: number;
  bazaarSpent: number;
  bazaarCount: number;
  fixedPaid: number;
  sharedItemsPaid: number;
  depositsPaid: number;
  totalContributed: number;
  mealCost: number;
  fixedShare: number;
  fixedBillBreakdown: Record<string, number>;
  sharedItemsShare: number;
  totalBill: number;
  netBalance: number;
}

export interface MonthCalculationResult {
  totalBazaarApproved: number;
  totalBazaarFlagged: number;
  totalWeightedMeals: number;
  totalRawMeals: number;
  weightedMealRate: number;
  fixedBills: FixedBill[];
  totalFixedBills: number;
  unpaidFixedBillsTotal: number;
  collectedNextMonthFixedBillsTotal: number;
  paidByMemberFixedBillsTotal: number;
  fixedSharePerMember: number;
  hasCustomFixedExemptions: boolean;
  hasCustomFixedSplits: boolean;
  totalSharedItemsApproved: number;
  totalSharedItemsFlagged: number;
  sharedItemsSharePerMember: number;
  totalDeposits: number;
  activeMemberCount: number;
  memberSummaries: MemberSettlementSummary[];
}
