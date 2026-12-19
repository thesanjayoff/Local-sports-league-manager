import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { applyRuleOverride, cloneRuleTemplate } from "../shared/rule-templates.ts";
import { generateGroupKnockout, generateRoundRobin, generateSingleElimination } from "../shared/formats.ts";
import { appendAudit } from "./db.ts";
import { generateSecureToken, hashSecret } from "./security.ts";
import {
  upsertMatch,
  upsertOfficial,
  upsertPlayer,
  upsertTeam,
  upsertTournament,
  upsertVenue,
  saveScheduleVersion,
} from "./repo.ts";
import type { Player, Team, Tournament } from "../shared/types.ts";

/**
 * Seeds realistic fictional demo data in Tamil and English so Vilaiyattu
 * works immediately on first run with zero real personal data.
 */
export function seedDemoData(db: DatabaseSync, force = false): { seeded: boolean; counts: Record<string, number> } {
  const existing = db.prepare("SELECT COUNT(*) AS c FROM tournaments").get() as { c: number };
  if (existing.c > 0 && !force) {
    return { seeded: false, counts: {} };
  }

  const now = new Date().toISOString();

  // Demo users (organiser + scorer + team manager)
  const demoUsers = [
    { id: "usr-organiser", username: "organiser", name: "Aravind Kumar (Organiser)", role: "organiser", pass: process.env.DEMO_ORGANISER_PASS ?? "vilaiyattu-demo-2026" },
    { id: "usr-scorer", username: "scorer1", name: "Priya Natarajan (Scorer)", role: "scorer", pass: process.env.DEMO_SCORER_PASS ?? "scorer-demo-2026" },
    { id: "usr-manager", username: "captain1", name: "Karthik Raja (Team Manager)", role: "team_manager", pass: process.env.DEMO_MANAGER_PASS ?? "manager-demo-2026" },
  ];
  for (const u of demoUsers) {
    const { hash, salt } = hashSecret(u.pass);
    db.prepare(`
      INSERT OR IGNORE INTO users (id, username, display_name, email, role, password_hash, salt, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(u.id, u.username, u.name, null, u.role, hash, salt, now);
  }

  // Festival wrapper (Multi-sport general championship)
  const festivalId = "fest-pongal-2026";
  db.prepare(`
    INSERT OR REPLACE INTO festivals (id, name, tamil_name, slug, start_date, end_date, points_config_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    festivalId,
    "Kaveri Inter-College Sports Festival 2026",
    "காவிரி கல்லூரிகளுக்கு இடையேயான விளையாட்டு விழா 2026",
    "kaveri-sports-fest-2026",
    "2026-12-20",
    "2026-12-23",
    JSON.stringify({ placementPoints: [10, 7, 5, 3], weights: { kabaddi: 1.5, football: 1.5, volleyball: 1 } }),
    now,
  );

  // Season record
  const seasonId = "season-madurai-2026";
  db.prepare(`
    INSERT OR REPLACE INTO seasons (id, league_slug, name, tamil_name, year, status, promotion_count, relegation_count, archived_at, created_at)
    VALUES (?, ?, ?, ?, ?, 'active', 2, 2, NULL, ?)
  `).run(seasonId, "madurai-football-league", "Madurai Local Football League 2026", "மதுரை உள்ளூர் கால்பந்து லீக் 2026", 2026, now);

  // Shared Venues
  const venues = [
    {
      id: "ven-mat-1",
      name: "Anna Stadium Indoor Complex",
      tamilName: "அண்ணா விளையாட்டரங்கம் உள்அரங்கம்",
      courtName: "Kabaddi Mat A",
      hasLights: true,
      hasSeating: true,
      hasFirstAid: true,
      address: "Race Course Road, Madurai",
      availability: [
        { date: "2026-12-20", start: "08:00", end: "20:00" },
        { date: "2026-12-21", start: "08:00", end: "20:00" },
        { date: "2026-12-22", start: "08:00", end: "20:00" },
      ],
    },
    {
      id: "ven-mat-2",
      name: "Anna Stadium Indoor Complex",
      tamilName: "அண்ணா விளையாட்டரங்கம் உள்அரங்கம்",
      courtName: "Kabaddi Mat B",
      hasLights: true,
      hasSeating: true,
      hasFirstAid: true,
      address: "Race Course Road, Madurai",
      availability: [
        { date: "2026-12-20", start: "08:00", end: "20:00" },
        { date: "2026-12-21", start: "08:00", end: "20:00" },
      ],
    },
    {
      id: "ven-ground-1",
      name: "Thamarai Football Ground",
      tamilName: "தாமரை கால்பந்து மைதானம்",
      courtName: "Main Turf Pitch",
      hasLights: true,
      hasSeating: true,
      hasFirstAid: true,
      address: "KK Nagar, Madurai",
      availability: [
        { date: "2026-12-20", start: "07:00", end: "21:00" },
        { date: "2026-12-21", start: "07:00", end: "21:00" },
        { date: "2026-12-22", start: "07:00", end: "21:00" },
      ],
    },
    {
      id: "ven-vb-1",
      name: "Bharathiar Court",
      tamilName: "பாரதியார் மைதானம்",
      courtName: "Volleyball Court 1",
      hasLights: true,
      hasSeating: false,
      hasFirstAid: true,
      address: "Trichy Main Road",
      availability: [
        { date: "2026-12-22", start: "09:00", end: "19:00" },
        { date: "2026-12-23", start: "09:00", end: "19:00" },
      ],
    },
  ];
  for (const v of venues) upsertVenue(db, v);

  // Officials
  const officials = [
    {
      id: "off-1",
      name: "Senthil Murugan",
      tamilName: "செந்தில் முருகன்",
      role: "referee" as const,
      qualification: "AKFI Level 2",
      institution: "Neutral Association",
      availability: [{ date: "2026-12-20", start: "08:00", end: "20:00" }, { date: "2026-12-21", start: "08:00", end: "20:00" }],
      blockedWindows: [],
    },
    {
      id: "off-2",
      name: "Meenakshi Sundaram",
      tamilName: "மீனாட்சி சுந்தரம்",
      role: "umpire" as const,
      qualification: "State Referee Grade A",
      institution: "Madurai Sports Club",
      availability: [{ date: "2026-12-20", start: "08:00", end: "20:00" }, { date: "2026-12-21", start: "08:00", end: "20:00" }],
      blockedWindows: [],
    },
    {
      id: "off-3",
      name: "Anitha Rajendran",
      tamilName: "அனிதா ராஜேந்திரன்",
      role: "scorer" as const,
      qualification: "Certified Digital Scorer",
      institution: "Neutral Association",
      availability: [{ date: "2026-12-20", start: "08:00", end: "21:00" }, { date: "2026-12-22", start: "08:00", end: "21:00" }],
      blockedWindows: [],
    },
  ];
  for (const o of officials) upsertOfficial(db, o);

  // 1. Inter-College Kabaddi Tournament (16 teams, Group + Knockout)
  let kabaddiRules = cloneRuleTemplate("kabaddi");
  kabaddiRules = applyRuleOverride(
    kabaddiRules,
    "points.bonusCloseLoss",
    1,
    "College committee adopted close-loss bonus point (margin ≤ 7 pts) for exciting group matches.",
    "usr-organiser",
  );
  kabaddiRules.confirmedByOrganiser = true;

  const kabaddiTournament: Tournament = {
    id: "trn-kabaddi-2026",
    festivalId,
    name: "Inter-College Kabaddi Cup 2026",
    tamilName: "கல்லூரிகளுக்கு இடையேயான கபடி கோப்பை 2026",
    slug: "inter-college-kabaddi-2026",
    sport: "kabaddi",
    format: "group_knockout",
    genderCategory: "men",
    ageCategory: "College Open",
    isMinorTournament: false,
    rules: kabaddiRules,
    status: "active",
    isLocked: false,
    startDate: "2026-12-20",
    endDate: "2026-12-22",
    upiId: "kaverisports@okaxis",
    entryFeeAmount: 1500,
    retentionDays: 365,
    protestWindowMinutes: 60,
    publicDisplayDefault: "full_name",
    registrationOpen: false,
    registrationToken: generateSecureToken(24),
    registrationExpiresAt: "2026-12-19T23:59:59Z",
    sponsors: [{ name: "Kaveri Sports Trust" }],
    createdAt: now,
  };
  upsertTournament(db, kabaddiTournament);

  const kabaddiColleges: [string, string, string][] = [
    ["Thiagarajar Bulls", "தியாகராஜர் காளைகள்", "TCE"],
    ["American College Warriors", "அமெரிக்கன் கல்லூரி வீரர்கள்", "AMC"],
    ["PSG Tech Raiders", "பிஎஸ்ஜி டெக் ரெய்டர்கள்", "PSG"],
    ["Madras Christian Eagles", "எம்சிசி கழுகுகள்", "MCC"],
    ["Loyola Lions", "லயோலா சிங்கங்கள்", "LOY"],
    ["NIT Trichy Titans", "என்ஐடி திருச்சி டைட்டன்ஸ்", "NIT"],
    ["CIT Coimbatore Panthers", "சிஐடி சிறுத்தைகள்", "CIT"],
    ["St. Joseph Falcons", "செயின்ட் ஜோசப் பருந்துகள்", "SJC"],
    ["Bharathidasan Tigers", "பாரதிதாசன் புலிகள்", "BDU"],
    ["Anna Univ Chepauk", "அண்ணா பல்கலைக் கழகம்", "AUC"],
    ["Alagappa Strikers", "அழகப்பா ஸ்ட்ரைக்கர்கள்", "ALU"],
    ["Madurai Kamaraj Giants", "மதுரை காமராஜர் அரக்கர்கள்", "MKU"],
    ["Periyar Chargers", "பெரியார் சார்ஜர்கள்", "PU"],
    ["Sathyabama Sharks", "சத்யபாமா சுறாக்கள்", "SBU"],
    ["Velammal Vipers", "வேலம்மாள் அணியினர்", "VEC"],
    ["SRM Crusaders", "எஸ்ஆர்எம் போராளிகள்", "SRM"],
  ];

  const kabaddiTeams: Team[] = kabaddiColleges.map(([name, tamilName, short], idx) => ({
    id: `kab-team-${idx + 1}`,
    tournamentId: kabaddiTournament.id,
    name,
    tamilName,
    shortName: short,
    institution: name,
    region: idx % 2 === 0 ? "South TN" : "North TN",
    seed: idx + 1,
    captainName: `Captain ${idx + 1}`,
    status: "approved",
    feeStatus: idx < 14 ? "paid" : "partial",
    feeAmount: 1500,
    feePaidAmount: idx < 14 ? 1500 : 1000,
    feeReceipt: `RCP-${2026}-${100 + idx}`,
    createdAt: now,
  }));

  const gk = generateGroupKnockout(kabaddiTournament.id, kabaddiTeams, {
    groupCount: 4,
    qualifiersPerGroup: 2,
    thirdPlaceMatch: true,
  });
  for (const t of gk.teams) upsertTeam(db, t);

  const tamilFirstNames = ["கார்த்திக்", "விஜய்", "முருகன்", "செல்வம்", "சூர்யா", "பிரவீன்", "அருண்", "தீபக்"];
  const engFirstNames = ["Karthik", "Vijay", "Murugan", "Selvam", "Surya", "Praveen", "Arun", "Deepak"];
  gk.teams.slice(0, 4).forEach((t, ti) => {
    for (let p = 0; p < 7; p++) {
      const player: Player = {
        id: `kab-pl-${ti}-${p}`,
        teamId: t.id,
        tournamentId: kabaddiTournament.id,
        fullName: `${engFirstNames[p]} ${t.shortName}`,
        tamilName: `${tamilFirstNames[p]} ${t.shortName}`,
        jerseyNumber: p + 1,
        role: p === 0 ? "raider" : p < 4 ? "defender" : "all-rounder",
        isMinor: false,
        guardianConsentForName: true,
        guardianConsentForPhoto: false,
        publicDisplayMode: "full_name",
        studentIdStatus: "verified",
        institution: t.institution,
        suspendedMatchesRemaining: ti === 1 && p === 2 ? 1 : 0, // Active suspension demo!
        anonymized: false,
        createdAt: now,
      };
      upsertPlayer(db, player);
    }
  });

  // Populate realistic played results, a rain delay, and a disputed result
  gk.matches.forEach((m, idx) => {
    const day = m.stageType === "group" ? (idx < 12 ? "2026-12-20" : "2026-12-21") : "2026-12-22";
    const hour = 9 + (idx % 8);
    m.venueId = idx % 2 === 0 ? "ven-mat-1" : "ven-mat-2";
    m.scheduledDate = day;
    m.scheduledStart = `${String(hour).padStart(2, "0")}:00`;
    m.scheduledEnd = `${String(hour).padStart(2, "0")}:45`;
    m.officialIds = [idx % 2 === 0 ? "off-1" : "off-2"];

    if (m.stageType === "group" && idx < 14) {
      const hs = 28 + ((idx * 7) % 18);
      const as = 24 + ((idx * 5) % 19);
      m.status = idx === 10 ? "disputed" : idx === 13 ? "provisional" : "confirmed";
      m.result = {
        homeScore: hs,
        awayScore: as === hs ? hs - 2 : as,
        winnerId: hs >= as ? m.homeTeamId : m.awayTeamId,
        homeCards: { green: idx % 3 === 0 ? 1 : 0, yellow: idx === 4 ? 1 : 0, secondYellowRed: 0, directRed: 0 },
        awayCards: { green: 0, yellow: idx === 10 ? 1 : 0, secondYellowRed: 0, directRed: 0 },
      };
      m.completedAt = now;
      if (m.status === "confirmed") {
        m.confirmations = {
          scorer: { by: "usr-scorer", at: now, deviceId: "dev-mat-a" },
          homeCaptain: { by: "Home Captain", at: now, method: "in_person" },
          awayCaptain: { by: "Away Captain", at: now, method: "in_person" },
        };
      }
    } else if (idx === 15) {
      m.status = "postponed";
      m.result = { homeScore: 0, awayScore: 0, note: "Delayed due to heavy rain leak near Mat B entrance; rescheduled by organiser." };
    }
    upsertMatch(db, m);
  });
  saveScheduleVersion(db, kabaddiTournament.id, "Initial OR-Tools baseline (v1)", gk.matches, { totalBreaks: 12, venueUtilizationPct: 76.5 }, "usr-organiser");

  // Demo Protest on disputed match #11
  const disputedMatch = gk.matches[10];
  if (disputedMatch) {
    db.prepare(`
      INSERT OR REPLACE INTO protests (id, tournament_id, match_id, filed_by_team_id, filed_by_name, summary, evidence_text, status, published, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'under_review', 1, ?)
    `).run(
      "prot-demo-1",
      kabaddiTournament.id,
      disputedMatch.id,
      disputedMatch.awayTeamId ?? kabaddiTeams[0].id,
      "Away Team Captain",
      "Disputed bonus-point decision in final 30 seconds",
      "Line umpire signal differed from scorer entry during the last raid.",
      now,
    );
  }

  // Demo Discipline record (proposed suspension approved by organiser)
  db.prepare(`
    INSERT OR REPLACE INTO discipline_records (id, tournament_id, match_id, team_id, player_id, card_type, reason, suspension_matches, status, approved_by, decision_notes, created_at)
    VALUES (?, ?, ?, ?, ?, 'yellow_accumulated', 'Two yellow cards across group matches', 1, 'approved', 'usr-organiser', 'Organiser approved 1-match suspension per tournament rules.', ?)
  `).run("disc-demo-1", kabaddiTournament.id, gk.matches[4]?.id ?? null, kabaddiTeams[1].id, "kab-pl-1-2", now);

  // Demo Notices (bilingual)
  db.prepare(`
    INSERT OR REPLACE INTO notices (id, tournament_id, title, tamil_title, body, tamil_body, severity, pinned, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'warning', 1, 'usr-organiser', ?)
  `).run(
    "notice-rain-1",
    kabaddiTournament.id,
    "Rain Delay Update — Mat B Match #16",
    "மழை தாமதம் அறிவிப்பு — மேட் B போட்டி #16",
    "Match #16 has been postponed by the organiser after inspecting court safety. New slot will be published once floor dries.",
    "மைதானப் பாதுகாப்பு ஆய்விற்குப் பிறகு போட்டி #16 ஏற்பாட்டாளரால் ஒத்திவைக்கப்பட்டுள்ளது. தரை காய்ந்ததும் புதிய நேரம் அறிவிக்கப்படும்.",
    now,
  );

  // 2. Local Football League (8 teams, single round robin)
  const fbRules = cloneRuleTemplate("football");
  fbRules.confirmedByOrganiser = true;
  const fbTournament: Tournament = {
    id: "trn-football-2026",
    festivalId,
    seasonId,
    name: "Madurai Local Football League 2026",
    tamilName: "மதுரை உள்ளூர் கால்பந்து லீக் 2026",
    slug: "madurai-football-2026",
    sport: "football",
    format: "single_round_robin",
    genderCategory: "men",
    ageCategory: "Senior Open",
    isMinorTournament: false,
    rules: fbRules,
    status: "active",
    isLocked: false,
    startDate: "2026-12-20",
    endDate: "2026-12-23",
    upiId: "maduraifc@okicici",
    entryFeeAmount: 2000,
    retentionDays: 365,
    protestWindowMinutes: 120,
    publicDisplayDefault: "full_name",
    registrationOpen: true,
    registrationToken: generateSecureToken(24),
    registrationExpiresAt: "2026-12-30T23:59:59Z",
    createdAt: now,
  };
  upsertTournament(db, fbTournament);

  const fbTeamsData: [string, string, string][] = [
    ["Vaigai FC", "வைகை கால்பந்து அணி", "VFC"],
    ["Meenakshi United", "மீனாட்சி யுனைடெட்", "MUN"],
    ["Pandya Rovers", "பாண்டிய ரோவர்ஸ்", "PDR"],
    ["Chola Athletic", "சோழா அத்லெடிக்", "CHA"],
    ["KK Nagar XI", "கே.கே. நகர் 11", "KKN"],
    ["Alagar Sporting", "அழகர் ஸ்போர்டிங்", "ALS"],
    ["Thirumalai Stars", "திருமலை நட்சத்திரங்கள்", "THS"],
    ["Goripalayam FC", "கோரிப்பாளையம் அணி", "GFC"],
  ];
  const fbTeams: Team[] = fbTeamsData.map(([name, tamilName, shortName], i) => ({
    id: `fb-team-${i + 1}`,
    tournamentId: fbTournament.id,
    name,
    tamilName,
    shortName,
    institution: name,
    seed: i + 1,
    status: "approved",
    feeStatus: "paid",
    feeAmount: 2000,
    feePaidAmount: 2000,
    createdAt: now,
  }));
  fbTeams.forEach((t) => upsertTeam(db, t));
  const fbMatches = generateRoundRobin(fbTournament.id, fbTeams);
  fbMatches.forEach((m, i) => {
    m.venueId = "ven-ground-1";
    m.scheduledDate = i < 10 ? "2026-12-20" : i < 20 ? "2026-12-21" : "2026-12-22";
    m.scheduledStart = `${String(7 + (i % 5) * 2).padStart(2, "0")}:00`;
    m.scheduledEnd = `${String(8 + (i % 5) * 2).padStart(2, "0")}:45`;
    if (i < 12) {
      const hs = (i * 3) % 4;
      const as = (i + 1) % 3;
      m.status = i === 11 ? "provisional" : "confirmed";
      m.result = {
        homeScore: hs,
        awayScore: as,
        winnerId: hs > as ? m.homeTeamId : as > hs ? m.awayTeamId : null,
        homeCards: { green: 0, yellow: i % 2, secondYellowRed: 0, directRed: i === 6 ? 1 : 0 },
        awayCards: { green: 0, yellow: (i + 1) % 2, secondYellowRed: 0, directRed: 0 },
      };
      m.completedAt = now;
    }
    upsertMatch(db, m);
  });

  // 3. Volleyball Knockout Bracket (8 teams)
  const vbRules = cloneRuleTemplate("volleyball");
  vbRules.confirmedByOrganiser = true;
  const vbTournament: Tournament = {
    id: "trn-volleyball-2026",
    festivalId,
    name: "Kaveri Volleyball Knockout 2026",
    tamilName: "காவிரி கைப்பந்து நாக்-அவுட் 2026",
    slug: "kaveri-volleyball-2026",
    sport: "volleyball",
    format: "single_elimination",
    genderCategory: "women",
    ageCategory: "College Open",
    isMinorTournament: false,
    rules: vbRules,
    status: "active",
    isLocked: false,
    startDate: "2026-12-22",
    endDate: "2026-12-23",
    retentionDays: 365,
    protestWindowMinutes: 60,
    publicDisplayDefault: "full_name",
    registrationOpen: false,
    createdAt: now,
  };
  upsertTournament(db, vbTournament);
  const vbTeams: Team[] = Array.from({ length: 8 }, (_, i) => ({
    id: `vb-team-${i + 1}`,
    tournamentId: vbTournament.id,
    name: `Club ${i + 1} Spikers`,
    tamilName: `கிளப் ${i + 1} ஸ்பைக்கர்ஸ்`,
    shortName: `VB${i + 1}`,
    seed: i + 1,
    status: "approved",
    feeStatus: "paid",
    createdAt: now,
  }));
  vbTeams.forEach((t) => upsertTeam(db, t));
  const vbMatches = generateSingleElimination(vbTournament.id, vbTeams, { thirdPlaceMatch: true });
  vbMatches.forEach((m, i) => {
    m.venueId = "ven-vb-1";
    m.scheduledDate = m.round === 1 ? "2026-12-22" : "2026-12-23";
    m.scheduledStart = `${String(9 + i * 2).padStart(2, "0")}:00`;
    m.scheduledEnd = `${String(10 + i * 2).padStart(2, "0")}:30`;
    upsertMatch(db, m);
  });

  // 4. Junior U-17 Badminton (Minor Privacy Demo!)
  const jrRules = cloneRuleTemplate("badminton");
  const jrTournament: Tournament = {
    id: "trn-junior-badminton-2026",
    name: "Junior U-17 School Badminton Meet",
    tamilName: "இளையோர் U-17 பள்ளி பூப்பந்து போட்டி",
    slug: "junior-u17-badminton-2026",
    sport: "badminton",
    format: "single_elimination",
    genderCategory: "mixed",
    ageCategory: "U-17",
    ageReferenceDate: "2026-12-01",
    minBirthYear: 2010,
    maxBirthYear: 2013,
    isMinorTournament: true,
    rules: jrRules,
    status: "registration",
    isLocked: false,
    startDate: "2026-12-24",
    endDate: "2026-12-25",
    retentionDays: 90,
    protestWindowMinutes: 30,
    publicDisplayDefault: "first_initial",
    registrationOpen: true,
    registrationToken: generateSecureToken(24),
    registrationExpiresAt: "2026-12-23T23:59:59Z",
    createdAt: now,
  };
  upsertTournament(db, jrTournament);

  const jrTeams: Team[] = [
    { id: "jr-team-1", tournamentId: jrTournament.id, name: "Government HSS Madurai", tamilName: "அரசு மேல்நிலைப் பள்ளி மதுரை", shortName: "GHM", status: "approved", feeStatus: "waived", createdAt: now },
    { id: "jr-team-2", tournamentId: jrTournament.id, name: "Kamarajar School", tamilName: "காமராஜர் பள்ளி", shortName: "KMS", status: "approved", feeStatus: "waived", createdAt: now },
  ];
  jrTeams.forEach((t) => upsertTeam(db, t));
  const jrPlayers: Player[] = [
    {
      id: "jr-pl-1",
      teamId: "jr-team-1",
      tournamentId: jrTournament.id,
      fullName: "Nila Subramanian",
      tamilName: "நிலா சுப்ரமணியன்",
      jerseyNumber: 7,
      role: "singles",
      dateOfBirth: "2011-05-14", // PRIVATE
      isMinor: true,
      guardianName: "Subramanian R",
      guardianConsentForName: true,
      guardianConsentForPhoto: false,
      guardianConsentAt: now,
      publicDisplayMode: "first_initial",
      studentIdStatus: "verified",
      suspendedMatchesRemaining: 0,
      anonymized: false,
      createdAt: now,
    },
    {
      id: "jr-pl-2",
      teamId: "jr-team-2",
      tournamentId: jrTournament.id,
      fullName: "Aarav Krishnamurthy",
      tamilName: "ஆரவ் கிருஷ்ணமூர்த்தி",
      jerseyNumber: 12,
      role: "singles",
      dateOfBirth: "2012-08-22", // PRIVATE
      isMinor: true,
      guardianName: "Krishnamurthy P",
      guardianConsentForName: false, // NO consent -> shown as jersey only!
      guardianConsentForPhoto: false,
      publicDisplayMode: "full_name",
      studentIdStatus: "verified",
      suspendedMatchesRemaining: 0,
      anonymized: false,
      createdAt: now,
    },
  ];
  jrPlayers.forEach((p) => upsertPlayer(db, p));

  appendAudit(db, {
    tournamentId: kabaddiTournament.id,
    entityType: "system",
    entityId: "seed",
    action: "demo_data_initialized",
    actorId: "system",
    actorRole: "super_admin",
    reason: "Initial fictional demo dataset loaded on first run",
    payload: { tournaments: 4, kabaddiTeams: 16, footballTeams: 8, volleyballTeams: 8 },
  });

  // Sample awards
  db.prepare(`
    INSERT OR REPLACE INTO awards (id, tournament_id, match_id, type, recipient_name, recipient_tamil_name, team_name, criteria, issued_at)
    VALUES (?, ?, ?, 'player_of_match', ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    kabaddiTournament.id,
    gk.matches[0]?.id ?? null,
    "Karthik TCE",
    "கார்த்திக் TCE",
    "Thiagarajar Bulls",
    "Highest raid + tackle impact in opening match",
    now,
  );

  return {
    seeded: true,
    counts: { tournaments: 4, teams: 34, matches: gk.matches.length + fbMatches.length + vbMatches.length },
  };
}
