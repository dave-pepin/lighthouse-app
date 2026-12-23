// Call reminders: rhythm choices, display helpers, and the Apple Calendar
// feed (app/api/calendar/[token]). The schedule itself — who's due when —
// is worked out in the database (call_schedule() in
// add-call-reminders-migration.sql); this file only formats it.

export const RHYTHM_CHOICES = [
  { days: 7, label: "Every week" },
  { days: 14, label: "Every 2 weeks" },
  { days: 30, label: "Every month" },
  { days: 61, label: "Every 2 months" },
  { days: 91, label: "Every 3 months" },
  { days: 182, label: "Every 6 months" },
  { days: 365, label: "Every year" },
];

export function rhythmLabel(days) {
  if (days == null) return "";
  if (days === 0) return "No reminders";
  const choice = RHYTHM_CHOICES.find((c) => c.days === days);
  return choice ? choice.label : `Every ${days} days`;
}

// The line shown under a name in the call list, email and calendar:
// "Follow-up you scheduled" for a date the agent picked, otherwise the
// rhythm and where it comes from, e.g. "Every month (sphere)".
export function rhythmText(row) {
  if (row.booked) return "Follow-up you scheduled";
  const label = rhythmLabel(row.every_days);
  return `${label}${row.rhythm_from ? ` (${row.rhythm_from})` : ""}`;
}

function shiftIso(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// A picked call date that lands on a weekend moves to the Monday after.
export function toWeekday(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 6 ? shiftIso(iso, 2) : dow === 0 ? shiftIso(iso, 1) : iso;
}

// Quick picks for "Schedule next call", counted from today (Chicago).
export function quickCallDates(today) {
  return [
    { label: "Tomorrow", date: toWeekday(shiftIso(today, 1)) },
    { label: "Next week", date: toWeekday(shiftIso(today, 7)) },
    { label: "In 2 weeks", date: toWeekday(shiftIso(today, 14)) },
    { label: "In a month", date: toWeekday(shiftIso(today, 30)) },
  ];
}

// Today in Chicago as "YYYY-MM-DD".
export function todayCentral(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now);
}

function dayNumber(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

// How many days past due a call is (0 when due today or not yet due).
// due_on comes back rolled forward to today, so this counts from
// scheduled_on, the day the call was actually due. Someone spread into a
// catch-up isn't counted as overdue before their spread-out day.
export function daysOverdue(row, today) {
  if (!row.scheduled_on) return 0;
  return Math.max(0, dayNumber(today) - dayNumber(row.scheduled_on));
}

// ---------------------------------------------------------------- iCalendar

function icsEscape(s) {
  return String(s ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// RFC 5545: lines over 75 octets are folded with CRLF + a space.
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

function compact(iso) {
  return iso.slice(0, 10).replace(/-/g, "");
}

function nextDay(iso) {
  const t = new Date(Date.UTC(...iso.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v)))) + 86400000);
  return t.toISOString().slice(0, 10);
}

function formatPhoneForEvent(p) {
  const d = String(p || "").replace(/\D/g, "");
  const k = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return k.length === 10 ? `${k.slice(0, 3)}-${k.slice(3, 6)}-${k.slice(6)}` : p || "";
}

// schedule: rows from call_schedule() (due_on already rolled forward to
// today). One all-day event per day that has calls: "Calls due: 4", with
// each person's name, phone, rhythm and a link in the notes. Days run from
// today through windowDays ahead.
export function buildCallsCalendar(schedule, { today, origin, agentName = "", windowDays = 60, now = new Date() }) {
  const last = dayNumber(today) + windowDays;
  const byDay = new Map();
  for (const row of schedule || []) {
    if (!row.due_on || dayNumber(row.due_on) > last) continue;
    const day = row.due_on.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(row);
  }
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lighthouse//Call reminders//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(agentName ? `Lighthouse calls (${agentName})` : "Lighthouse calls")}`,
    "X-WR-TIMEZONE:America/Chicago",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const day of [...byDay.keys()].sort()) {
    const rows = byDay
      .get(day)
      .sort((a, b) => (a.last_name || "").localeCompare(b.last_name || "") || (a.first_name || "").localeCompare(b.first_name || ""));
    const notes = rows.map((r) => {
      const name = [r.first_name, r.last_name].filter(Boolean).join(" ");
      const overdue = day === today ? daysOverdue(r, today) : 0;
      return [
        `${name}${r.phone ? ` - ${formatPhoneForEvent(r.phone)}` : ""}`,
        `  ${rhythmText(r)}${overdue ? `, ${overdue} days overdue` : ""}`,
        `  ${origin}/contacts/${r.contact_id}`,
      ].join("\n");
    });
    lines.push(
      "BEGIN:VEVENT",
      `UID:lighthouse-calls-${compact(day)}@lighthouse`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(day)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(day))}`,
      `SUMMARY:${icsEscape(`Calls due: ${rows.length}`)}`,
      `DESCRIPTION:${icsEscape(notes.join("\n\n") + `\n\nLog a call in Lighthouse to move it to its next date: ${origin}/contacts`)}`,
      `URL:${origin}/contacts`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
