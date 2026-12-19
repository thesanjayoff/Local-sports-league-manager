# Vilaiyattu (விளையாட்டு)

A self-hostable, offline-first, bilingual (**Tamil & English**) local sports league and tournament manager built from scratch.

**Zero ads. Zero betting, odds, or fantasy features. Zero data sales. Zero telemetry.**

> Rename the application everywhere from a single constant: `APP_CONFIG.name` and `APP_CONFIG.tamilName` in [src/shared/config.ts](src/shared/config.ts).

## Stack & Justification

| Concern | Choice | Why |
|---|---|---|
| Organiser & scorer offline app | Installable PWA (Service Worker + IndexedDB queue) *(UI pending design approval — see Status below)* | Zero app-store friction for local volunteers, runs on low-end Android phones & laptops, shares one codebase with the server |
| Fast spectator public page | Server-rendered HTML + SSE live updates (polling fallback) | Works on weak 3G connections and basic information remains usable without JavaScript |
| Self-hostable server (single container) | Node.js ≥22 (`node:http`, `node:sqlite`, `node:crypto`, native TypeScript strip-types) | Zero native-addon build pain, tiny runtime footprint, single SQLite volume |
| Constraint-based scheduling | Google OR-Tools CP-SAT (`scheduler/cp_sat_solver.py`) | Proven exact solver for rest windows, venue concurrency, blocked dates, conflict-free officials, and minimal-disruption rescheduling |
| Languages | Tamil Unicode + English (`src/i18n/en.ts`, `src/i18n/ta.ts`) | Bilingual keys throughout UI, notices, tie-break explanations, and exports |

## Quick Start

### Local (Node.js ≥22.5 + Python 3.10+ with `ortools`)

```bash
# Install OR-Tools if not already installed
pip install ortools

# Start server (seeds fictional Tamil & English demo data on first run)
npm start

# Run all unit & API tests
npm test

# Run automated OR-Tools, rescheduling & integrity evaluation
npm run eval
```

### Single Container (Docker)

```bash
docker build -t vilaiyattu .
docker run -p 3000:3000 -v vilaiyattu-data:/data vilaiyattu
```

Demo accounts created on first run (override with `DEMO_ORGANISER_PASS`, `DEMO_SCORER_PASS`, `DEMO_MANAGER_PASS` env vars):
- `organiser` / `vilaiyattu-demo-2026`
- `scorer1` / `scorer-demo-2026`
- `captain1` / `manager-demo-2026`

## Enforced Principles

1. **Rules are data, not code** ([src/shared/rule-templates.ts](src/shared/rule-templates.ts)): 11 starter templates (kabaddi, kho-kho, volleyball, throwball, football, hockey, basketball, badminton, table tennis, carrom, cricket) plus timed athletics/swimming modes, each with published official source notes and dates. Every starter template requires organiser confirmation, and every override requires a reason and appears publicly.
2. **Result integrity** ([src/shared/audit.ts](src/shared/audit.ts), [src/shared/integrity.ts](src/shared/integrity.ts)): Append-only SHA-256 hash-chained audit log, match workflow states (`scheduled`, `in_progress`, `half_time`, `provisional`, `confirmed`, `disputed`, `corrected`, `postponed`, `abandoned`, `walkover`, `forfeit`), required post-confirmation edit reasons, and human-review-only anomaly flags (`late_edits`, `unusual_account`, `impossible_score`, `rapid_reversals`, `excessive_cards`).
3. **Children's & DPDP privacy** ([src/shared/privacy.ts](src/shared/privacy.ts)): Private dates of birth (never returned on public DTOs), public name display options (`full_name`, `first_initial`, `jersey_only`), minors without guardian consent automatically forced to `jersey_only`, consent tracking for names/photos, and configurable post-retention anonymization.
4. **No betting, ever**: Entry fees are strictly record-only with receipts/notes and an optional `upi://pay` link for the organiser's own UPI ID.
5. **Visible fairness**: Every standing row carries bilingual English & Tamil tie-break explanations, and the scheduler outputs per-team fairness reports and plain-language infeasibility diagnoses.
6. **Organiser decides**: The app never cancels, postpones, or disqualifies automatically. Weather/safety decisions and disciplinary suspensions require organiser approval.

## Architecture & Data Model

- `src/shared/config.ts` — single app name/branding config constant.
- `src/shared/types.ts` — canonical domain types.
- `src/shared/rule-templates.ts` — official-source starter templates, validation, override logger.
- `src/shared/formats.ts` — seeded PRNG, circle-method round robin & mirroring, single/double elimination (seeding, byes, 3rd place, institution protection), group+KO snake draft, Swiss pairing, ladder divisions, chained stages, bracket advancement.
- `src/shared/standings.ts` — standings & recursive mini-league tie-break engine (FIVB 3-2-1-0, set/point ratios, kabaddi diff/match & bonus, FIBA 2-1-0 forfeit, ICC cricket NRR with base-6 balls & full-quota all-out rule, fair play, Buchholz, seeded draw of lots).
- `src/shared/scoring.ts` — event-sourced scoring state machines for all sport models with non-destructive undo.
- `src/shared/sync.ts` — idempotent multi-device offline event-log merge with conflict flagging.
- `src/shared/eligibility.ts` — squad, mandatory role, age-on-reference-date, duplicate player, student ID, and suspension checks.
- `src/shared/stats-festival.ts` — leaderboards, clean sheets, and multi-sport festival general championship points table.
- `scheduler/cp_sat_solver.py` + `src/server/scheduler.ts` — Google OR-Tools CP-SAT solver, infeasibility diagnosis, relaxation suggestions, minimal-disruption rescheduling, diffing, manual drag-and-drop conflict validation.
- `src/server/db.ts` — SQLite WAL schema (users, sessions, invitations, festivals, seasons, tournaments, teams, players, venues, officials, matches, scoring_events, schedule_versions, audit_log, anomaly_flags, discipline_records, protests, notices, equipment_checklists, awards, push_subscriptions, soft_deleted).
- `src/server/security.ts` — `scrypt` password hashing, 256-bit tokens, RBAC matrix, team isolation, sliding-window rate limiter, CSP headers, CSV formula escaping, magic-byte image validation, AES-256-GCM encrypted backup/restore.
- `src/server/exports.ts` — RFC 5545 `.ics` calendar feeds, UTF-8 BOM CSV, Excel `.xls` SpreadsheetML, minimal PDF 1.4 binary, WhatsApp/SMS/email click-to-chat links, UPI URI.
- `src/server/ai-adapter.ts` — optional AI features OFF by default; local factual summaries and prompt-injection-sanitized sheet parsing with zero external data transfer.
- `src/server/seed.ts` — bilingual fictional demo dataset (16-team kabaddi, 8-team football, 8-team volleyball, U-17 junior badminton minor-privacy demo, Kaveri multi-sport festival).

### Adding a New Sport Rule Template

1. Add the sport key to `SportId` in `src/shared/types.ts`.
2. Add its bilingual display name to `sports` in `src/i18n/en.ts` and `src/i18n/ta.ts`.
3. Add a starter `RuleSet` entry to `STARTER_RULE_TEMPLATES` in `src/shared/rule-templates.ts` with `isStarterTemplate: true`, `requiresOrganiserConfirmation: true`, `sourceNote`, and `sourceDate`.
4. Add unit tests covering its validation, scoring model, and tie-break order.

## Key API Endpoints

- `GET /api/health`
- `GET /api/rule-templates`
- `GET /api/tournaments`
- `GET /api/public/tournaments/:slugOrId?includeProvisional=true&lang=ta`
- `GET /api/festivals`
- `GET /api/events/:tournamentId` (Server-Sent Events live stream)
- `GET /api/export/:slugOrId/calendar.ics[?teamId=...&venueId=...]`
- `GET /api/export/:slugOrId/fixtures.csv`
- `GET /api/export/:slugOrId/workbook.xls`
- `GET /api/export/:slugOrId/fixtures.pdf`
- `POST /api/auth/login` | `POST /api/auth/logout`
- `POST /api/tournaments` | `POST /api/tournaments/:id/rules/override`
- `POST /api/tournaments/:id/generate-fixtures` | `POST /api/tournaments/:id/schedule`
- `POST /api/register/:registrationToken`
- `POST /api/matches/:id/sync` | `POST /api/matches/:id/result`
- `GET /api/audit/:tournamentId` | `GET /api/audit/:tournamentId/verify`
- `POST /api/backups/export` | `POST /api/tournaments/:id/anonymize-expired`
- `POST /api/share-links` | `GET /api/ai/match-summary/:matchId` | `POST /api/ai/parse-sheet`

## Measured Evaluation Results

Run via `npm test` and `npm run eval` (2026-12-19, Node v26.13.0, Python 3.12.10, OR-Tools 9.15.6755):

- **Unit & API tests**: `27/27` passed (including `160` randomized & edge-case tie-break scenarios across 8 sports, all format generators, scoring state machines, 3-device offline sync merge, audit hash-chain tampering, RBAC, AES-256-GCM backups, and API minor-privacy stripping).
- **OR-Tools CP-SAT Scheduler** (6/6 benchmark cases feasible):

| Scenario | Status | Solve Time | Venue Util. | H/A Breaks (Theoretical Min) |
|---|---|---|---|---|
| 4 teams RR, 1 venue, 1 day | OPTIMAL | 120.7 ms | 46.2% | 2 (min 2) |
| 6 teams RR, 2 venues, 2 days | OPTIMAL | 458.4 ms | 28.8% | 4 (min 4) |
| 8 teams RR, 2 venues, 3 days | FEASIBLE | 5098.6 ms | 38.9% | 6 (min 6) |
| 8 teams SE, 2 venues, 2 days | OPTIMAL | 94.9 ms | 16.7% | 0 |
| 12 teams Group+KO, 3 venues, 3 days | OPTIMAL | 1265.1 ms | 22.2% | 6 |
| 16 teams Group+KO, 4 venues, 3 days | OPTIMAL | 2273.1 ms | 20.5% | 8 |

- **Infeasibility Diagnosis**: On an intentionally impossible 6-team RR in 3 hours on 1 court, OR-Tools correctly returned `feasible=false` with 8 diagnostic messages (`"Venues provide only 3 slot(s) (3.0 hours), but 15 match(es) need 15.0 hours."`) and 5 ranked relaxation options.
- **Rain-out Rescheduling (minimal disruption)**: Closing Venue 1 on Day 1 moved **4 matches** with `movePenalty=300` (230.9 ms) vs **11 matches** with `movePenalty=0` (214.7 ms) — **63.6% fewer schedule disruptions**.
- **Integrity Flags (seeded incidents)**: TP=3, FP=0, FN=0, TN=3 (**100% precision, 100% recall**).

## Honest Limitations & Not Yet Completed

- **Visual UI / PWA screens**: The backend currently serves a minimal HTML index at `/`. Full styled spectator, organiser, scorer PWA, live TV display, bracket, poster, and certificate screens are held pending design-system generation in Juice (account balance exhausted) or approval to proceed with an original CSS design system.
- **Real-world field evaluation**: The automated harness covers scheduling, tie-breaks, sync merge, security, and privacy invariants, but real volunteer scorer usability sessions (≥8 scorers across 4 sports), simulated 3G/hundreds-of-viewers load testing, and ≥2 live college/club tournaments have **not** been executed in this automated build.
- **PDF Tamil glyphs**: The zero-dependency binary PDF 1.4 generator (`generateSimplePdf`) currently outputs ASCII-safe Helvetica text; full Tamil script PDFs require browser print-to-PDF (HTML stylesheet with Noto Sans Tamil) or embedding a subsetted Tamil TTF font.
- **Scale testing**: Full 300-schedule sweep up to 64 teams / 6 venues can be executed via extending `cases` in `scripts/evaluate.ts`, with larger time limits recommended above 24 teams.
- **Legal disclaimer**: The built-in DPDP Act privacy notice is a plain-language summary, not legal advice. Organisers remain Data Fiduciaries for their tournaments.
