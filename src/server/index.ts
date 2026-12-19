import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { APP_CONFIG } from "../shared/config.ts";
import { STARTER_RULE_TEMPLATES, applyRuleOverride, cloneRuleTemplate, validateRuleSet } from "../shared/rule-templates.ts";
import { advanceBracket, countHomeAwayBreaks, generateFixturesForFormat, generateSwissRound } from "../shared/formats.ts";
import { computeStandings, selectBestAcrossGroups } from "../shared/standings.ts";
import { checkTeamEligibility } from "../shared/eligibility.ts";
import { anonymizePlayerRecord, isMinorOnDate, isPastRetention, toPublicPlayerDTO } from "../shared/privacy.ts";
import { derivedStateToResultSummary, reduceScoringEvents } from "../shared/scoring.ts";
import { mergeEventLogs } from "../shared/sync.ts";
import { canTransitionMatchStatus, detectMatchAnomalies, isConfirmationComplete } from "../shared/integrity.ts";
import { verifyAuditChain } from "../shared/audit.ts";
import { computeCleanSheets, computeFestivalChampionship, computePlayerLeaderboards } from "../shared/stats-festival.ts";
import { appendAudit, getDb, listAuditEntries } from "./db.ts";
import {
  getMatch,
  getTournamentBySlugOrId,
  listMatches,
  listOfficials,
  listPlayers,
  listTeams,
  listTournaments,
  listVenues,
  saveScheduleVersion,
  upsertMatch,
  upsertOfficial,
  upsertPlayer,
  upsertTeam,
  upsertTournament,
  upsertVenue,
} from "./repo.ts";
import {
  RateLimiter,
  SECURITY_HEADERS,
  canAccessTeamData,
  decryptBackup,
  encryptBackup,
  generateSecureToken,
  hasPermission,
  hashSecret,
  sha256Hex,
  verifySecret,
} from "./security.ts";
import { applyScheduleToMatches, diffSchedules, solveSchedule, validateManualMove } from "./scheduler.ts";
import { buildShareLinks, buildUpiUri, generateExcelWorkbook, generateFixturesCsv, generateIcsFeed, generateSimplePdf } from "./exports.ts";
import { DEFAULT_AI_CONFIG, draftMatchSummary, parseUntrustedTeamSheet } from "./ai-adapter.ts";
import { seedDemoData } from "./seed.ts";
import type { Match, Player, Role, ScoringEvent, Team, Tournament } from "../shared/types.ts";

// Keep SSE subscribers per tournament for live spectator updates
const sseClients = new Map<string, Set<ServerResponse>>();
const rateLimiter = new RateLimiter(240, 60_000);
const aiConfig = { ...DEFAULT_AI_CONFIG };

function broadcastEvent(tournamentId: string, event: string, data: unknown): void {
  const clients = sseClients.get(tournamentId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function sendText(res: ServerResponse, status: number, contentType: string, body: string | Buffer, extraHeaders: Record<string, string> = {}): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": contentType,
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Request body too large.");
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? (JSON.parse(raw) as T) : ({} as T);
}

interface AuthContext {
  userId: string;
  role: Role;
  tournamentId?: string | null;
  teamId?: string | null;
  matchId?: string | null;
  deviceId?: string | null;
}

function parseSession(req: IncomingMessage): AuthContext | null {
  const db = getDb();
  const auth = req.headers.authorization;
  let token = "";
  if (auth?.startsWith("Bearer ")) {
    token = auth.slice(7).trim();
  } else if (req.headers.cookie) {
    const match = req.headers.cookie.match(/vilaiyattu_token=([^;]+)/);
    if (match) token = decodeURIComponent(match[1]);
  }
  if (!token) return null;
  const row = db
    .prepare("SELECT * FROM sessions WHERE token = ? AND revoked = 0 LIMIT 1")
    .get(sha256Hex(token)) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (Date.parse(String(row.expires_at)) < Date.now()) return null;
  return {
    userId: String(row.user_id),
    role: String(row.role) as Role,
    tournamentId: row.tournament_id ? String(row.tournament_id) : null,
    teamId: row.team_id ? String(row.team_id) : null,
    matchId: row.match_id ? String(row.match_id) : null,
    deviceId: row.device_id ? String(row.device_id) : null,
  };
}

function publicTournamentDTO(t: Tournament) {
  return {
    id: t.id,
    festivalId: t.festivalId,
    seasonId: t.seasonId,
    name: t.name,
    tamilName: t.tamilName,
    slug: t.slug,
    sport: t.sport,
    format: t.format,
    genderCategory: t.genderCategory,
    ageCategory: t.ageCategory,
    isMinorTournament: t.isMinorTournament,
    rules: t.rules,
    status: t.status,
    isLocked: t.isLocked,
    startDate: t.startDate,
    endDate: t.endDate,
    upiId: t.upiId,
    upiUri: t.upiId ? buildUpiUri(t.upiId, t.name, t.entryFeeAmount, `Entry fee - ${t.slug}`) : undefined,
    entryFeeAmount: t.entryFeeAmount,
    publicDisplayDefault: t.publicDisplayDefault,
    registrationOpen: t.registrationOpen,
    sponsors: t.sponsors ?? [],
    protestWindowMinutes: t.protestWindowMinutes,
  };
}

function publicTeamDTO(t: Team) {
  return {
    id: t.id,
    tournamentId: t.tournamentId,
    name: t.name,
    tamilName: t.tamilName,
    shortName: t.shortName,
    institution: t.institution,
    region: t.region,
    groupName: t.groupName,
    division: t.division,
    seed: t.seed,
    status: t.status,
  };
}

function listScoringEvents(matchId: string): ScoringEvent[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM scoring_events WHERE match_id = ? ORDER BY recorded_at ASC, device_id ASC, seq ASC")
    .all(matchId) as Record<string, unknown>[];
  return rows.map((r) => ({
    eventId: String(r.event_id),
    matchId: String(r.match_id),
    seq: Number(r.seq),
    deviceId: String(r.device_id),
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role) as Role,
    type: String(r.type),
    teamId: r.team_id ? String(r.team_id) : undefined,
    playerId: r.player_id ? String(r.player_id) : undefined,
    period: Number(r.period),
    clockSeconds: r.clock_seconds != null ? Number(r.clock_seconds) : undefined,
    value: r.value != null ? Number(r.value) : undefined,
    meta: r.meta_json ? JSON.parse(String(r.meta_json)) : undefined,
    recordedAt: String(r.recorded_at),
    receivedAt: String(r.received_at),
    undoneByEventId: r.undone_by_event_id ? String(r.undone_by_event_id) : undefined,
    isCorrection: Boolean(r.is_correction),
    correctionReason: r.correction_reason ? String(r.correction_reason) : undefined,
  }));
}

function insertScoringEvent(ev: ScoringEvent): void {
  const db = getDb();
  db.prepare(`
    INSERT OR IGNORE INTO scoring_events (
      event_id, match_id, seq, device_id, actor_id, actor_role, type, team_id, player_id,
      period, clock_seconds, value, meta_json, recorded_at, received_at, undone_by_event_id,
      is_correction, correction_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ev.eventId,
    ev.matchId,
    ev.seq,
    ev.deviceId,
    ev.actorId,
    ev.actorRole,
    ev.type,
    ev.teamId ?? null,
    ev.playerId ?? null,
    ev.period,
    ev.clockSeconds ?? null,
    ev.value ?? null,
    ev.meta ? JSON.stringify(ev.meta) : null,
    ev.recordedAt,
    ev.receivedAt ?? new Date().toISOString(),
    ev.undoneByEventId ?? null,
    ev.isCorrection ? 1 : 0,
    ev.correctionReason ?? null,
  );
}

export function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const db = getDb();
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const path = url.pathname;
  const method = req.method ?? "GET";
  const locale = (url.searchParams.get("lang") === "ta" ? "ta" : "en") as "en" | "ta";
  const clientIp = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "local");

  if (!rateLimiter.allow(clientIp)) {
    sendJson(res, 429, { error: "Rate limit exceeded. Please try again shortly." });
    return;
  }

  // Health & app metadata
  if (method === "GET" && path === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      app: APP_CONFIG.name,
      tamilName: APP_CONFIG.tamilName,
      version: APP_CONFIG.version,
      telemetry: false,
      ads: false,
      betting: false,
      aiEnabled: aiConfig.enabled,
    });
    return;
  }

  // SSE live updates
  const sseMatch = path.match(/^\/api\/events\/([^/]+)$/);
  if (method === "GET" && sseMatch) {
    const tId = sseMatch[1];
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      ...SECURITY_HEADERS,
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ tournamentId: tId })}\n\n`);
    if (!sseClients.has(tId)) sseClients.set(tId, new Set());
    sseClients.get(tId)!.add(res);
    req.on("close", () => {
      sseClients.get(tId)?.delete(res);
    });
    return;
  }

  // Starter rule templates
  if (method === "GET" && path === "/api/rule-templates") {
    sendJson(res, 200, { templates: Object.values(STARTER_RULE_TEMPLATES) });
    return;
  }

  // Public tournaments list
  if (method === "GET" && path === "/api/tournaments") {
    sendJson(res, 200, { tournaments: listTournaments(db).map(publicTournamentDTO) });
    return;
  }

  // Public full tournament snapshot (strictly strips private minor/player PII)
  const publicMatch = path.match(/^\/api\/public\/tournaments\/([^/]+)$/);
  if (method === "GET" && publicMatch) {
    const tournament = getTournamentBySlugOrId(db, publicMatch[1]);
    if (!tournament) {
      sendJson(res, 404, { error: "Tournament not found." });
      return;
    }
    const includeProvisional = url.searchParams.get("includeProvisional") === "true";
    const teams = listTeams(db, tournament.id).filter((t) => t.status === "approved");
    const teamsById = new Map(teams.map((t) => [t.id, t]));
    const players = listPlayers(db, tournament.id);
    const matches = listMatches(db, tournament.id);
    const venues = listVenues(db, tournament.id);
    const notices = db
      .prepare("SELECT id, title, tamil_title, body, tamil_body, severity, pinned, created_at FROM notices WHERE tournament_id = ? ORDER BY pinned DESC, created_at DESC")
      .all(tournament.id);
    const awards = db.prepare("SELECT * FROM awards WHERE tournament_id = ? ORDER BY issued_at DESC").all(tournament.id);
    const protests = db
      .prepare("SELECT id, match_id, summary, status, decision_notes, decided_at, created_at FROM protests WHERE tournament_id = ? AND published = 1 ORDER BY created_at DESC")
      .all(tournament.id);

    const groupNames = [...new Set(teams.map((t) => t.groupName).filter(Boolean))] as string[];
    const standings = computeStandings(teams, matches, tournament.rules, { includeProvisional });
    const groupStandings: Record<string, ReturnType<typeof computeStandings>> = {};
    for (const gn of groupNames) {
      groupStandings[gn] = computeStandings(teams, matches, tournament.rules, { includeProvisional, groupName: gn });
    }
    const allEvents = matches.flatMap((m) => listScoringEvents(m.id));
    const leaderboard = computePlayerLeaderboards(tournament, players, teamsById, allEvents, locale);
    const cleanSheets = computeCleanSheets(matches, teamsById);

    sendJson(res, 200, {
      tournament: publicTournamentDTO(tournament),
      teams: teams.map(publicTeamDTO),
      players: players.map((p) => toPublicPlayerDTO(p, tournament, locale)),
      matches,
      venues,
      standings,
      groupStandings,
      bestThird: groupNames.length >= 2 ? selectBestAcrossGroups(groupStandings, 2, 2) : [],
      notices,
      awards,
      publishedProtests: protests,
      leaderboard,
      cleanSheets,
    });
    return;
  }

  // Festivals overall championship
  if (method === "GET" && path === "/api/festivals") {
    const festivals = db.prepare("SELECT * FROM festivals ORDER BY start_date DESC").all() as Record<string, unknown>[];
    const enriched = festivals.map((f) => {
      const cfg = JSON.parse(String(f.points_config_json)) as { placementPoints?: number[]; weights?: Record<string, number> };
      const linked = listTournaments(db).filter((t) => t.festivalId === f.id);
      const sportStandings = linked.map((t) => ({
        sportName: t.name,
        weight: cfg.weights?.[t.sport] ?? 1,
        rows: computeStandings(listTeams(db, t.id), listMatches(db, t.id), t.rules),
      }));
      return {
        id: f.id,
        name: f.name,
        tamilName: f.tamil_name,
        slug: f.slug,
        startDate: f.start_date,
        endDate: f.end_date,
        tournaments: linked.map(publicTournamentDTO),
        championshipTable: computeFestivalChampionship(sportStandings, cfg.placementPoints ?? [10, 7, 5, 3]),
      };
    });
    sendJson(res, 200, { festivals: enriched });
    return;
  }

  // Exports: iCalendar (.ics)
  const icsMatch = path.match(/^\/api\/export\/([^/]+)\/calendar\.ics$/);
  if (method === "GET" && icsMatch) {
    const tournament = getTournamentBySlugOrId(db, icsMatch[1]);
    if (!tournament) {
      sendJson(res, 404, { error: "Tournament not found." });
      return;
    }
    const teamsById = new Map(listTeams(db, tournament.id).map((t) => [t.id, t]));
    const venuesById = new Map(listVenues(db, tournament.id).map((v) => [v.id, v]));
    const teamId = url.searchParams.get("teamId") ?? undefined;
    const venueId = url.searchParams.get("venueId") ?? undefined;
    const ics = generateIcsFeed(tournament, listMatches(db, tournament.id), teamsById, venuesById, {
      teamId,
      venueId,
      label: teamId ? teamsById.get(teamId)?.name : venueId ? venuesById.get(venueId)?.courtName : undefined,
    });
    sendText(res, 200, "text/calendar; charset=utf-8", ics, {
      "Content-Disposition": `attachment; filename="${tournament.slug}.ics"`,
    });
    return;
  }

  // Export CSV
  const csvMatch = path.match(/^\/api\/export\/([^/]+)\/fixtures\.csv$/);
  if (method === "GET" && csvMatch) {
    const tournament = getTournamentBySlugOrId(db, csvMatch[1]);
    if (!tournament) {
      sendJson(res, 404, { error: "Tournament not found." });
      return;
    }
    const csv = generateFixturesCsv(
      listMatches(db, tournament.id),
      new Map(listTeams(db, tournament.id).map((t) => [t.id, t])),
      new Map(listVenues(db, tournament.id).map((v) => [v.id, v])),
    );
    sendText(res, 200, "text/csv; charset=utf-8", csv, {
      "Content-Disposition": `attachment; filename="${tournament.slug}-fixtures.csv"`,
    });
    return;
  }

  // Export Excel (.xls SpreadsheetML)
  const xlsMatch = path.match(/^\/api\/export\/([^/]+)\/workbook\.xls$/);
  if (method === "GET" && xlsMatch) {
    const tournament = getTournamentBySlugOrId(db, xlsMatch[1]);
    if (!tournament) {
      sendJson(res, 404, { error: "Tournament not found." });
      return;
    }
    const teams = listTeams(db, tournament.id);
    const matches = listMatches(db, tournament.id);
    const xls = generateExcelWorkbook(
      tournament.name,
      matches,
      computeStandings(teams, matches, tournament.rules),
      new Map(teams.map((t) => [t.id, t])),
      new Map(listVenues(db, tournament.id).map((v) => [v.id, v])),
    );
    sendText(res, 200, "application/vnd.ms-excel; charset=utf-8", xls, {
      "Content-Disposition": `attachment; filename="${tournament.slug}.xls"`,
    });
    return;
  }

  // Export PDF match summary / fixture list
  const pdfMatch = path.match(/^\/api\/export\/([^/]+)\/fixtures\.pdf$/);
  if (method === "GET" && pdfMatch) {
    const tournament = getTournamentBySlugOrId(db, pdfMatch[1]);
    if (!tournament) {
      sendJson(res, 404, { error: "Tournament not found." });
      return;
    }
    const teamsById = new Map(listTeams(db, tournament.id).map((t) => [t.id, t]));
    const venuesById = new Map(listVenues(db, tournament.id).map((v) => [v.id, v]));
    const lines = listMatches(db, tournament.id).map((m) => {
      const h = m.homeTeamId ? (teamsById.get(m.homeTeamId)?.name ?? m.homeTeamId) : (m.homePlaceholder ?? "TBD");
      const a = m.awayTeamId ? (teamsById.get(m.awayTeamId)?.name ?? m.awayTeamId) : (m.awayPlaceholder ?? "TBD");
      const v = m.venueId ? (venuesById.get(m.venueId)?.courtName ?? m.venueId) : "TBD";
      const score = m.result ? `${m.result.homeScore}-${m.result.awayScore}` : m.status;
      return `#${m.matchNumber} ${m.scheduledDate ?? ""} ${m.scheduledStart ?? ""} | ${v} | ${h} vs ${a} | ${score}`;
    });
    const pdf = generateSimplePdf(`${APP_CONFIG.name}: ${tournament.name}`, lines);
    sendText(res, 200, "application/pdf", pdf, {
      "Content-Disposition": `attachment; filename="${tournament.slug}-fixtures.pdf"`,
    });
    return;
  }

  // Auth routes
  if (method === "POST" && path === "/api/auth/login") {
    void (async () => {
      try {
        const body = await readJsonBody<{ username: string; password: string; deviceId?: string }>(req);
        const user = db.prepare("SELECT * FROM users WHERE username = ? AND active = 1 LIMIT 1").get(body.username) as Record<string, unknown> | undefined;
        if (!user || !verifySecret(String(body.password ?? ""), String(user.password_hash), String(user.salt))) {
          sendJson(res, 401, { error: "Invalid username or password." });
          return;
        }
        const rawToken = generateSecureToken(32);
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        db.prepare(`
          INSERT INTO sessions (token, user_id, role, device_id, expires_at, revoked, created_at)
          VALUES (?, ?, ?, ?, ?, 0, ?)
        `).run(sha256Hex(rawToken), String(user.id), String(user.role), body.deviceId ?? null, expiresAt, new Date().toISOString());
        sendJson(
          res,
          200,
          {
            token: rawToken,
            expiresAt,
            user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
          },
          { "Set-Cookie": `vilaiyattu_token=${encodeURIComponent(rawToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400` },
        );
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  if (method === "POST" && path === "/api/auth/logout") {
    const auth = req.headers.authorization;
    const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (token) db.prepare("UPDATE sessions SET revoked = 1 WHERE token = ?").run(sha256Hex(token));
    sendJson(res, 200, { ok: true }, { "Set-Cookie": "vilaiyattu_token=; HttpOnly; Path=/; Max-Age=0" });
    return;
  }

  // Create tournament (organiser)
  if (method === "POST" && path === "/api/tournaments") {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "tournament:create")) {
        sendJson(res, 403, { error: "Organiser permission required." });
        return;
      }
      try {
        const body = await readJsonBody<Partial<Tournament>>(req);
        const sport = body.sport ?? "kabaddi";
        const rules = body.rules ?? cloneRuleTemplate(sport);
        const v = validateRuleSet(rules);
        if (!v.valid) {
          sendJson(res, 400, { error: "Invalid rule set.", details: v.errors });
          return;
        }
        const t: Tournament = {
          id: randomUUID(),
          festivalId: body.festivalId,
          seasonId: body.seasonId,
          name: String(body.name ?? "New Tournament").trim(),
          tamilName: body.tamilName,
          slug: String(body.slug ?? `${sport}-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
          sport,
          format: body.format ?? "single_round_robin",
          genderCategory: body.genderCategory ?? "open",
          ageCategory: body.ageCategory ?? "Open",
          ageReferenceDate: body.ageReferenceDate,
          minBirthYear: body.minBirthYear,
          maxBirthYear: body.maxBirthYear,
          isMinorTournament: Boolean(body.isMinorTournament),
          rules,
          status: "draft",
          isLocked: false,
          startDate: body.startDate ?? new Date().toISOString().slice(0, 10),
          endDate: body.endDate ?? new Date().toISOString().slice(0, 10),
          upiId: body.upiId,
          entryFeeAmount: body.entryFeeAmount,
          retentionDays: body.retentionDays ?? APP_CONFIG.defaultRetentionDays,
          protestWindowMinutes: body.protestWindowMinutes ?? 60,
          publicDisplayDefault: body.publicDisplayDefault ?? (body.isMinorTournament ? "first_initial" : "full_name"),
          registrationOpen: true,
          registrationToken: generateSecureToken(24),
          registrationExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          createdAt: new Date().toISOString(),
        };
        upsertTournament(db, t);
        appendAudit(db, {
          tournamentId: t.id,
          entityType: "tournament",
          entityId: t.id,
          action: "created",
          actorId: actor.userId,
          actorRole: actor.role,
          payload: { name: t.name, sport: t.sport, format: t.format },
        });
        sendJson(res, 201, { tournament: t });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // Rule override (recorded publicly with reason!)
  const ruleOverrideMatch = path.match(/^\/api\/tournaments\/([^/]+)\/rules\/override$/);
  if (method === "POST" && ruleOverrideMatch) {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "rules:edit")) {
        sendJson(res, 403, { error: "Organiser permission required." });
        return;
      }
      const tournament = getTournamentBySlugOrId(db, ruleOverrideMatch[1]);
      if (!tournament) {
        sendJson(res, 404, { error: "Tournament not found." });
        return;
      }
      if (tournament.isLocked) {
        sendJson(res, 423, { error: "Tournament is locked (read-only archive)." });
        return;
      }
      try {
        const body = await readJsonBody<{ field: string; newValue: unknown; reason: string; confirmTemplate?: boolean }>(req);
        let updatedRules = body.field
          ? applyRuleOverride(tournament.rules, body.field, body.newValue, body.reason, actor.userId)
          : { ...tournament.rules };
        if (body.confirmTemplate) updatedRules.confirmedByOrganiser = true;
        const val = validateRuleSet(updatedRules);
        if (!val.valid) {
          sendJson(res, 400, { error: "Rule validation failed.", details: val.errors });
          return;
        }
        tournament.rules = updatedRules;
        upsertTournament(db, tournament);
        appendAudit(db, {
          tournamentId: tournament.id,
          entityType: "rules",
          entityId: tournament.id,
          action: "rule_override",
          actorId: actor.userId,
          actorRole: actor.role,
          reason: body.reason,
          payload: { field: body.field, newValue: body.newValue },
        });
        broadcastEvent(tournament.id, "rules_updated", { overrides: updatedRules.overrides });
        sendJson(res, 200, { rules: updatedRules });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // Generate fixtures for tournament
  const genFixMatch = path.match(/^\/api\/tournaments\/([^/]+)\/generate-fixtures$/);
  if (method === "POST" && genFixMatch) {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "schedule:generate")) {
        sendJson(res, 403, { error: "Permission denied." });
        return;
      }
      const tournament = getTournamentBySlugOrId(db, genFixMatch[1]);
      if (!tournament) {
        sendJson(res, 404, { error: "Tournament not found." });
        return;
      }
      try {
        const body = await readJsonBody<{
          groupCount?: number;
          qualifiersPerGroup?: number;
          bestThirdCount?: number;
          thirdPlaceMatch?: boolean;
          mirrorSecondRound?: boolean;
          protectSameInstitution?: boolean;
        }>(req);
        const teams = listTeams(db, tournament.id).filter((t) => t.status === "approved");
        const generated = generateFixturesForFormat(tournament.id, tournament.format, teams, body);
        for (const t of generated.teams) upsertTeam(db, t);
        db.prepare("DELETE FROM matches WHERE tournament_id = ?").run(tournament.id);
        for (const m of generated.matches) upsertMatch(db, m);
        const breakStats = countHomeAwayBreaks(generated.matches);
        appendAudit(db, {
          tournamentId: tournament.id,
          entityType: "fixtures",
          entityId: tournament.id,
          action: "generated",
          actorId: actor.userId,
          actorRole: actor.role,
          payload: { format: tournament.format, matchCount: generated.matches.length, breakStats },
        });
        sendJson(res, 200, { matches: generated.matches, breakStats });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // OR-Tools CP-SAT schedule generation / rescheduling
  const scheduleMatch = path.match(/^\/api\/tournaments\/([^/]+)\/schedule$/);
  if (method === "POST" && scheduleMatch) {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "schedule:generate")) {
        sendJson(res, 403, { error: "Permission denied." });
        return;
      }
      const tournament = getTournamentBySlugOrId(db, scheduleMatch[1]);
      if (!tournament) {
        sendJson(res, 404, { error: "Tournament not found." });
        return;
      }
      try {
        const body = await readJsonBody<{
          matchDurationMinutes?: number;
          changeoverMinutes?: number;
          minRestMinutes?: number;
          maxMatchesPerDay?: number;
          eveningStart?: string;
          movePenalty?: number;
          assignOfficials?: boolean;
          rescheduleMode?: boolean;
          label?: string;
        }>(req);
        const matches = listMatches(db, tournament.id);
        const teams = listTeams(db, tournament.id);
        const venues = listVenues(db, tournament.id);
        const officials = listOfficials(db, tournament.id);
        const prevMap: Record<string, { venueId: string; date: string; start: string }> = {};
        if (body.rescheduleMode) {
          for (const m of matches) {
            if (m.venueId && m.scheduledDate && m.scheduledStart) {
              prevMap[m.id] = { venueId: m.venueId, date: m.scheduledDate, start: m.scheduledStart };
            }
          }
        }
        const result = await solveSchedule({
          matches,
          teams,
          venues,
          officials,
          previousAssignments: prevMap,
          matchDurationMinutes: body.matchDurationMinutes ?? tournament.rules.structure.periodDurationMinutes * tournament.rules.structure.periods + 10,
          changeoverMinutes: body.changeoverMinutes ?? 15,
          minRestMinutes: body.minRestMinutes ?? 60,
          maxMatchesPerDay: body.maxMatchesPerDay ?? 3,
          eveningStart: body.eveningStart ?? "17:00",
          movePenalty: body.movePenalty ?? 200,
          assignOfficials: body.assignOfficials ?? false,
        });
        if (result.feasible) {
          const updated = applyScheduleToMatches(matches, result.assignments);
          const diffs = diffSchedules(matches, updated);
          for (const m of updated) upsertMatch(db, m);
          const ver = saveScheduleVersion(db, tournament.id, body.label ?? (body.rescheduleMode ? "Rescheduled" : "OR-Tools Generated"), updated, result.fairness, actor.userId);
          appendAudit(db, {
            tournamentId: tournament.id,
            entityType: "schedule",
            entityId: tournament.id,
            action: body.rescheduleMode ? "rescheduled" : "scheduled",
            actorId: actor.userId,
            actorRole: actor.role,
            payload: { version: ver, movedCount: result.movedCount, solveTimeMs: result.solveTimeMs },
          });
          broadcastEvent(tournament.id, "schedule_updated", { version: ver, movedCount: result.movedCount });
          sendJson(res, 200, { ...result, version: ver, diff: diffs });
        } else {
          sendJson(res, 422, result);
        }
      } catch (e) {
        sendJson(res, 500, { error: (e as Error).message });
      }
    })();
    return;
  }

  // Public registration via unguessable expiring token
  const regMatch = path.match(/^\/api\/register\/([^/]+)$/);
  if (method === "POST" && regMatch) {
    void (async () => {
      const token = regMatch[1];
      const row = db
        .prepare("SELECT * FROM tournaments WHERE registration_token = ? LIMIT 1")
        .get(token) as Record<string, unknown> | undefined;
      if (!row) {
        sendJson(res, 404, { error: "Invalid registration link." });
        return;
      }
      const tournament = getTournamentBySlugOrId(db, String(row.id))!;
      if (!tournament.registrationOpen) {
        sendJson(res, 403, { error: "Registration is closed for this tournament." });
        return;
      }
      if (tournament.registrationExpiresAt && Date.parse(tournament.registrationExpiresAt) < Date.now()) {
        sendJson(res, 410, { error: "Registration link has expired." });
        return;
      }
      try {
        const body = await readJsonBody<{
          team: { name: string; tamilName?: string; shortName?: string; institution?: string; captainName?: string; contactPhone?: string; contactEmail?: string };
          players: { fullName: string; tamilName?: string; jerseyNumber: number; role?: string; dateOfBirth?: string; guardianName?: string; guardianConsentForName?: boolean; guardianConsentForPhoto?: boolean; publicDisplayMode?: Player["publicDisplayMode"] }[];
        }>(req);
        const now = new Date().toISOString();
        const teamId = randomUUID();
        const team: Team = {
          id: teamId,
          tournamentId: tournament.id,
          name: String(body.team?.name ?? "").trim(),
          tamilName: body.team?.tamilName,
          shortName: String(body.team?.shortName ?? body.team?.name?.slice(0, 4) ?? "TM").toUpperCase(),
          institution: body.team?.institution,
          captainName: body.team?.captainName,
          contactPhone: body.team?.contactPhone,
          contactEmail: body.team?.contactEmail,
          status: "pending",
          feeStatus: "unpaid",
          feeAmount: tournament.entryFeeAmount,
          createdAt: now,
        };
        const refDate = tournament.ageReferenceDate ?? tournament.startDate;
        const players: Player[] = (body.players ?? []).map((p, idx) => {
          const minor = p.dateOfBirth ? isMinorOnDate(p.dateOfBirth, refDate) : tournament.isMinorTournament;
          return {
            id: randomUUID(),
            teamId,
            tournamentId: tournament.id,
            fullName: String(p.fullName ?? "").trim(),
            tamilName: p.tamilName,
            jerseyNumber: Number(p.jerseyNumber ?? idx + 1),
            role: String(p.role ?? "player"),
            dateOfBirth: p.dateOfBirth,
            isMinor: minor,
            guardianName: p.guardianName,
            guardianConsentForName: Boolean(p.guardianConsentForName),
            guardianConsentForPhoto: Boolean(p.guardianConsentForPhoto),
            guardianConsentAt: p.guardianConsentForName || p.guardianConsentForPhoto ? now : undefined,
            publicDisplayMode: p.publicDisplayMode ?? tournament.publicDisplayDefault,
            studentIdStatus: "pending",
            institution: body.team?.institution,
            suspendedMatchesRemaining: 0,
            anonymized: false,
            createdAt: now,
          };
        });
        const eligibility = checkTeamEligibility(tournament, team, players, listPlayers(db, tournament.id));
        upsertTeam(db, team);
        for (const p of players) upsertPlayer(db, p);
        appendAudit(db, {
          tournamentId: tournament.id,
          entityType: "team",
          entityId: teamId,
          action: "public_registration_submitted",
          actorId: "public-form",
          actorRole: "team_manager",
          payload: { teamName: team.name, playerCount: players.length, eligible: eligibility.eligible },
        });
        sendJson(res, 201, { team: publicTeamDTO(team), eligibility });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // Offline-safe scoring event sync merge
  const syncMatch = path.match(/^\/api\/matches\/([^/]+)\/sync$/);
  if (method === "POST" && syncMatch) {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "match:score")) {
        sendJson(res, 403, { error: "Scorer permission required." });
        return;
      }
      const match = getMatch(db, syncMatch[1]);
      if (!match) {
        sendJson(res, 404, { error: "Match not found." });
        return;
      }
      const tournament = getTournamentBySlugOrId(db, match.tournamentId)!;
      if (tournament.isLocked) {
        sendJson(res, 423, { error: "Tournament is locked." });
        return;
      }
      try {
        const body = await readJsonBody<{ events: ScoringEvent[]; reason?: string }>(req);
        if (match.status === "confirmed" && !String(body.reason ?? "").trim()) {
          sendJson(res, 400, { error: "Editing a confirmed match requires a reason." });
          return;
        }
        const existing = listScoringEvents(match.id);
        const incoming = (body.events ?? []).map((e) => ({
          ...e,
          matchId: match.id,
          actorId: actor.userId,
          actorRole: actor.role,
          isCorrection: match.status === "confirmed" || e.isCorrection,
          correctionReason: body.reason ?? e.correctionReason,
        }));
        const mergeRes = mergeEventLogs(existing, incoming);
        for (const ev of mergeRes.merged) insertScoringEvent(ev);

        const derived = reduceScoringEvents(
          mergeRes.merged,
          tournament.rules,
          match.homeTeamId ?? "home",
          match.awayTeamId ?? "away",
        );
        const summary = derivedStateToResultSummary(derived, match.homeTeamId ?? "home", match.awayTeamId ?? "away", tournament.rules);
        match.result = summary;
        if (match.status === "scheduled" && mergeRes.merged.length > 0) match.status = "in_progress";
        if (match.status === "confirmed" && mergeRes.insertedCount > 0) match.status = "corrected";
        match.revision += 1;
        upsertMatch(db, match);

        const postConfirmEditCount = mergeRes.merged.filter((e) => e.isCorrection).length;
        const flags = detectMatchAnomalies({
          match,
          result: summary,
          rules: tournament.rules,
          events: mergeRes.merged,
          assignedScorerIds: [],
          postConfirmEditCount,
          actorId: actor.userId,
          actorRole: actor.role,
        });
        for (const fl of flags) {
          db.prepare(`
            INSERT INTO anomaly_flags (id, match_id, tournament_id, type, severity, summary, evidence_json, human_review_status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)
          `).run(fl.id, fl.matchId, fl.tournamentId, fl.type, fl.severity, fl.summary, JSON.stringify(fl.evidence), fl.createdAt);
        }

        appendAudit(db, {
          tournamentId: tournament.id,
          entityType: "match",
          entityId: match.id,
          action: match.status === "corrected" ? "score_corrected_post_confirm" : "score_synced",
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: incoming[0]?.deviceId,
          reason: body.reason,
          payload: { inserted: mergeRes.insertedCount, duplicates: mergeRes.duplicateCount, score: `${summary.homeScore}-${summary.awayScore}` },
        });
        broadcastEvent(tournament.id, "match_updated", { matchId: match.id, result: summary, status: match.status });
        sendJson(res, 200, {
          match,
          insertedCount: mergeRes.insertedCount,
          duplicateCount: mergeRes.duplicateCount,
          conflicts: mergeRes.conflicts,
          derived,
          anomalyFlags: flags,
        });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // Match quick result / status / confirmation workflow
  const matchRes = path.match(/^\/api\/matches\/([^/]+)\/result$/);
  if (method === "POST" && matchRes) {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "match:score")) {
        sendJson(res, 403, { error: "Permission denied." });
        return;
      }
      const match = getMatch(db, matchRes[1]);
      if (!match) {
        sendJson(res, 404, { error: "Match not found." });
        return;
      }
      const tournament = getTournamentBySlugOrId(db, match.tournamentId)!;
      if (tournament.isLocked) {
        sendJson(res, 423, { error: "Tournament is locked." });
        return;
      }
      try {
        const body = await readJsonBody<{
          status?: Match["status"];
          homeScore?: number;
          awayScore?: number;
          sets?: { home: number; away: number }[];
          reason?: string;
          deviceId?: string;
          confirmAs?: "scorer" | "homeCaptain" | "awayCaptain" | "organiser";
        }>(req);

        if (match.status === "confirmed" && (body.homeScore !== undefined || body.awayScore !== undefined) && !String(body.reason ?? "").trim()) {
          sendJson(res, 400, { error: "Reason is required when editing a confirmed result." });
          return;
        }
        const nextStatus = body.status ?? match.status;
        if (!canTransitionMatchStatus(match.status, nextStatus)) {
          sendJson(res, 400, { error: `Invalid status transition from ${match.status} to ${nextStatus}.` });
          return;
        }
        if (body.homeScore !== undefined && body.awayScore !== undefined) {
          const hs = Number(body.homeScore);
          const as = Number(body.awayScore);
          match.result = {
            ...match.result,
            homeScore: hs,
            awayScore: as,
            sets: body.sets ?? match.result?.sets,
            winnerId: hs > as ? match.homeTeamId : as > hs ? match.awayTeamId : null,
            note: body.reason ?? match.result?.note,
          };
        }
        if (body.confirmAs) {
          match.confirmations = match.confirmations ?? {};
          const now = new Date().toISOString();
          if (body.confirmAs === "scorer") match.confirmations.scorer = { by: actor.userId, at: now, deviceId: body.deviceId };
          if (body.confirmAs === "homeCaptain") match.confirmations.homeCaptain = { by: actor.userId, at: now, method: "in_person" };
          if (body.confirmAs === "awayCaptain") match.confirmations.awayCaptain = { by: actor.userId, at: now, method: "in_person" };
          if (body.confirmAs === "organiser" && hasPermission(actor.role, "match:confirm_organiser")) {
            match.confirmations.organiser = { by: actor.userId, at: now };
          }
          if (isConfirmationComplete(match, tournament.rules).complete) {
            match.status = "confirmed";
          } else {
            match.status = nextStatus;
          }
        } else {
          match.status = nextStatus;
        }
        match.revision += 1;
        if (["confirmed", "corrected", "walkover", "forfeit"].includes(match.status)) {
          match.completedAt = new Date().toISOString();
        }
        upsertMatch(db, match);

        // Advance knockout bracket automatically when confirmed/corrected
        if (["confirmed", "corrected", "walkover", "forfeit"].includes(match.status) && (match.nextMatchId || match.loserNextMatchId)) {
          const allMatches = listMatches(db, tournament.id);
          const advanced = advanceBracket(allMatches, match);
          for (const am of advanced) {
            if (am.id === match.nextMatchId || am.id === match.loserNextMatchId) upsertMatch(db, am);
          }
        }

        appendAudit(db, {
          tournamentId: tournament.id,
          entityType: "match",
          entityId: match.id,
          action: "result_updated",
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: body.deviceId,
          reason: body.reason,
          payload: { status: match.status, result: match.result, confirmations: match.confirmations },
        });
        broadcastEvent(tournament.id, "match_updated", { matchId: match.id, status: match.status, result: match.result });
        sendJson(res, 200, { match });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // Audit log view & cryptographic chain verification
  const auditMatch = path.match(/^\/api\/audit\/([^/]+)(\/verify)?$/);
  if (method === "GET" && auditMatch) {
    const actor = parseSession(req);
    if (!actor || !hasPermission(actor.role, "audit:view")) {
      sendJson(res, 403, { error: "Organiser permission required." });
      return;
    }
    const entries = listAuditEntries(db, auditMatch[1]);
    if (auditMatch[2]) {
      sendJson(res, 200, verifyAuditChain(entries));
    } else {
      sendJson(res, 200, { entries, verification: verifyAuditChain(entries) });
    }
    return;
  }

  // Encrypted backup export
  if (method === "POST" && path === "/api/backups/export") {
    void (async () => {
      const actor = parseSession(req);
      if (!actor || !hasPermission(actor.role, "backup:export")) {
        sendJson(res, 403, { error: "Permission denied." });
        return;
      }
      try {
        const body = await readJsonBody<{ passphrase: string }>(req);
        const snapshot = {
          exportedAt: new Date().toISOString(),
          tournaments: listTournaments(db),
          venues: listVenues(db),
          officials: listOfficials(db),
          auditCount: listAuditEntries(db).length,
        };
        const envelope = encryptBackup(JSON.stringify(snapshot), String(body.passphrase ?? ""));
        sendJson(res, 200, { backup: envelope });
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
      }
    })();
    return;
  }

  // DPDP Retention anonymization job (organiser triggered)
  const retainMatch = path.match(/^\/api\/tournaments\/([^/]+)\/anonymize-expired$/);
  if (method === "POST" && retainMatch) {
    const actor = parseSession(req);
    if (!actor || !hasPermission(actor.role, "privacy:delete")) {
      sendJson(res, 403, { error: "Organiser permission required." });
      return;
    }
    const tournament = getTournamentBySlugOrId(db, retainMatch[1]);
    if (!tournament) {
      sendJson(res, 404, { error: "Tournament not found." });
      return;
    }
    const expired = isPastRetention(tournament.endDate, tournament.retentionDays);
    if (!expired) {
      sendJson(res, 200, { anonymizedCount: 0, message: "Tournament is still within its retention period." });
      return;
    }
    const players = listPlayers(db, tournament.id);
    let count = 0;
    for (const p of players) {
      if (!p.anonymized) {
        upsertPlayer(db, anonymizePlayerRecord(p));
        count++;
      }
    }
    appendAudit(db, {
      tournamentId: tournament.id,
      entityType: "privacy",
      entityId: tournament.id,
      action: "retention_anonymization_run",
      actorId: actor.userId,
      actorRole: actor.role,
      payload: { anonymizedCount: count },
    });
    sendJson(res, 200, { anonymizedCount: count });
    return;
  }

  // Click-to-chat share link generator
  if (method === "POST" && path === "/api/share-links") {
    void (async () => {
      const body = await readJsonBody<{ message: string; phone?: string; email?: string }>(req);
      sendJson(res, 200, buildShareLinks(String(body.message ?? ""), body.phone, body.email));
    })();
    return;
  }

  // Optional AI factual summary draft (OFF by default; local factual template)
  const aiSumMatch = path.match(/^\/api\/ai\/match-summary\/([^/]+)$/);
  if (method === "GET" && aiSumMatch) {
    const match = getMatch(db, aiSumMatch[1]);
    if (!match) {
      sendJson(res, 404, { error: "Match not found." });
      return;
    }
    const tournament = getTournamentBySlugOrId(db, match.tournamentId)!;
    const teamsById = new Map(listTeams(db, tournament.id).map((t) => [t.id, t]));
    const h = (match.homeTeamId && teamsById.get(match.homeTeamId)) || { name: match.homePlaceholder ?? "TBD" };
    const a = (match.awayTeamId && teamsById.get(match.awayTeamId)) || { name: match.awayPlaceholder ?? "TBD" };
    sendJson(res, 200, draftMatchSummary(match, h, a, tournament.isMinorTournament));
    return;
  }

  if (method === "POST" && path === "/api/ai/parse-sheet") {
    void (async () => {
      const body = await readJsonBody<{ text: string }>(req);
      sendJson(res, 200, parseUntrustedTeamSheet(String(body.text ?? "")));
    })();
    return;
  }

  // Minimal placeholder homepage until visual UI screens are added
  if (method === "GET" && path === "/") {
    const list = listTournaments(db).map(publicTournamentDTO);
    sendText(
      res,
      200,
      "text/html; charset=utf-8",
      `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${APP_CONFIG.name} (${APP_CONFIG.tamilName})</title></head><body><h1>${APP_CONFIG.name} — ${APP_CONFIG.tamilName}</h1><p>API running. No ads, no betting, no telemetry.</p><ul>${list.map((t) => `<li><a href="/api/public/tournaments/${t.slug}">${t.name}</a> (${t.tamilName ?? t.sport})</li>`).join("")}</ul></body></html>`,
    );
    return;
  }

  sendJson(res, 404, { error: "Not found", path });
}

export function startServer(port = APP_CONFIG.defaultPort) {
  const db = getDb();
  seedDemoData(db, false);
  const server = createServer(handleRequest);
  server.listen(port, () => {
    console.log(`${APP_CONFIG.name} (${APP_CONFIG.tamilName}) running on http://localhost:${port}`);
  });
  return server;
}

if (import.meta.url === `file:///${process.argv[1].replaceAll("\\", "/")}`) {
  startServer();
}
