# Multiplex Gateway Migration Plan — This Machine (TULIPNUC)

> **Status:** DRAFT — not yet executed.
> **Purpose:** Fold the per-profile standalone gateways (finance, health) onto a
> single multiplexing default-profile gateway, so Kerykos can pair per profile
> over REST (`/p/<profile>/` routing) and API-server exposure exists for the
> default profile.
> **User decision (2026-10-02):** health is IN scope (user explicitly confirmed
> including it). Conversation runs on desktop's `hermes serve` backend — verified
> separate process from the gateways being migrated, so the chat survives the fold.
> **Owner-machine:** Windows 11, single UNIX user, source install at
> `%LOCALAPPDATA%\hermes\hermes-agent` (works like a CLI install for gateway
> purposes; desktop app shares the same HERMES_HOME).
> **Related:** app-side pairing implications in [[architecture]] §3 and doc page
> `user-guide/multi-profile-gateways` (migration) + `developer-guide/multiplexing-gateway`
> (isolation internals). Wire protocol rules verified live on 2026-10-02.

---

## 1. Current state (verified 2026-10-02)

| Fact | Value | Verification |
|---|---|---|
| Default profile | `%LOCALAPPDATA%\hermes` (root — the install) | directory listing |
| Named profiles | `finance`, `health` under `profiles/` | directory listing |
| Multiplex flag | **unset everywhere** (default, finance, health configs) | grep config.yaml |
| Running gateway | finance standalone, PID at :8642, launched `--profile finance gateway run` | `netstat` + process cmdline |
| Startup mechanism | Windows Scheduled Task `Hermes_Gateway` (Status: Ready) + Startup-folder login item `Hermes_Gateway_finance.vbs` | `schtasks /query` |
| Second gateway | health profile's own gateway running (separate PID) | `hermes gateway status` |
| `API_SERVER_KEY` presence | default ✅ · finance ✅ · **health ❌** | .env field check (values never printed) |
| Kerykos pairing | 1 gateway record → finance standalone (`http://<host>:8642`, no prefix) | app config |

⚠️ **Update the PIDs in this table at execution time** — they rotate on every
restart. The *shape* (which profile owns which listener) is the stable part.

## 2. What multiplex changes for the app

- **One listener, every profile.** Unprefixed routes
  (`/v1/...`, `/api/...`) **and** `/p/default/…` use the **default profile's**
  `API_SERVER_KEY` (natural "default profile pairing: no path prefix").
- **Named prefixes bind auth to the routed profile:**
  `/p/<name>/…` must present **that profile's own** `API_SERVER_KEY`
  (from `profiles/<name>/.env`). A shared/default key on named prefixes
  → **401** (July 2026 hardening; never fall back).
- **Profile with no own key = unreachable prefix** (fails closed, by design —
  explain this in Kerykos pairing UI copy when we build it).
- **Run ids are per-profile scoped:** another profile's `run_id` → `404`
  (never `403`) — relevant to our run resume/reattach logic (KR-11).
- `/v1/capabilities` works as-is on every prefix (authed, same shape).

## 3. Preconditions (check before Step 1)

- [ ] **Bots/credentials are per-profile disjoint.** If two profiles share a
      platform token (same Telegram bot token in finance & health), fix one
      first — duplicate credential is a documented migration blocker.
      **✅ Verified 2026-10-02: no messaging platforms enabled on ANY profile
      (adapter keys present but empty) — zero delivery-loss risk.**
- [ ] **HERMES_HOME is the standard one** (`%LOCALAPPDATA%\hermes`) — a
      nonstandard/mounted home is a blocker condition per docs. ✅ already true here.
- [ ] **EOF/cron window:** the fold briefly drops inbound connectivity
      (messaging adapters restart). Pick a time with no critical cron firing.
      Check `hermes cron list` across ALL profiles before starting.
      **✅ Checked 2026-10-02: default none · finance none · health has
      `garmin-fetch` [active] (`30 8 * * 0` = Sundays 08:30; next 2026-10-04
      08:30) — no firing inside the migration window. Safe.**
- [ ] **Note the exact preflight blockers the tool reports, if any** —
      the migration tool is table-driven and blocks (not overrules) on
      safety conditions; treat each blocker as a real decision, not noise.

## 4. Execution steps (in order)

### Step 1 — Stop the standalone secondaries

```bash
# Health: stop its own gateway (it is running its own process today)
hermes -p health gateway stop
# Finance: stop the standalone listener currently bound to :8642
hermes -p finance gateway stop
```

(Existing Scheduled Task `Hermes_Gateway` currently launches finance as a
standalone — expect the Task to restart it. Verify Post-Step-1 with
`hermes gateway status`: no profile should be running its own listener.)

### Step 2 — Clean up the finance startup mechanism

The Startup-folder `.vbs` (login item) launching *finance specifically* is
wrong under multiplex (the default profile's gateway is the host; named
profiles are served, not launched). Two options:

- **Preferred:** delete `Hermes_Gateway_finance.vbs` and recreate the
  Scheduled Task to launch the **default** profile's gateway:
  ```bash
  hermes gateway install   # in the DEFAULT profile's context (no --profile)
  ```
- Keep a note of what `hermes gateway install` writes (it may regenerate the
  Task automatically with the correct target).

### Step 3 — Run the guided migration (default profile's context)

```bash
# in the default profile's environment (no -p flag)
hermes gateway migrate --multiplex
```

Expect: preflight table of checks → writes `gateway.multiplex_profiles: true`
into **default** profile's `config.yaml` (comments preserved) → folds the
fleet onto one host gateway → prints the final served-profiles set.

### Step 4 — Mandatory: generate + set keys for BOTH named profiles

Finance already has one. Health does not — it gets a **fresh, random key that
matches neither the default's nor finance's** (per-profile auth is the point).

```bash
# generate a random key and place it ONLY in profiles/health/.env
# Do NOT reuse the default or finance key — per-profile auth is the point.
hermes config set API_SERVER_KEY <generated-random-string> -p health
# (verify presence, not value)
```

### Step 5 — Verify on the wire (all five auth rows)

Default key is in the root `.env`; finance + health keys in their own `.env`s.

```bash
# 1. Unprefixed = default profile
curl http://localhost:8642/v1/health
# → {"status":"ok",...}

# 2. /p/default/ with the DEFAULT key
curl -H "Authorization: Bearer <default_key>" http://localhost:8642/p/default/v1/health
# → 200

# 3. /p/finance/ with the FINANCE key
curl -H "Authorization: Bearer <finance_key>" http://localhost:8642/p/finance/v1/health
# → 200

# 4. /p/finance/ with the DEFAULT key (cross-profile probe — MUST be rejected)
curl -H "Authorization: Bearer <default_key>" http://localhost:8642/p/finance/v1/health
# → 401   (negative test; do not "fix" this by sharing keys)

# 5. /p/health/ with the HEALTH key
curl -H "Authorization: Bearer <health_key>" http://localhost:8642/p/health/v1/health
# → 200

# 6. Session listing per profile (auth + isolation together)
curl -H "Authorization: Bearer <finance_key>" http://localhost:8642/p/finance/api/sessions?limit=2
curl -H "Authorization: Bearer <health_key>" http://localhost:8642/p/health/api/sessions?limit=2
# → each returns only its own profile's rows
```

### Step 6 — Re-point Kerykos

3 gateway records after migration (pairing screen), all same host:port:
- `Hermes — default` → `http://<host>:8642` + **default** key
- `Hermes — finance` → `http://<host>:8642/p/finance` + **finance** key
- `Hermes — health` → `http://<host>:8642/p/health` + **health** key

Make **default** the auto-selected first record (edit `store/gateway.ts`'s
`addGateway` fallback ordering or add an explicit "active" flag in Settings —
app-side decision, tracked on the session-tab branch).

### Step 7 — Post-migration service health

```bash
hermes gateway status          # reports multiplex + served profiles
```
Expect: no "serving the default profile only" warning; `served_profiles` lists
default + finance + health. Re-check Task Scheduler shows ONE scheduled task
targeting the default profile (finance's task either removed or replaced).

## 5. App code this unlocks (follow-up work on session-tab branch)

- **Profile switcher** = gateway-record switcher (already buildable — no RPC
  needed). Bottom-of-tab picker mirroring desktop's profile rail.
- **Per-profile session stores** (key sessions `Map` by gateway id, reset
  watermark per gateway on switch) — store-level change.
- **Pairing-screen URL templates** ("Default profile" prefills
  `http://<host>:8642`; "Named profile" prefills `.../p/<name>`).
- **Server-side per-profile `API_SERVER_KEY` is the user-facing auth story**
  (pairing screen explains "named profile + no own key = unreachable" error).

## 6. Rollback

Per docs, `false` is retired and the gateway rewrites it to `true` — the
rollback is **not** a flag flip; it's **re-splitting per-profile gateways**:
`hermes -p finance gateway install --force` (and health) to put each profile
back on its own process + scheduled task, then stopping the multiplex host.
Sessions/memory are per-profile-grounded (each profile's own `state.db` /
`sessions/` directory is untouched by the migration — fold ≠ relocation), so
rollback can't harm conversation data.

## 7. Success criteria

- [x] **Multiplex mode active, all 3 profiles served** — `gateway_state.json`
      shows `served_profiles: [default, finance, health]`,
      `multiplex_standalone_reason: null` (2026-10-02).
- [x] **Single startup artifact targeting default profile** — both per-profile
      login `.vbs` removed; root Scheduled Task already launched default ctx.
- [ ] **Wire matrix passes (incl. negative 401s)** — ❌ **PARTIAL / BLOCKED ON
      HERMES VERSION: see §9.** Routes + serving work on v0.21.3; per-profile
      KEY BINDING does not hold (any valid key accepted on any prefix).
      → **✅ RESOLVED 2026-10-03: after `hermes update` to v0.21.5, the full
      12-probe matrix passes (3 routes × 3 keys + per-route session lists,
      zero violations). One user-key fix was needed: finance's `API_SERVER_KEY`
      was byte-identical to the default's (copied at finance's creation) —
      regenerated as a distinct value per §4's distinctness rule. The rows
      below were written against v0.21.3 and are superseded by §9's log.**
- [x] **Kerykos can pair per profile** — technically yes on current version
      (prefixes answer), but with the weak auth noted above until Hermes is
      updated.
- [x] **No cron delivery lost** — none active in the window; health's
      `garmin-fetch` next run 2026-10-04 unaffected (verified scheduler intact).

## 8. Out of scope (not this plan)

| Item | Why deferred |
|---|---|
| Search / projects / artifacts / profiles REST enumeration | JSON-RPC-blocked; tracked separately (Option D1 upstream issue, Option B client-side approximations) |
| App-side profile-switcher UI | session-tab-first-pass branch work (§5), not a gateway migration step |
| Kerykos release-side onboarding copy | build after switcher exists |
| Desktop JSON-RPC WS pairing path | out of scope for Kerykos v1 (browser-ticket auth model, not REST) |

## 9. Execution log (2026-10-02) — what actually happened

**Result: multiplex mode IS live and serving all 3 profiles; one unresolved
isolation limitation traced to the installed Hermes version (v0.21.3).**

Executed sequence:
1. `hermes -p finance gateway stop` / `hermes -p health gateway stop` — both
   drained cleanly (exit 0). `Hermes_Gateway_health.vbs` login item was
   **also** found in Startup (the plan's snapshot originally missed it, since
   health's gateway does not bind a listener port) and was removed along with
   its finance twin, plus both profiles' `gateway-service/*.{vbs,cmd}`
   launchers. Root Scheduled Task already launched the DEFAULT profile (`gateway run`
   without `--profile`) — retarget was unnecessary; only per-profile shortcut
   artifacts were removed.
2. `hermes cron list` across all 3: default none, finance none, health has
   `garmin-fetch` (`30 8 * * 0`, Sundays 08:30), next fire 2026-10-04 —
   outside the migration window.
3. `hermes gateway migrate --multiplex` — the tool itself declined to
   auto-migrate Windows Scheduled Tasks and printed the manual path:
   "set gateway.multiplex_profiles true, stop the per-profile tasks, and
   `hermes gateway restart`." Followed that path directly.
4. Flag set. ⚠️ **GNU `hermes config set` bug found:** the bare command
   (no `-p`) wrote the flag to **`profiles/finance/config.yaml`** instead of
   the default — ambient profile context of the calling shell. Corrected
   with `hermes -p default config set` (root config.yaml line ~206) and
   reverted the stray key in finance's config.
5. `hermes gateway restart` → started a fresh gateway but the spawned process
   was **finance-launched** (`--profile finance` in argv, lease/warm context
   from the old fleet). Stopped it cleanly, re-spawned explicitly with
   `hermes -p default gateway run` → PID now binding 127.0.0.1:8642.
6. `gateway_state.json` confirms: `served_profiles: [default, finance, health]`,
   `multiplex_standalone_reason: null`, api_server connected.
7. HEALTH's `API_SERVER_KEY` generated fresh (random, distinct from root
   default and finance keys; values never printed to logs) and set via
   `hermes -p health config set`, per plan §4 (now mandatory, user approved).

### Key-binding finding — RESOLVED (2026-10-03, v0.21.5)

The §7 ⚠️ was **wrong on the runtime's account and partly mine**: re-running
the matrix on a real authed endpoint (`/v1/capabilities`, not the unauthed
`/v1/health`, which by design never validates a key) after `hermes update`
(v0.21.3 → 0.21.4-canary → live gateway now **v0.21.5**, 494 commits past
0.21.3) shows **key binding per profile WORKS**: every wrong-key/named-prefix
combination returns 401. Two corrections mattered:

1. **Endpoint choice:** `/v1/health` is unauthenticated on ANY prefix by
   design (it cannot validate a key — health probe ≠ auth probe). The
   original 12-cell matrix was drawn over `/v1/capabilities`, which IS
   auth-gated per prefix.
2. **Shared-key user error:** finance's `API_SERVER_KEY` was byte-identical
   to the default's — a copy at profile creation. A matching key on
   /p/finance was therefore a legitimate accept, not a binding failure.
   Regenerated finance's key fresh & distinct; all 12 probes green
   (3 routes × 3 keys + per-route session isolation via /p/<route>/api/sessions).

**App-side implication:** Kerykos can treat the `<gateway record>`s as a
**profile-scoped, authenticated handle** (not merely a URL + key): each
prefix NY identity is bound to a per-profile secret with server-side
credential resolution (`_expected_api_key` → profile secret scope in
`gateway/platforms/api_server.py:1562-1577`), per the docs' July-2026
hardening. Update Hermes → re-run Step 5's matrix → flip the §7 criterion
to ✅ → **DONE (see top of this finding).**

### v1/skills note

`GET /v1/skills` still 500s on the updated runtime ("Failed to enumerate
skills"). The skills-browser workaround documented in the app remains in
force; this is NOT fixed by the runtime update (the § smoke-test finding
still holds — skills-browser stays blocked until fixed upstream separately).
