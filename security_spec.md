# EVOLYS CV Studio — Firestore Security Specification

## 1. Data Invariants
1. **PII Isolation & Verified Admin Directory Read**: User profiles (`/users/{userId}`) contain email, phone, and billing metadata. Regular users cannot list `/users`, and only the owner (`request.auth != null && request.auth.uid == userId`) or a verified Admin (`request.auth.token.email_verified == true && email in ['artifexoption@gmail.com', 'evolys.support@icloud.com']`) can read user documents for account recovery and live oversight.
2. **Ownership & Master Gate**: Every CV document (`/users/{userId}/cvs/{cvId}`), job application (`/users/{userId}/applications/{appId}`), and academy progress document (`/users/{userId}/academy/{stateId}`) must have `ownerUid == request.auth.uid`, a valid ID (`^[a-zA-Z0-9_-]+$`), and a valid parent `/users/{userId}` document verified via `exists()`.
3. **Self-Privilege Prevention**: On `UserProfile` creation, `plan` MUST start as `'trial'` and `subscriptionStatus` MUST start as `'trialing'`. Users cannot create an already-paid `'premium'` profile for free on registration without going through an explicit plan transition update, and immutable fields (`uid`, `createdAt`, `ownerUid`) can never be changed.
4. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. **Volumetric Bounds**: Every string field and array (`courses.size() <= 15`) enforces strict `.size()` bounds matching `firebase-blueprint.json` to prevent resource exhaustion ("Denial of Wallet").
6. **Admin Cloud Backup Vault (`/admin_backups/{backupId}`)**: Accessible strictly to verified Admin accounts; enforces encrypted payload size <= 900,000 bytes, valid IDs, immutable `createdAt`, and non-negative integer counters.
7. **Live Recruiter Contacts (`/live_contacts/{contactId}`)**: Any signed-in user may report or append viewed/applied interactions to a discovered recruiter contact with bounded arrays (`<= 50`) and timestamps (`request.time`); ONLY verified Admins may `get`, `list`, or `delete` recruiter contacts.
8. **Live Easy Apply Relays (`/live_relays/{relayId}`)**: Created solely by the authenticated owner (`ownerUid == request.auth.uid` with parent `/users/{ownerUid}` `exists()` check) starting in `status == 'queued_10m'`. Owners may read/list only their own relays (`existing().ownerUid == request.auth.uid`); ONLY verified Admins may list all relays, dispatch/update relay status, or delete relays.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read**: `get(/users/alice)` with `auth = null`.
2. **Cross-user PII read**: `get(/users/alice)` signed in as `bob`.
3. **Blanket user directory list**: `list(/users)` signed in as non-admin `alice`.
4. **Cross-user Academy tampering**: `create(/users/alice/academy/state)` signed in as `bob`.
5. **Shadow / Ghost field injection**: `create(/users/alice)` including `{ isAdmin: true }`.
6. **Privilege escalation on signup**: `create(/users/alice)` setting `plan: "premium"` directly at creation.
7. **ID poisoning**: `create(/users/alice/cvs/<1500-char-id>)` or slash/symbol IDs.
8. **Cross-owner CV spoofing**: `create(/users/alice/cvs/cv1)` as `bob` or with `ownerUid: "bob"`.
9. **Immutable field mutation**: `update(/users/alice/cvs/cv1)` changing `ownerUid` or `createdAt`.
10. **Client timestamp forgery**: `create(/users/alice/cvs/cv1)` with hardcoded past `createdAt` instead of `request.time`.
11. **Value poisoning / oversized payload**: `update(/users/alice/applications/app1)` injecting a 100KB `notes` string.
12. **Status enum tampering**: `update(/users/alice/applications/app1)` setting `status: "hacked_status"`.
13. **Admin backup tampering**: `create(/admin_backups/evolys_store_v1)` or `get(/admin_backups/evolys_store_v1)` by non-admin or unverified email user.
14. **Contact directory scraping by candidate**: `list(/live_contacts)` signed in as non-admin `alice`.
15. **Relay status spoofing by candidate**: `create(/live_relays/r1)` with `status: 'sent_to_company'` or `update(/live_relays/r1)` by non-admin `alice`.
