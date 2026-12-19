import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "vilaiyattu-api-"));
process.env.DB_PATH = join(tempDir, "test.db");

const { startServer } = await import("../src/server/index.ts");
const { closeDb } = await import("../src/server/db.ts");

test("API end-to-end: demo seed, minor privacy stripping, exports, auth, and audit chain", async () => {
  const server = startServer(0);
  await new Promise<void>((r) => server.once("listening", () => r()));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 3000}`;

  try {
    // Health
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.app, "Vilaiyattu");
    assert.equal(health.telemetry, false);
    assert.equal(health.betting, false);

    // Public junior tournament strictly hides DOB and unconsented minor names
    const jr = await fetch(`${baseUrl}/api/public/tournaments/junior-u17-badminton-2026`).then((r) => r.json());
    assert.equal(jr.tournament.isMinorTournament, true);
    assert.ok(jr.players.length === 2);
    for (const p of jr.players) {
      assert.equal("dateOfBirth" in p, false);
      assert.equal("guardianName" in p, false);
    }
    const noConsentPlayer = jr.players.find((p: { jerseyNumber: number }) => p.jerseyNumber === 12);
    assert.equal(noConsentPlayer.displayName, "Player #12");

    // Kabaddi public page includes rule override transparency
    const kab = await fetch(`${baseUrl}/api/public/tournaments/inter-college-kabaddi-2026`).then((r) => r.json());
    assert.ok(kab.tournament.rules.overrides.length >= 1);
    assert.ok(kab.standings.length === 16);

    // Exports: iCalendar, CSV, Excel, PDF
    const ics = await fetch(`${baseUrl}/api/export/inter-college-kabaddi-2026/calendar.ics`).then((r) => r.text());
    assert.ok(ics.startsWith("BEGIN:VCALENDAR"));
    const pdfRes = await fetch(`${baseUrl}/api/export/inter-college-kabaddi-2026/fixtures.pdf`);
    assert.equal(pdfRes.headers.get("content-type"), "application/pdf");

    // Private audit endpoint rejects unauthenticated
    const unauth = await fetch(`${baseUrl}/api/audit/trn-kabaddi-2026`);
    assert.equal(unauth.status, 403);

    // Organiser login & audit verification
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "organiser", password: process.env.DEMO_ORGANISER_PASS ?? "vilaiyattu-demo-2026" }),
    }).then((r) => r.json());
    assert.ok(login.token);

    const audit = await fetch(`${baseUrl}/api/audit/trn-kabaddi-2026/verify`, {
      headers: { Authorization: `Bearer ${login.token}` },
    }).then((r) => r.json());
    assert.equal(audit.valid, true);

    // Multi-sport festival table
    const fest = await fetch(`${baseUrl}/api/festivals`).then((r) => r.json());
    assert.ok(fest.festivals.length >= 1);
    assert.ok(fest.festivals[0].championshipTable.length > 0);
  } finally {
    server.close();
    closeDb();
    rmSync(tempDir, { recursive: true, force: true });
  }
});
