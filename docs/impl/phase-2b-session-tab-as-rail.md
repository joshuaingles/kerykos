# Phase 2b — Sessions Tab as Rail Hub

**Last updated:** 2026-10-03
**Source of truth:** verified against Hermes **v0.21.5** multiplex gateway (live wire probes 2026-10-02/03, this machine). Before coding against anything flagged ⚠️, re-verify per architecture §9a.
**Tags:** #kerykos #impl #phase-2b #sessions-tab #multiplex
**Branch:** `session-tab-first-pass` (extends the built Phase 2; all work commits here)

**Purpose:** Reshape the Sessions tab from a flat list into a rail-inspired hub mirroring Hermes desktop's left sidebar — per-profile gateway switching, Pinned/Sessions/source-grouped sections, Scheduled Jobs — using only the REST surface (blocking nothing on the JSON-RPC gap).

**KR/NFR coverage:** KR-6, KR-7, KR-8, KR-9, KR-20 (existing); **NEW: PR-1..PR-6 (this phase's rail requirements, defined in §2b.8)**.
**Predecessor:** [[phase-2-sessions|Phase 2 — Sessions]] (built; its code is the base being reshaped).
**Runtime prerequisite (COMPLETE):** multiplex gateway migration — see [[multiplex-gateway-migration|Multiplex Gateway Migration]].

---

## 2b.0 Wire-verified ground truth (§9a flags CLOSED 2026-10-02/03)

All shapes below were verified against the live v0.21.5 gateway on this machine.

### Session endpoints (verified)

| Method | Path | Request | Response | Notes |
|---|---|---|---|---|
| POST | `/api/sessions` | `{title}` | **`{object:"hermes.session", session: SessionResponse}`** — **WRAPPED** | ⚠️ **differs from phase-2's code sample** (assumed bare row). 201 on success; 400 `invalid_title` on title collision |
| GET | `/api/sessions?limit=&offset=&include_archived=true` | — | `{object:"list", data:[SessionResponse], limit, offset, has_more}` | bare rows here; `include_archived` param verified |
| GET | `/api/sessions/{id}` | — | `{object:"hermes.session", session: SessionResponse}` — **WRAPPED** | single get is wrapped too |
| GET | `/api/sessions/{id}/messages` | — | bare `SessionMessage[]` (wire-verified previously per smoke #4) | |
| PATCH | `/api/sessions/{id}` | `{title?}` `{pinned?}` `{archived?}` — any combination | `{object:"hermes.session", session: SessionResponse}` — **WRAPPED**, returns the FULL updated row | **pin/archive over REST VERIFIED:** one PATCH accepts `{pinned:true}`; also `{pinned:false, archived:true}` in a single call |
| DELETE | `/api/sessions/{id}` | — | `{object:"hermes.session.deleted", id, deleted:true}` | |
| POST | `/api/sessions/{id}/fork` | — | ⚠️ wrapper shape unverified — assume `{session: ...}` like create/get; confirm at impl | |

### Jobs endpoints (verified)

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/jobs` | — | `{jobs: [JobRecord]}` |
| POST | `/api/jobs` | `{name, prompt, schedule}` (see JobRecord) | `{job: JobRecord}` |
| GET | `/api/jobs/{id}` | — | `{job: JobRecord}` |
| PATCH | `/api/jobs/{id}` | ⚠️ partial-field set unverified (pause/resume exist as dedicated routes per docs; test at impl before building UI for them) | `{job: JobRecord}` |
| DELETE | `/api/jobs/{id}` | — | `{ok: true}` |

**JobRecord (verified, full field list):**
```typescript
export interface JobSchedule {
  kind: string;      // "cron" observed; ⚠️ other kinds (interval?) unverified
  expr: string;      // cron expression
  display: string;   // human-readable echo of expr
}
export interface JobRecord {
  id: string;
  name: string;
  prompt: string;
  skills: string[];
  skill: string | null;         // legacy singular? observed null
  model: string | null;
  provider: string | null;
  base_url: string | null;
  script: string | null;
  no_agent: boolean;
  monitor_script / monitor_url / monitor_state: null-ish fields;
  context_from: string | null;
  schedule: JobSchedule;
  schedule_display: string;
  repeat: { times: number | null; completed: number };
  enabled: boolean;
  state: string;                 // "scheduled" observed
  paused_at: string | null;
  paused_reason: string | null;
  created_at: string;            // ISO with tz offset
  next_run_at: string | null;    // ISO — DISPLAY FIELD for the UI
  last_run_at: string | null;
  last_status: string | null;
  last_error: string | null;
  last_delivery_error: string | null;
  last_failure: string | null;
  failure_streak: number;
  deliver: string;               // "local" observed
  origin: { platform: string; chat_id: string; source_ip: string; peer_ip: string; user_agent: string };
  enabled_toolsets: string[] | null;
  workdir: string | null;
  latest_execution: unknown | null;
}
```

**Job create error mode (verified):** schedule whose next-fire can't be computed
(e.g. `0 5 31 2 *` — Feb 31) → **`400 {error: "failed to find next date"}`**.
Client must surface this verbatim-ish. Note the error body here is a plain
`{error: string}`, NOT the OpenAI-style `{error: {message, ...}}` envelope
other endpoints use — parse defensively.

**Job create title-collision analogue:** job `name` uniqueness behaves like
session title (400 field will tell).

### Multiplex routing (verified — migration doc §9)

- Unprefixed routes **and `/p/default/`** authenticate with the **default profile's key**.
- `/p/<name>/` requires **that profile's own key** (401 with any other key — 12/12 matrix).
- `/p/<name>/api/sessions` returns only that profile's sessions (data isolation verified).
- `Authorization: Bearer <profile's own key>` header, identical scheme on every prefix.

---

## 2b.1 Per-profile gateway records

**Files:** `src/store/gateway.ts`, `src/services/gateway-api.ts`, `src/app/PairingScreen.tsx`, `src/app/composition.tsx`

### 2b.1.1 `src/store/gateway.ts`

Extend the Gateway record with a profile label + display name:

```typescript
export interface Gateway {
  id: string;
  label: string;                 // display name, user-editable (was auto "Hermes vX")
  base_url: string;              // e.g. "http://192.168.1.67:8642" or "http://192.168.1.67:8642/p/finance"
  profile: string | null;        // NEW: null = default profile; "finance" = named prefix
  key_ref: string;
  added_at: number;
  last_connected_at: number | null;
}
```

Changes to the store:

```typescript
interface GatewayStore {
  gateways: Gateway[];
  activeGatewayId: string | null;
  addGateway: (gw: Gateway) => void;
  removeGateway: (id: string) => void;
  setActive: (id: string) => void;
  // NEW: preferred default selection
  // Auto-select logic on first add: prefer profile === null record
  // (i.e. the default profile), else first-added.
}
```

**Acceptance (PR-1):**
- `addGateway` sets `activeGatewayId` to the new record **only if none active yet**;
  when choosing the initial active from multiple adds in one session, the
  `profile === null` record wins.
- `removeGateway` of the active record falls back to a `profile === null`
  record first, else first remaining.

### 2b.1.2 `src/services/gateway-api.ts`

The GatewayAPI already builds `url = baseUrl + path` — passing a prefixed
`base_url` from PairingScreen works today (verified in migration probes).
**No prefix-splitting needed in the API class.** Add only:

```typescript
/**
 * Pin/unpin a session (PR-3). Wire-verified route:
 * PATCH /api/sessions/{id} with {pinned: bool} — returns the wrapped
 * {object, session} shape like every other single-session mutation.
 * Normalizes to a bare row.
 */
async pinSession(sessionId: string, pinned: boolean): Promise<SessionResponse> {
  const resp = await this.request<{ object: string; session: SessionResponse }>(
    `/api/sessions/${sessionId}`,
    { method: 'PATCH', body: JSON.stringify({ pinned }) },
  );
  return resp.session;
}

/** GET /api/jobs — Scheduled Jobs (Phase 2b). */
async listJobs(): Promise<{ jobs: JobRecord[] }> {
  return this.request<{ jobs: JobRecord[] }>('/api/jobs');
}
```

(POST/PATCH/DELETE jobs are **out of scope** this phase — read-only v1.)

**Fix the wrapped-response bug** (new methods + fixes at the same time):

```typescript
// createSession/getSession/forkSession/pin/archive all return the
// wrapped shape; normalize at the API layer so callers see bare rows
// (only listSessions returns bare rows, inside data[]):
async createSession(title?: string): Promise<SessionResponse> {
  const resp = await this.request<{ object: string; session: SessionResponse }>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return resp.session;   // ⚠️ current phase-2 code returns the raw wrapper — FIX
}
// getSession() and forkSession(): same unwrap pattern — replace
// `return this.request<SessionResponse>(...)` with the resp.session form.
```
(Exception: `listSessions` already returns bare rows in `data` — leave as is.)

### 2b.1.3 `src/app/PairingScreen.tsx`

Add a profile-URL template row above the input pair:

```typescript
// Two chips: "Default profile" → prefills http://<host> (whatever user typed host)
// "Named profile…" → prompts for name, prefills http://<host>/p/<name>
```

Implementation notes:
- Keep it dumb: two `<Pressable>` chips that mutate `baseUrl` state.
- Copy under the chips: "Each Hermes profile pairs with its own key.
  A named profile without its own API_SERVER_KEY is unreachable — that's a
  server-side rule, not a typo." (verbatim-verified behavior: 401 fail-closed).
- Store `profile: null` when the URL is unprefixed; `profile: <name>` when
  the URL ends in `/p/<name>` (parse, don't ask).

**Acceptance (PR-2):** pairing a prefixed URL produces a Gateway with
`profile: "<name>"` and works end-to-end (capabilities probe passes through
the prefix — verified in migration probes).

---

## 2b.2 Sessions-tab rail shape

**Files:** `src/app/SessionsScreen.tsx` (major reshape), `src/components/SessionRow.tsx` (minor), `src/store/sessions.ts` (minor)

### 2b.2.1 Display sections

The screen renders up to four sections in this fixed order:

1. **Pinned** — only when ≥1 pinned session exists.
2. **Sessions** — sessions with `source` ∈ {api_server, desktop, dashboard, cli, unknown}.
3. **Per-platform Messaging sections** — one collapsible section per platform source (`telegram`, `discord`, `slack`, `signal`, `whatsapp`, `email`, …). Hidden if none.
4. **Scheduled Jobs** — only when ≥1 job exists. Rendered as non-session cards.

New-session CTA stays top-right (`+ New`), matching desktop's nav-row placement semantics.

### 2b.2.2 Pinning (PR-3)

**Server-pinned first (wire-verified PATCH route):**
```typescript
// src/hooks/useSessionActions.ts (extend)
async function togglePin(sessionId: string, pinned: boolean): Promise<void> {
  const updated = await api.pinSession(sessionId, pinned);  // PATCH {pinned}
  upsertSessions([updated]);  // last-write-wins on last_active still applies
}
```
**Local reorder:** hand-picked pin order persists in MMKV per-gateway-id
(`pin_order_<gatewayId>`), like desktop's localStorage approach. Applied on
render: server-pinned rows first (in hand-picked order), then the unpinned
section. If a pinned id isn't in a current full-sync yet (fresh install,
sparse page), fall back to server-recency order — never blank.

**Acceptance (PR-3):**
- Pin via row context menu → optimistic list reorder → server PATCH →
  rollback + error toast on PATCH failure (desktop's "optimistic-then-honest"
  rule).
- Pin order survives app restart (MMKV persist).
- Pinned rows render exactly once (in Pinned section, not also in Sessions).

### 2b.2.3 Per-source messaging groups (PR-4)

Local derivation over the already-synced store:

```typescript
// Sources that stay in the MAIN Sessions list (not platform sections).
// Everything else known becomes its own collapsible group.
const NON_SESSION_SOURCES = new Set([
  'api_server', 'desktop', 'dashboard', 'cli',
]);
// Platform sources that get their OWN section (extends SOURCE_BADGES from
// phase 2 — the badge map doubles as the known-platform registry; add here
// anything without a badge yet):
const KNOWN_PLATFORM_SOURCES = new Set([
  'telegram', 'discord', 'slack', 'signal', 'whatsapp', 'email',
  'matrix', 'imessage', 'sms', 'teams', 'line',
]);
```

```typescript
const messagingGroups = useMemo(() => {
  const bySource = new Map<string, SessionRow[]>();
  for (const row of sessions) {
    // Main-list sources and unknown/missing sources stay in "Sessions".
    if (NON_SESSION_SOURCES.has(row.source) || !row.source) continue;
    if (SOURCE_BADGES[row.source] === undefined && !KNOWN_PLATFORM_SOURCES.has(row.source)) continue;
    if (row.pinned) continue;                            // pinned → Pinned only
    bySource.set(row.source, [...(bySource.get(row.source) ?? []), row]);
  }
  return [...bySource.entries()]
    .map(([source, rows]) => ({
      source,
      label: SOURCE_BADGES[source] ?? source,
      rows: rows.sort((a, b) => b.last_active - a.last_active),
    }))
    .sort((a, b) => b.rows[0].last_active - a.rows[0].last_active);
}, [sessions]);
```

Collapsible sections (persisted open-state in MMKV
`messaging_open_<gatewayId>`). Rows inside use the standard SessionRow.
Limit: show first 3 rows + "Show N more" disclosure per section (matches
desktop's compact behavior).

**Acceptance (PR-4):** a session created via Telegram (`source: "telegram"`)
appears in the Telegram section, not the main Sessions section.

### 2b.2.4 Scheduled Jobs section (PR-5)

`GET /api/jobs` on tab mount (cheap; only when jobs exist). Renders:

```
Scheduled Jobs
┌────────────────────────────────┐
│ ⏰ garmin-fetch                 │
│    Sometime Sundays @ 08:30    │  ← next_run_at formatted
│    cron · enabled              │
└────────────────────────────────┘
```

Read-only this phase (no pause/resume/delete). `next_run_at` ISO →
local-time formatting helper. Errors (500, 401) surface as a section-level
error state, not a global one.

**Acceptance (PR-5):** with 1 active job on the paired gateway, the section
appears with correct name + next-run time; with 0 jobs, section is hidden
(not an empty card).

---

## 2b.3 Profile switcher (bottom of tab)

**Files:** `src/app/SessionsScreen.tsx` (footer), `src/store/gateway.ts` (selector)

Bottom-of-tab row (mirrors desktop's profile rail placement):

```
[●] default     ← active mark (accent dot)
[ ] finance
[ ] health
```

- One row per gateway record. Tap = `setActive(id)` → sessions store resets
  (watermark + sessions Map wipe) → re-sync runs against the new prefix.
- Sessions store scoping reworks to the patterns already in composition.tsx —
  per-gateway analytics services already key on gatewayId; sessions store
  now keys its Map per gateway id too:

```typescript
// src/store/sessions.ts — the store becomes per-gateway keyed at CALL time,
// not at creation time (single store instance, scoped selectors):
sessions: Map<string, Map<string, SessionRow>>   // gatewayId → row map
```

(Implement as nested Map keyed by gatewayId; selectors take gatewayId
explicitly — this avoids a store-swap dance on switch.) Watermark rides the
same nested structure.

**Acceptance (PR-2 cont.):**
- Tapping finance shows only finance's sessions (verified in migration: per-prefix data isolation exists).
- Active mark + row labels persist across restarts (MMKV).

---

## 2b.4 Client-side search

**Files:** `src/app/SessionsScreen.tsx` (search input above the list), `src/store/sessions.ts` (selector)

Debounced (200ms) client-side filter over the synced store, matching desktop's
merged client+server behavior minus the server leg:

```typescript
const visible = useMemo(() => {
  if (!trimmedQuery) return scopedSessions;
  const q = trimmedQuery.toLowerCase();
  return scopedSessions.filter(s =>
    s.title?.toLowerCase().includes(q) ||
    s.preview?.toLowerCase().includes(q) ||
    s.model?.toLowerCase().includes(q));
}, [scopedSessions, trimmedQuery]);
```

Copy when no match: `No local matches for "<q>"` + a note that server-side
search isn't available (desktop-only via RPC; logged upstream).

**Out of scope:** transcript-content search (`/api/sessions/{id}/messages` is
per-session, `token_count`-only metadata here; content search = Phase 3+
once a real search endpoint lands upstream).

**Acceptance (PR-6):** typing a partial title narrows within one frame batch;
a cross-source match surfaces the source badge; empty results show the
explicit copy (NOT the generic "No sessions yet").

---

## 2b.5 What is explicitly NOT in this phase

| Item | Reason |
|---|---|
| Projects / Artifacts rail items | No REST surface exists (404 verified); desktop implements over JSON-RPC. Tracked for upstream feature request. |
| Capabilities / Skills browser | `GET /v1/skills` still 500s on v0.21.5 (re-verified 2026-10-03). Out until upstream fix; gateway `capabilities` matrix itself already shown at pairing. |
| Profile enumeration | `profiles.list` is JSON-RPC-only. Manual pairing per profile is the v1 path. |
| Jobs write operations (pause/resume/edit/create/delete from the app) | Read-only this phase; dedicated routes/partial-patch need wire tests before UI commits to them. |
| Transcript content search | Per-session-only message REST; real search = upstream ask. |
| Cross-profile `@session` links, grouped-view multi-profile fan-in | Desktop-only concepts; mobile uses gateway-record switching. |

---

## 2b.6 Test plan

Per repo conventions (`npm run test`, jest, existing patterns in
`src/services/__tests__/` and `src/components/__tests__/`):

| Area | Test file | What's asserted |
|---|---|---|
| Wrapped-response fix | `src/services/__tests__/gateway-api.test.ts` (extend) | createSession/getSession/fork unwrap; PATCH pin returns bare row |
| Pin toggle | `src/hooks/__tests__/useSessionActions.test.tsx` (new or extend) | optimistic set → PATCH → rollback on failure |
| Per-source grouping | `src/store/__tests__/sessions.test.ts` (extend) | telegram/discord rows land in their own sections; pinned excluded from groups |
| Store scoping | same | nested Map keyed by gatewayId; watermark per gateway; wipe on switch |
| Jobs list+format | `src/services/__tests__/gateway-api.test.ts` (extend) | `{jobs:[...]}` unwrap + `failed to find next date` error body parse |
| Profile chips | `src/app/__tests__/pairing-flow.test.tsx` (extend) | chip → baseUrl mutation; prefixed URL sets profile label |
| Search | `src/app/__tests__/sessions-search.test.tsx` (new) | debounce; multi-field match; explicit empty-state copy |

⚠️ **Jest/uuid note (from phase-2 execution):** `uuid@14` is ESM-only — jest
mock/transformIgnorePatterns handling already exists from Phase 2; reuse, don't
rediscover.

---

## 2b.7 Verification Checklist

| # | Check | How to verify |
|---|---|---|
| 1 | `npm run test` | all suites green (existing + new) |
| 2 | `npm run lint` | clean |
| 3 | `npx tsc --noEmit` | zero errors (strict mode on) |
| 4 | Emulator: pair default-profile gateway (unprefixed URL) and see default-profile sessions | manual, adb port-forward per existing setup |
| 5 | Emulator: pair finance via `/p/finance` with its (new) distinct key; switch via bottom rail; see only finance's sessions | manual |
| 6 | Emulator: pair health via `/p/health` + its key; switch; see only health's sessions | manual |
| 7 | Emulator: pin a session → Pinned section, hand-pick order, restart app, pin order survives | manual |
| 8 | Emulator: switch profiles → Pinned/Sessions/Messaging/Job sections all re-scope (no cross-profile bleed) | manual |
| 9 | Emulator: jobs section appears correctly (mock a job on the gateway first, then delete it) | manual |
| 10 | Emulator: search narrows within ~1 frame; empty search shows explicit copy | manual |

---

## 2b.8 New requirements introduced by this phase (PR-1..PR-6)

For traceability, the new requirements this phase owns (no requirements-doc
amendment needed until you confirm — they originate in the 2026-10-02/03
discussion):

- **PR-1** — Gateway records support N profiles via per-profile URL prefixes; default profile's record auto-selects first.
- **PR-2** — Switching profiles = switching gateway records; sessions/runs/jobs/cost all re-scope per record; no cross-profile bleed.
- **PR-3** — Pinned section mirrors desktop: server flag (PATCH verified) + hand-picked local order, optimistic-with-rollback, survives restart.
- **PR-4** — Non-agent sources (telegram/discord/…) render as collapsible per-source sections, not main-list rows.
- **PR-5** — Scheduled Jobs appears as a read-only section when jobs exist (name + next run + enabled), fed by `GET /api/jobs` (verified).
- **PR-6** — Client-side search narrows the synced store on title/preview/model with an explicit "server search unavailable" empty-state.

---

## Execution Log (2026-10-04)

**Commit:** `513e91a` "Phase 2b: Sessions tab as rail hub (pinning, source groups, jobs, profiles, search)" — 20 files, +1814/−160.
**Agent:** OpenCode `build` agent, `opencode-go/glm-5.3-flash`, ~35 min runtime (incl. one orchestrator-side discovery: `--model` requires `provider/model`; bare names die at bootstrap with a misleading server error — recorded in the opencode skill).

**Verification results (independently re-run by orchestrator, not trusted from agent):**
- `npx tsc --noEmit` — clean (exit 0)
- `npm run lint` — 0 errors, 2 pre-existing warnings
- `npm run test` — 26/26 suites, 253/253 tests

**Deviations:** 8 logged in `docs/impl/phase-2b-execution-notes.md` (committed with the code). Notable: pairing tests live in `src/__tests__/` not `src/app/__tests__/`; **PF-03 pairing 401 fail-safe was ALREADY failing on HEAD and was fixed** (delete-key-on-401); pin reorder = context-menu Up/Down (plan didn't pin a gesture); FlashList mocked flat in jsdom tests (recycling contract → emulator check).

**Remaining:** §2b.7 items 4–10 (emulator manual checks).

---

## Next: [[phase-3-chat-runs|Phase 3 — Chat & Runs]] (unchanged; depends on Phase 2 + 2b)
**Immediate next action (this branch):** manual emulator pass through §2b.7 items 4–10 — pair default/finance/health via their prefixes, verify per-profile isolation, pin persistence across restart, jobs section, search behavior. Then: push + PR.
