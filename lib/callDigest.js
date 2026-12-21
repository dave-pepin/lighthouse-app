// "This week" on /contacts and the weekday call email
// (app/api/cron/send-call-digest). Works on rows from call_schedule()
// (add-call-reminders-migration.sql): due_on is already rolled forward to
// today for anyone overdue, and scheduled_on is the day they were really due.
// Weeks run Monday to Sunday in America/Chicago.

import { rhythmLabel, daysOverdue } from "./callRhythm";

function dayNumber(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

function isoFromDay(n) {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}

// Monday..Sunday of the week holding `today` ("YYYY-MM-DD").
export function weekBounds(today) {
  const n = dayNumber(today);
  const weekday = (new Date(n * 86400000).getUTCDay() + 6) % 7; // Monday = 0
  return { start: isoFromDay(n - weekday), end: isoFromDay(n - weekday + 6) };
}

export function isWeekday(today) {
  const d = new Date(dayNumber(today) * 86400000).getUTCDay();
  return d >= 1 && d <= 5;
}

export function dayLabel(iso, today) {
  if (iso === today) return "Today";
  if (dayNumber(iso) - dayNumber(today) === 1) return "Tomorrow";
  return new Date(dayNumber(iso) * 86400000).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

const byName = (a, b) =>
  (a.last_name || "").localeCompare(b.last_name || "") || (a.first_name || "").localeCompare(b.first_name || "");

// -> { today: [...due now, overdue first], days: [{ date, rows }] for the
// rest of the week, done: [...called since Monday] }
export function groupWeek(schedule, today) {
  const { start, end } = weekBounds(today);
  const t = dayNumber(today);
  const e = dayNumber(end);
  const todayRows = [];
  const later = new Map();
  const done = [];
  for (const row of schedule || []) {
    if (row.last_contacted_at && dayNumber(row.last_contacted_at) >= dayNumber(start) && dayNumber(row.last_contacted_at) <= t) {
      done.push(row);
    }
    if (!row.due_on) continue;
    const d = dayNumber(row.due_on);
    if (d <= t) todayRows.push(row);
    else if (d <= e) {
      const key = row.due_on.slice(0, 10);
      if (!later.has(key)) later.set(key, []);
      later.get(key).push(row);
    }
  }
  todayRows.sort((a, b) => daysOverdue(b, today) - daysOverdue(a, today) || byName(a, b));
  return {
    weekStart: start,
    weekEnd: end,
    today: todayRows,
    days: [...later.keys()].sort().map((date) => ({ date, rows: later.get(date).sort(byName) })),
    done: done.sort((a, b) => (b.last_contacted_at || "").localeCompare(a.last_contacted_at || "") || byName(a, b)),
  };
}

function formatPhone(p) {
  const d = String(p || "").replace(/\D/g, "");
  const k = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return k.length === 10 ? `${k.slice(0, 3)}-${k.slice(3, 6)}-${k.slice(6)}` : p || "";
}

function line(row, today, origin) {
  const name = [row.first_name, row.last_name].filter(Boolean).join(" ") || "Unnamed";
  const overdue = daysOverdue(row, today);
  const bits = [
    `  - ${name}${row.phone ? `, ${formatPhone(row.phone)}` : ""}`,
    `    ${rhythmLabel(row.every_days)}${row.rhythm_from ? ` (${row.rhythm_from})` : ""}${overdue ? `, ${overdue} day${overdue === 1 ? "" : "s"} overdue` : ""}`,
    `    ${origin}/contacts/${row.contact_id}`,
  ];
  return bits.join("\n");
}

export function buildCallDigestSubject(week) {
  const n = week.today.length;
  return n ? `${n} call${n === 1 ? "" : "s"} to make today` : "No calls due today";
}

export function buildCallDigestMessage({ fullName, week, today, origin }) {
  const first = (fullName || "").split(" ")[0] || "there";
  const parts = [`Good morning ${first},`, ""];
  if (week.today.length) {
    parts.push(`Calls for today (${week.today.length}):`, "", week.today.map((r) => line(r, today, origin)).join("\n\n"), "");
  } else {
    parts.push("No calls are due today.", "");
  }
  const laterCount = week.days.reduce((n, d) => n + d.rows.length, 0);
  if (laterCount) {
    parts.push(`Later this week (${laterCount}):`);
    for (const d of week.days) {
      parts.push("", `${dayLabel(d.date, today)}:`);
      for (const r of d.rows) {
        const name = [r.first_name, r.last_name].filter(Boolean).join(" ") || "Unnamed";
        parts.push(`  - ${name}${r.rhythm_from ? ` (${r.rhythm_from})` : ""}`);
      }
    }
    parts.push("");
  }
  parts.push(
    week.done.length
      ? `Checked off so far this week: ${week.done.length} (${week.done.slice(0, 8).map((r) => [r.first_name, r.last_name].filter(Boolean).join(" ")).join(", ")}${week.done.length > 8 ? ", ..." : ""})`
      : "Nobody checked off yet this week.",
    "",
    `After each call, click Called (or add a note) in Lighthouse to check them off: ${origin}/contacts`,
    "",
    `You can turn this email off in Settings: ${origin}/settings#call-reminders`
  );
  return parts.join("\n");
}
