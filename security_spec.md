# Firestore Security Specification

## 1. Data Invariants
1. All documents in `/players/{userId}` and `/leaderboard/{userId}` require an authenticated, email-verified user (`request.auth != null && request.auth.token.email_verified == true`).
2. `userId` path parameter must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
3. No player may create, read, or mutate another player's `/players/{userId}` document (`userId == request.auth.uid && incoming().ownerId == request.auth.uid`).
4. `ownerId` and `createdAt` are immutable after document creation (`incoming().ownerId == existing().ownerId && incoming().createdAt == existing().createdAt`).
5. Timestamps (`createdAt` on create, `updatedAt` on create and update) must equal `request.time`.
6. No PII (`email`, `phone`, `address`) is stored in either `/players` or `/leaderboard`; unexpected/shadow fields are blocked via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
7. Leaderboard `list` queries are restricted to signed-in verified users, explicitly check `resource.data.isPublic == true && resource.data.bestScore >= 0`, and enforce `request.query.limit <= 20`.

## 2. Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read/write**: `request.auth == null` attempting `get` or `create` on `/players/uid1`.
2. **Unverified email**: `request.auth.token.email_verified == false` writing to `/players/uid1` or `/leaderboard/uid1`.
3. **Cross-user profile read**: `uid2` attempting `get` on `/players/uid1`.
4. **Cross-user profile write**: `uid2` attempting `update` on `/players/uid1`.
5. **Identity spoofing**: `uid1` creating `/players/uid1` with `ownerId: "uid2"`.
6. **Shadow/Ghost field injection**: `uid1` creating or updating `/players/uid1` with extra key `isAdmin: true` or `email: "a@b.com"`.
7. **ID poisoning**: `uid1` targeting a malformed or >128 char document ID.
8. **Type / bounds poisoning**: `displayName` of 500 chars, negative `bestScore: -10`, invalid `skinId: "hacker"`, or `lastDropLat: 999`.
9. **Client-forged timestamp**: `createdAt` or `updatedAt` != `request.time`.
10. **Immutable field mutation**: `uid1` updating `ownerId` or `createdAt` on `/players/uid1` or `/leaderboard/uid1`.
11. **Unbounded leaderboard scrape**: `list` query on `/leaderboard` without `limit <= 20` or reading `isPublic == false`.
12. **Blanket players collection list**: any `list` query on `/players`.
