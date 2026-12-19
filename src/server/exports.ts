import { sanitizeCsvCell, escapeHtml } from "./security.ts";
import type { Match, StandingRow, Team, Tournament, Venue } from "../shared/types.ts";

function icsEscape(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll("\n", "\\n");
}

function toIcsDateTime(date: string, time: string): string {
  return `${date.replaceAll("-", "")}T${time.replaceAll(":", "")}00`;
}

/**
 * Valid RFC 5545 iCalendar (.ics) feed generator for whole tournament, a single team, or a venue.
 */
export function generateIcsFeed(
  tournament: Pick<Tournament, "id" | "name" | "slug">,
  matches: Match[],
  teamsById: Map<string, Team>,
  venuesById: Map<string, Venue>,
  filter?: { teamId?: string; venueId?: string; label?: string },
): string {
  const filtered = matches.filter((m) => {
    if (!m.scheduledDate || !m.scheduledStart || !m.scheduledEnd) return false;
    if (filter?.teamId && m.homeTeamId !== filter.teamId && m.awayTeamId !== filter.teamId) return false;
    if (filter?.venueId && m.venueId !== filter.venueId) return false;
    return true;
  });

  const calName = filter?.label ? `${tournament.name} — ${filter.label}` : tournament.name;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Vilaiyattu//Local Sports League Manager//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(calName)}`,
    "X-WR-TIMEZONE:Asia/Kolkata",
  ];

  for (const m of filtered) {
    const home = m.homeTeamId ? (teamsById.get(m.homeTeamId)?.name ?? m.homeTeamId) : (m.homePlaceholder ?? "TBD");
    const away = m.awayTeamId ? (teamsById.get(m.awayTeamId)?.name ?? m.awayTeamId) : (m.awayPlaceholder ?? "TBD");
    const venue = m.venueId ? venuesById.get(m.venueId) : undefined;
    const loc = venue ? `${venue.name} — ${venue.courtName}` : "Venue TBD";
    const status = m.status === "cancelled" ? "CANCELLED" : m.status === "postponed" ? "TENTATIVE" : "CONFIRMED";
    const score = m.result ? ` (${m.result.homeScore}–${m.result.awayScore})` : "";

    lines.push(
      "BEGIN:VEVENT",
      `UID:${m.id}@vilaiyattu.local`,
      `SEQUENCE:${m.revision ?? 1}`,
      `DTSTAMP:${new Date().toISOString().replaceAll(/[-:]/g, "").slice(0, 15)}Z`,
      `DTSTART:${toIcsDateTime(m.scheduledDate!, m.scheduledStart!)}`,
      `DTEND:${toIcsDateTime(m.scheduledDate!, m.scheduledEnd!)}`,
      `SUMMARY:${icsEscape(`Match #${m.matchNumber}: ${home} vs ${away}${score}`)}`,
      `LOCATION:${icsEscape(loc)}`,
      `DESCRIPTION:${icsEscape(`${tournament.name} • Stage: ${m.stageType} • Status: ${m.status}`)}`,
      `STATUS:${status}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/**
 * Formula-safe UTF-8 CSV fixtures export (with BOM so Excel renders Tamil Unicode cleanly).
 */
export function generateFixturesCsv(
  matches: Match[],
  teamsById: Map<string, Team>,
  venuesById: Map<string, Venue>,
): string {
  const header = ["Match #", "Stage", "Group", "Round", "Date", "Start", "End", "Venue", "Home", "Away", "Status", "Score"];
  const rows = matches.map((m) => {
    const home = m.homeTeamId ? (teamsById.get(m.homeTeamId)?.name ?? m.homeTeamId) : (m.homePlaceholder ?? "TBD");
    const away = m.awayTeamId ? (teamsById.get(m.awayTeamId)?.name ?? m.awayTeamId) : (m.awayPlaceholder ?? "TBD");
    const venue = m.venueId ? (venuesById.get(m.venueId)?.courtName ?? m.venueId) : "";
    const score = m.result ? `${m.result.homeScore}-${m.result.awayScore}` : "";
    return [
      m.matchNumber,
      m.stageType,
      m.groupName ?? "",
      m.round,
      m.scheduledDate ?? "",
      m.scheduledStart ?? "",
      m.scheduledEnd ?? "",
      venue,
      home,
      away,
      m.status,
      score,
    ]
      .map(sanitizeCsvCell)
      .join(",");
  });
  return "\uFEFF" + [header.map(sanitizeCsvCell).join(","), ...rows].join("\r\n");
}

/**
 * Excel SpreadsheetML (.xls) XML workbook with Fixtures + Standings sheets (renders Tamil Unicode cleanly in Excel/LibreOffice).
 */
export function generateExcelWorkbook(
  tournamentName: string,
  matches: Match[],
  standings: StandingRow[],
  teamsById: Map<string, Team>,
  venuesById: Map<string, Venue>,
): string {
  const cell = (v: unknown) =>
    `<Cell><Data ss:Type="String">${escapeHtml(String(v ?? "").replace(/^[=+\-@\t\r]/, (c) => `'${c}`))}</Data></Cell>`;
  const numCell = (v: number) => `<Cell><Data ss:Type="Number">${Number.isFinite(v) ? v : 0}</Data></Cell>`;

  const fixtureRows = matches
    .map((m) => {
      const home = m.homeTeamId ? (teamsById.get(m.homeTeamId)?.name ?? "") : (m.homePlaceholder ?? "TBD");
      const away = m.awayTeamId ? (teamsById.get(m.awayTeamId)?.name ?? "") : (m.awayPlaceholder ?? "TBD");
      const venue = m.venueId ? (venuesById.get(m.venueId)?.courtName ?? "") : "";
      const score = m.result ? `${m.result.homeScore} - ${m.result.awayScore}` : "";
      return `<Row>${numCell(m.matchNumber)}${cell(m.stageType)}${cell(m.groupName ?? "")}${cell(m.scheduledDate ?? "")}${cell(m.scheduledStart ?? "")}${cell(venue)}${cell(home)}${cell(away)}${cell(m.status)}${cell(score)}</Row>`;
    })
    .join("");

  const standingRows = standings
    .map(
      (s) =>
        `<Row>${numCell(s.rank)}${cell(s.teamName)}${numCell(s.played)}${numCell(s.won)}${numCell(s.drawn)}${numCell(s.lost)}${numCell(s.scoredFor)}${numCell(s.scoredAgainst)}${numCell(s.diff)}${numCell(s.points)}${cell(s.explanation)}</Row>`,
    )
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Fixtures">
    <Table>
      <Row>${cell(`${tournamentName} — Fixtures`)}</Row>
      <Row>${["#", "Stage", "Group", "Date", "Start", "Venue", "Home", "Away", "Status", "Score"].map(cell).join("")}</Row>
      ${fixtureRows}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Standings">
    <Table>
      <Row>${cell(`${tournamentName} — Standings`)}</Row>
      <Row>${["Pos", "Team", "P", "W", "D", "L", "For", "Against", "Diff", "Pts", "Tie-break explanation"].map(cell).join("")}</Row>
      ${standingRows}
    </Table>
  </Worksheet>
</Workbook>`;
}

/**
 * Minimal, self-contained valid PDF 1.4 binary generator for match sheets & fixture summaries.
 * (Printable HTML with Noto Sans Tamil handles full Tamil script rendering in browsers/print-to-PDF.)
 */
export function generateSimplePdf(title: string, lines: string[]): Buffer {
  const escPdf = (s: string) =>
    s.replace(/[^\x20-\x7E]/g, "?").replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");

  const streamLines = [
    "BT",
    "/F1 14 Tf",
    "48 760 Td",
    `(${escPdf(title)}) Tj`,
    "/F1 10 Tf",
    "0 -22 Td",
  ];
  for (const line of lines.slice(0, 52)) {
    streamLines.push(`(${escPdf(line)}) Tj`, "0 -13 Td");
  }
  streamLines.push("ET");
  const contentStream = streamLines.join("\n");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj",
    `5 0 obj\n<< /Length ${Buffer.byteLength(contentStream, "ascii")} >>\nstream\n${contentStream}\nendstream\nendobj`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += obj + "\n";
  }
  const xrefPos = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

/**
 * Click-to-chat sharing helpers (opens organiser's own WhatsApp/SMS/email; no bulk messaging).
 */
export function buildShareLinks(message: string, phone?: string, email?: string) {
  const encoded = encodeURIComponent(message);
  const digits = phone ? phone.replace(/[^\d]/g, "") : "";
  return {
    whatsapp: digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`,
    sms: phone ? `sms:${encodeURIComponent(phone)}?body=${encoded}` : `sms:?body=${encoded}`,
    email: `mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent("Vilaiyattu Update")}&body=${encoded}`,
  };
}

/**
 * UPI deep link for record-only fee display (app NEVER processes or holds money).
 */
export function buildUpiUri(upiId: string, payeeName: string, amount?: number, note?: string): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName,
    cu: "INR",
  });
  if (amount && amount > 0) params.set("am", amount.toFixed(2));
  if (note) params.set("tn", note);
  return `upi://pay?${params.toString()}`;
}
