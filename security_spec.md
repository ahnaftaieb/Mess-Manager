# Security Specification — BazaarKhata Mess Manager

## 1. Data Invariants
1. **Verified User Gate**: Every read/write on user or mess documents requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Master Gate Membership**: Any access to `/messes/{messId}` or its subcollections requires the caller to be an existing member in `/messes/{messId}/members/$(request.auth.uid)` (or the mess `managerUid`). Revoking a member immediately revokes all subcollection access.
3. **No Self-Assigned Manager Role**: A user joining via invite code can only create `/messes/{messId}/members/$(request.auth.uid)` with `role == 'member'` (unless they are `mess.managerUid`).
4. **PII Isolation**: User email addresses are stored exclusively under `/users/{userId}` (`allow read, write: if isOwner(userId)`). Shared `/messes/{messId}/members/{memberId}` docs never contain emails or phone numbers.
5. **Month Lock Enforcement**: When `/messes/{messId}/months/{monthId}.status == 'locked'`, regular members cannot create, update, or delete `bazaar`, `mealLogs`, `dailyMenus`, `fixedBills`, or `deposits`.
6. **Immutable Audit Trail**: `/auditLogs/{logId}` supports `create` only (`actorUid == request.auth.uid`) and forbids `update` and `delete` even for managers.
7. **Temporal Integrity & Immutability**: All `createdAt` / `updatedAt` timestamps must equal `request.time`. Owner/creator/parent IDs remain immutable after creation.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: Write to `/messes/{messId}/bazaar/{entryId}` with `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
2. **Cross-Mess Read/List**: Non-member queries `/messes/{otherMessId}/bazaar` -> `PERMISSION_DENIED`.
3. **Self-Promotion to Manager**: Joining user creates `/messes/{messId}/members/{uid}` with `role: 'manager'` when `mess.managerUid != uid` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field**: Bazaar entry create includes extra field `isVerifiedByAdmin: true` -> `PERMISSION_DENIED` (`hasOnly` rejection).
5. **Identity Spoofing on Bazaar**: Member A creates bazaar entry with `createdByUid: memberB` -> `PERMISSION_DENIED`.
6. **Meal Log Spoofing**: Member A updates Member B's `mealLogs/{date}_{memberB}` -> `PERMISSION_DENIED`.
7. **PII Read Leak**: Member A reads `/users/{memberB}` -> `PERMISSION_DENIED`.
8. **Path ID Poisoning**: Request uses 1KB string as `{entryId}` -> `PERMISSION_DENIED` (`isValidId` check).
9. **Locked Month Tampering**: Member A attempts to add/edit bazaar entry after month status is `'locked'` -> `PERMISSION_DENIED`.
10. **Audit Log Erasure**: Manager or Member attempts to `update` or `delete` `/auditLogs/{logId}` -> `PERMISSION_DENIED`.
11. **Client Timestamp Forgery**: Create payload sets `createdAt` to past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
12. **Unbounded MealTypes Array**: Mess update sends `mealTypes` with 25 items or non-map elements -> `PERMISSION_DENIED`.
