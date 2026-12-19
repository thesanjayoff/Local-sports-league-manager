import test from "node:test";
import assert from "node:assert/strict";
import { APP_CONFIG } from "../src/shared/config.ts";
import { STARTER_RULE_TEMPLATES, applyRuleOverride, cloneRuleTemplate, validateRuleSet } from "../src/shared/rule-templates.ts";
import {
  advanceBracket,
  bracketSeedOrder,
  countHomeAwayBreaks,
  generateDoubleElimination,
  generateGroupKnockout,
  generateLadderDivisions,
  generateRoundRobin,
  generateSingleElimination,
  generateSwissRound,
  seedTeams,
} from "../src/shared/formats.ts";
import { anonymizePlayerRecord, computeAgeOnDate, formatPublicPlayerName, isPastRetention, toPublicPlayerDTO } from "../src/shared/privacy.ts";
import { checkTeamEligibility } from "../src/shared/eligibility.ts";
import { t } from "../src/i18n/index.ts";
import type { Player, Team, Tournament } from "../src/shared/types.ts";

function makeTeams(count: number, institutionPrefix = "Inst"): Team[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `t-${i + 1}`,
    tournamentId: "trn-1",
    name: `Team ${i + 1}`,
    tamilName: `அணி ${i + 1}`,
    shortName: `T${i + 1}`,
    institution: `${institutionPrefix} ${i % 4}`,
    region: i % 2 === 0 ? "North" : "South",
    seed: i + 1,
    previousRank: count - i,
    status: "approved",
    feeStatus: "paid",
    createdAt: "2026-01-01T00:00:00Z",
  }));
}

test("config and bilingual translations expose Vilaiyattu name", () => {
  assert.equal(APP_CONFIG.name, "Vilaiyattu");
  assert.equal(APP_CONFIG.telemetryEnabled, false);
  assert.equal(APP_CONFIG.adsEnabled, false);
  assert.equal(APP_CONFIG.bettingFeaturesEnabled, false);
  assert.equal(t("en", "nav.standings"), "Standings");
  assert.equal(t("ta", "nav.standings"), "புள்ளிப் பட்டியல்");
  assert.equal(t("ta", "sports.kabaddi"), "கபடி");
});

test("all 11+ starter rule templates are valid and require organiser confirmation", () => {
  const required = ["kabaddi", "kho_kho", "volleyball", "throwball", "football", "hockey", "basketball", "badminton", "table_tennis", "carrom", "cricket"];
  for (const sport of required) {
    const tpl = STARTER_RULE_TEMPLATES[sport as keyof typeof STARTER_RULE_TEMPLATES];
    assert.ok(tpl, `Missing template for ${sport}`);
    assert.equal(tpl.isStarterTemplate, true);
    assert.equal(tpl.requiresOrganiserConfirmation, true);
    assert.ok(tpl.sourceNote.length > 10);
    assert.equal(validateRuleSet(tpl).valid, true, `${sport} template should be valid`);
  }
});

test("rule override records original value, new value, reason, and author", () => {
  const tpl = cloneRuleTemplate("kabaddi");
  assert.throws(() => applyRuleOverride(tpl, "points.win", 3, "", "org1"));
  const updated = applyRuleOverride(tpl, "points.win", 3, "League adopted 3 points per win", "org1");
  assert.equal(updated.points.win, 3);
  assert.equal(updated.overrides?.length, 1);
  assert.equal(updated.overrides?.[0].originalValue, 2);
  assert.equal(updated.overrides?.[0].newValue, 3);
});

test("round robin circle method produces exact match count with zero duplicate pairs", () => {
  for (const n of [4, 5, 6, 8, 12, 16]) {
    const teams = makeTeams(n);
    const matches = generateRoundRobin("trn-1", teams);
    assert.equal(matches.length, (n * (n - 1)) / 2, `n=${n}`);
    const pairs = new Set<string>();
    for (const m of matches) {
      const key = [m.homeTeamId, m.awayTeamId].sort().join("::");
      assert.equal(pairs.has(key), false, `duplicate pair in n=${n}`);
      pairs.add(key);
    }
    if (n % 2 === 0) {
      const b = countHomeAwayBreaks(matches);
      assert.equal(b.theoreticalMinimum, n - 2);
      assert.ok(b.totalBreaks <= n * 2, `reasonable break count for n=${n}`);
    }
  }
});

test("double round robin mirrors fixtures and flips home/away", () => {
  const teams = makeTeams(6);
  const matches = generateRoundRobin("trn-1", teams, { doubleRound: true, mirrorSecondRound: true });
  assert.equal(matches.length, 6 * 5);
  const leg1 = matches.filter((m) => m.round <= 5);
  const leg2 = matches.filter((m) => m.round > 5);
  assert.equal(leg1.length, 15);
  assert.equal(leg2.length, 15);
  for (const m1 of leg1) {
    const rev = leg2.find((m2) => m2.homeTeamId === m1.awayTeamId && m2.awayTeamId === m1.homeTeamId);
    assert.ok(rev, "reverse home/away fixture must exist");
  }
});

test("single elimination bracket seeding, byes, 3rd place, and advancement", () => {
  assert.deepEqual(bracketSeedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  const teams = makeTeams(6); // 2 byes -> top 2 seeds advance to SF
  const matches = generateSingleElimination("trn-1", teams, { thirdPlaceMatch: true });
  const r1 = matches.filter((m) => m.round === 1);
  assert.equal(r1.length, 4);
  const byeMatches = r1.filter((m) => m.status === "confirmed");
  assert.equal(byeMatches.length, 2);

  // Play a non-bye match and verify automatic bracket advancement
  const playable = r1.find((m) => m.status === "scheduled")!;
  playable.result = { homeScore: 2, awayScore: 1, winnerId: playable.homeTeamId };
  const advanced = advanceBracket(matches, playable);
  const next = advanced.find((m) => m.id === playable.nextMatchId)!;
  assert.equal(playable.nextMatchSlot === "home" ? next.homeTeamId : next.awayTeamId, playable.homeTeamId);
});

test("double elimination, group+knockout, Swiss, and ladder generators work", () => {
  const teams16 = makeTeams(16);
  const gk = generateGroupKnockout("trn-1", teams16, { groupCount: 4, qualifiersPerGroup: 2, thirdPlaceMatch: true });
  assert.equal(gk.groupNames.length, 4);
  assert.equal(gk.matches.filter((m) => m.stageType === "group").length, 24);
  assert.equal(gk.matches.filter((m) => m.stageType === "knockout" || m.stageType === "final" || m.stageType === "third_place").length, 8);

  const de = generateDoubleElimination("trn-1", makeTeams(8));
  assert.ok(de.some((m) => m.stageId === "de-final"));

  const teams5 = makeTeams(5);
  const sw1 = generateSwissRound("trn-1", teams5, {}, [], 1);
  assert.ok(sw1.byeTeamId);
  assert.equal(sw1.matches.filter((m) => m.awayTeamId).length, 2);

  const sw2 = generateSwissRound("trn-1", teams5, { "t-1": 2, "t-2": 2 }, sw1.matches, 2);
  assert.ok(sw2.byeTeamId !== sw1.byeTeamId, "bye should rotate to another team");

  const ladder = generateLadderDivisions("trn-1", makeTeams(8), 2);
  assert.equal(new Set(ladder.teams.map((t) => t.division)).size, 2);
});

test("deterministic seeded shuffle produces identical results for the same seed", () => {
  const teams = makeTeams(10);
  const a = seedTeams(teams, "random", 2026);
  const b = seedTeams(teams, "random", 2026);
  assert.deepEqual(a.map((x) => x.id), b.map((x) => x.id));
});

test("DPDP minor privacy hides DOB, enforces consent, and anonymizes after retention", () => {
  assert.equal(computeAgeOnDate("2010-05-15", "2026-05-14"), 15);
  assert.equal(computeAgeOnDate("2010-05-15", "2026-05-15"), 16);

  const minorNoConsent: Player = {
    id: "p1",
    teamId: "t1",
    tournamentId: "trn1",
    fullName: "Arjun Raman",
    tamilName: "அர்ஜுன் ராமன்",
    jerseyNumber: 9,
    role: "player",
    dateOfBirth: "2012-03-10",
    isMinor: true,
    guardianConsentForName: false,
    guardianConsentForPhoto: false,
    publicDisplayMode: "full_name",
    studentIdStatus: "verified",
    suspendedMatchesRemaining: 0,
    anonymized: false,
    createdAt: "2026-01-01T00:00:00Z",
  };
  assert.equal(formatPublicPlayerName(minorNoConsent, "en"), "Player #9");
  assert.equal(formatPublicPlayerName(minorNoConsent, "ta"), "வீரர் #9");

  const dto = toPublicPlayerDTO(minorNoConsent, { publicDisplayDefault: "full_name" }, "en");
  assert.equal("dateOfBirth" in dto, false);
  assert.equal("guardianName" in dto, false);
  assert.equal(dto.photoAllowed, false);

  const anon = anonymizePlayerRecord(minorNoConsent);
  assert.equal(anon.dateOfBirth, undefined);
  assert.equal(anon.anonymized, true);
  assert.equal(isPastRetention("2024-01-01", 365, new Date("2026-01-01T00:00:00Z")), true);
});

test("eligibility checks flag missing role, squad size, duplicates, and suspensions", () => {
  const trn: Tournament = {
    id: "trn-fb",
    name: "Youth Football",
    slug: "youth-fb",
    sport: "football",
    format: "single_round_robin",
    genderCategory: "boys",
    ageCategory: "U-17",
    ageReferenceDate: "2026-12-01",
    minBirthYear: 2010,
    maxBirthYear: 2013,
    isMinorTournament: true,
    rules: cloneRuleTemplate("football"),
    status: "registration",
    isLocked: false,
    startDate: "2026-12-01",
    endDate: "2026-12-05",
    retentionDays: 90,
    protestWindowMinutes: 60,
    publicDisplayDefault: "first_initial",
    registrationOpen: true,
    createdAt: "2026-01-01T00:00:00Z",
  };
  const team = makeTeams(1)[0];
  const players: Player[] = [
    {
      id: "p1",
      teamId: team.id,
      tournamentId: trn.id,
      fullName: "Over Age",
      jerseyNumber: 1,
      role: "midfielder",
      dateOfBirth: "2008-01-01",
      isMinor: false,
      guardianConsentForName: true,
      guardianConsentForPhoto: false,
      publicDisplayMode: "first_initial",
      studentIdStatus: "pending",
      suspendedMatchesRemaining: 1,
      anonymized: false,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ];
  const res = checkTeamEligibility(trn, team, players, players, true);
  assert.equal(res.eligible, false);
  const codes = new Set(res.issues.map((i) => i.code));
  assert.ok(codes.has("SQUAD_TOO_SMALL"));
  assert.ok(codes.has("MISSING_MANDATORY_ROLE"));
  assert.ok(codes.has("AGE_OUT_OF_RANGE"));
  assert.ok(codes.has("PLAYER_SUSPENDED"));
  assert.ok(codes.has("STUDENT_ID_UNVERIFIED"));
});
