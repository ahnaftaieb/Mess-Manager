/**
 * Dirty Dozen adversarial rule verification specification for BazaarKhata.
 * Intended to be run against the Firestore Rules Emulator when available.
 */
export const DIRTY_DOZEN_CASES = [
  { name: '01_unverified_email_spoof', expected: 'PERMISSION_DENIED' },
  { name: '02_cross_mess_bazaar_list', expected: 'PERMISSION_DENIED' },
  { name: '03_self_promote_manager_on_join', expected: 'PERMISSION_DENIED' },
  { name: '04_shadow_ghost_field_on_bazaar', expected: 'PERMISSION_DENIED' },
  { name: '05_identity_spoof_bazaar_creator', expected: 'PERMISSION_DENIED' },
  { name: '06_meal_log_other_member_tamper', expected: 'PERMISSION_DENIED' },
  { name: '07_pii_user_profile_leak', expected: 'PERMISSION_DENIED' },
  { name: '08_path_id_poisoning_1kb', expected: 'PERMISSION_DENIED' },
  { name: '09_locked_month_member_write', expected: 'PERMISSION_DENIED' },
  { name: '10_audit_log_delete_attempt', expected: 'PERMISSION_DENIED' },
  { name: '11_client_timestamp_forgery', expected: 'PERMISSION_DENIED' },
  { name: '12_unbounded_meal_types_array', expected: 'PERMISSION_DENIED' },
] as const;
