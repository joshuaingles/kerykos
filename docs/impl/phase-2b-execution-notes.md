# Phase 2b — Execution Notes

**Executed:** 2026-10-04
**Branch:** `session-tab-first-pass`
**Status:** DONE — `npm run test` (26 suites / 253 tests), `npm run lint` (0 errors), `npx tsc --noEmit` all green. Emulator checks (§2b.7 items 4-10) remain manual.

## Plan-vs-reality deviations

1. **Pairing tests live in `src/__tests__/pairing-flow.test.tsx`, not `src/app/__tests__/pairing-flow.test.tsx`.**
   The plan's test table named a directory that doesn't exist (phase-2 placed screen-flow tests in `src/__tests__/`). Extended the existing file; the new `sessions-search.test.tsx` went to `src/app/__tests__/` per plan (new dir created — jest `testMatch` picks it up fine).

2. **Auto-select semantics (PR-1)** — the plan's two acceptance bullets ("addGateway sets active to the new record only if none active yet" + "default-profile record wins when choosing the initial active from multiple adds") are implemented with an internal, undocumented `activeGatewayIsExplicit` flag on the gateway store: auto-assigned actives are re-chosen on subsequent adds (default-profile record wins), while explicit `setActive` picks are never overridden. Noted here rather than amended in the plan.

3. **Hand-picked pin order UI.** The plan requires "hand-picked pin order persists" but specifies no mobile gesture. Implemented as context-menu items "Move Pin Up"/"Move Pin Down"; newly pinned ids prepend to `pin_order_<gatewayId>` (pin-to-top semantics).

4. **FlashList in jest/jsdom**: screen tests mock `@shopify/flash-list` with a flat `createElement('View')` renderer inside the test file (`jest.requireActual('react')` — plain `require()` is rejected by the repo's `no-restricted-syntax` open-core rule, and a `.js` helper module broke the typescript-eslint config resolution). FlashList's recycling contract isn't covered by tests; emulator (§2b.7 #10) is the check.

5. **PF-03 (pairing 401 fail-safe) was already failing on HEAD.** The screen stored the key *before* the authed probe but never deleted it on 401, contradicting the test's KR-5 assertion. Fixed the screen (delete-the-key-on-401) rather than weakening the test.

6. **Pre-existing `tsc` errors in `src/app/index.ts`** (crypto polyfill typed against the DOM `Crypto` interface) were fixed in passing so the §2b.7 bar (zero errors) is met.

7. **Watermark scoping**: implemented as `Map<gatewayId, number>` exactly per "watermark rides the same nested structure"; the old `SessionsScreen` full-sync-once logic became a `syncedGateways` ref set (re-derived on switch) instead of `initialSyncDone` state, because state-based flags are stale under the wipe-on-switch effect ordering.

8. **Source-badges registry extended** (`discord`, `slack`, `signal`, `whatsapp`, `email`, `matrix`, `imessage`, `sms`, `teams`, `line`) so `SOURCE_BADGES` doubles as the known-platform registry per §2b.2.3's note.

## UI decisions not pinned by the plan

- Messaging groups default **open**; `messaging_open_<gatewayId>` persists `true`=closed only after the user collapses (bullet: "collapsible", §2b.2.3; "Show N more" expands the collapsed state, matching the 3-row preview).
- Search box default copy: "Search sessions (local only)"; explicit empty state (PR-6) shows `No local matches for "<q>"` + the server-search-unavailable note verbatim-ish per plan.
- Profile switcher footer is a fixed bottom bar (always visible), one Pressable per gateway record with an active accent dot and label `profile ?? 'default'`.
- Jobs cards render name + `schedule.display` + `next_run_at` (local-formatted via `formatNextRunAt`, `src/services/job-format.ts`) + `cron · enabled` meta line; zero jobs → section hidden entirely; list failure → section-level muted error line ("Scheduled Jobs unavailable: …").

## Files touched

- `src/services/gateway-api.ts` — unwrap create/get/fork/pin; `listJobs`; `JobRecord`/`JobSchedule`/`JobsListResponse`; `extractErrorMessage`.
- `src/services/pin-order.ts` (new) — MMKV pin order + messaging-open helpers.
- `src/services/job-format.ts` (new) — jobs display formatting.
- `src/store/gateway.ts` — `profile: string | null`, profile-aware auto-select/fallback.
- `src/store/sessions.ts` — nested `Map<gatewayId, Map<sessionId, SessionRow>>` + per-gateway watermark; `wipeGateway`; grouping/registry exports.
- `src/hooks/useSessionActions.ts` — gatewayId-scoped actions + `togglePin` (optimistic, rollback, rethrow).
- `src/app/SessionsScreen.tsx` — rail reshape (Pinned/Sessions/source groups/Scheduled Jobs), debounced search, switcher footer.
- `src/app/PairingScreen.tsx` — profile chips + `/p/<name>` parse; delete-key-on-401.
- `src/app/navigation.tsx`, `src/components/ChatHeader.tsx` — gatewayId threading for the live header.
- `src/app/index.ts` — crypto polyfill typing fix.
- Tests: extended `gateway-api.test.ts`, `store/__tests__/sessions.test.ts`, added `store/__tests__/gateway.test.ts`, `hooks/__tests__/useSessionActions.test.tsx`, `app/__tests__/sessions-search.test.tsx`, extended `src/__tests__/pairing-flow.test.tsx` + updated `session-crud-flow.test.ts`, `ChatHeader.test.tsx` to scoped signatures.

## Verification

| Check | Result |
|---|---|
| `npm run test` | 26/26 suites, 253/253 tests |
| `npm run lint` | 0 errors (2 pre-existing `index.ts` warnings) |
| `npx tsc --noEmit` | clean |
| §2b.7 items 4-10 | manual, not executed here |
