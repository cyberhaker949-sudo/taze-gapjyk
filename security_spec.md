# Gapjyk Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. A user can only read or write their own `/users/{userId}` document.
2. `/families/{familyId}` and `/joinCodes/{code}` never allow `list` queries (no scraping).
3. Joining `/families/{familyId}/members/{memberId}` requires `memberId == request.auth.uid`, an existing family, and `incoming().joinCode` matching the family's `joinCode`.
4. All subcollections (`/transactions`, `/budgets`, `/debts`, `/shopping_items`, `/categories`) require `isFamilyMember(familyId)` — verified via `exists(/databases/$(database)/documents/families/$(familyId)/members/$(request.auth.uid))`.
5. Every write validates strict key allowlists (`hasAll` + `hasOnly`), field types, string size bounds, integer ranges (`amount > 0`), regex-guarded document IDs (`^[a-zA-Z0-9_-]+$`), and server timestamps (`request.time`).
6. All authenticated writes require `request.auth.token.email_verified == true`.

## 2. Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read**: `get(/families/fam1/transactions/tx1)` with `auth == null`.
2. **Unverified email write**: `create` on `/families/fam1` with `email_verified: false`.
3. **Cross-family read**: User B (not in `fam1/members`) reads `/families/fam1/transactions/tx1`.
4. **Join without joinCode**: User B creates `/families/fam1/members/userB` with wrong `joinCode: "000000"`.
5. **Family scraping via list**: User lists `/families` or `/joinCodes`.
6. **UID spoofing on transaction**: User A creates `/families/fam1/transactions/tx1` with `userId: "otherUser"`.
7. **Shadow/ghost field injection**: Payload adds `isAdmin: true` on `/families/fam1/transactions/tx1`.
8. **Negative or float amount**: `amount: -500` or `amount: 0` on transaction or budget.
9. **Oversized note / DoW string**: `note` of 2000 characters on transaction.
10. **ID poisoning**: Document ID containing 300 characters or `$` / `.` on `create`.
11. **Client-forged server timestamp**: `serverUpdatedAt` set to a past client timestamp instead of `request.time`.
12. **Immutable userId hijack on update**: User B updates transaction `tx1` changing `userId` from `userA` to `userB`.
