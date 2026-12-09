import { AppLanguage, MealType } from '../types';

export function formatMealTypeLabel(mealType: MealType, lang: AppLanguage): string {
  if (lang === 'bn') return mealType.labelBn;
  if (lang === 'en') return mealType.labelEn;
  return `${mealType.labelBn} (${mealType.labelEn})`;
}

export function formatCurrency(amount: number, currency: string): string {
  const rounded = Math.round(amount * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? rounded.toLocaleString('en-US')
    : rounded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency}${formatted}`;
}

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthLabel(monthId: string): string {
  const [y, m] = monthId.split('-').map(Number);
  if (!y || !m) return monthId;
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export const COPY = {
  bilingual: {
    overview: 'Overview',
    meals: 'Meals · মিল',
    bazaar: 'Bazaar · বাজার',
    settlement: 'Settlement · হিসাব',
    settings: 'Settings',
    addBazaar: '+ Add Bazaar',
    totalBazaar: 'Total Bazaar · মোট বাজার',
    weightedMeals: 'Weighted Meals · মোট মিল',
    mealRate: 'Meal Rate · মিল রেট',
    fixedBills: 'Fixed Bills · ফিক্সড বিল',
    getsBack: 'Gets Back · পাবে',
    needsToPay: 'Needs to Pay · দিবে',
    settled: 'Settled · সমান',
    mealTableTitle: 'Meal Data Table · মাসিক মিল তালিকা',
    bazaarTableTitle: 'Bazaar Data Table · বাজারের বিস্তারিত তালিকা',
    settlementTitle: 'Month-End Settlement · মাসিক চূড়ান্ত হিসাব',
    finalStatement: 'Final Member Statement · সদস্যদের চূড়ান্ত হিসাব',
    membersTitle: 'Members & Mess Manager · সদস্য তালিকা',
    member: 'Member',
    date: 'Date',
    lunch: 'Lunch · দুপুর',
    dinner: 'Dinner · রাত',
    totalPaid: 'Total Paid',
    totalBill: 'Total Bill',
    finalOutput: 'Final Output',
    exportCsv: 'Export CSV',
    printPdf: 'Print / PDF',
  },
  en: {
    overview: 'Overview',
    meals: 'Meals',
    bazaar: 'Bazaar',
    settlement: 'Settlement',
    settings: 'Settings',
    addBazaar: '+ Add Bazaar',
    totalBazaar: 'Total Bazaar',
    weightedMeals: 'Weighted Meals',
    mealRate: 'Meal Rate',
    fixedBills: 'Fixed Bills',
    getsBack: 'Gets Back',
    needsToPay: 'Needs to Pay',
    settled: 'Settled',
    mealTableTitle: 'Meal Data Table',
    bazaarTableTitle: 'Bazaar Data Table',
    settlementTitle: 'Month-End Settlement',
    finalStatement: 'Final Member Statement',
    membersTitle: 'Members & Mess Manager',
    member: 'Member',
    date: 'Date',
    lunch: 'Lunch',
    dinner: 'Dinner',
    totalPaid: 'Total Paid',
    totalBill: 'Total Bill',
    finalOutput: 'Final Output',
    exportCsv: 'Export CSV',
    printPdf: 'Print / PDF',
  },
  bn: {
    overview: 'ওভারভিউ',
    meals: 'মিল হিসাব',
    bazaar: 'বাজার খরচ',
    settlement: 'চূড়ান্ত হিসাব',
    settings: 'সেটিংস',
    addBazaar: '+ বাজার যোগ করুন',
    totalBazaar: 'মোট বাজার',
    weightedMeals: 'মোট ওয়েটেড মিল',
    mealRate: 'মিল রেট',
    fixedBills: 'ফিক্সড বিল',
    getsBack: 'পাবে',
    needsToPay: 'দিবে',
    settled: 'সমান',
    mealTableTitle: 'মাসিক মিল তালিকা',
    bazaarTableTitle: 'বাজারের বিস্তারিত তালিকা',
    settlementTitle: 'মাসিক চূড়ান্ত হিসাব',
    finalStatement: 'সদস্যদের চূড়ান্ত হিসাব',
    membersTitle: 'সদস্য ও মেস ম্যানেজার',
    member: 'সদস্য',
    date: 'তারিখ',
    lunch: 'দুপুর',
    dinner: 'রাত',
    totalPaid: 'মোট জমা/খরচ',
    totalBill: 'মোট বিল',
    finalOutput: 'চূড়ান্ত ফলাফল',
    exportCsv: 'CSV ডাউনলোড',
    printPdf: 'প্রিন্ট / PDF',
  },
} as const;
