import { formatPhone } from "./contacts";

// The Friday home-anniversary email (app/api/cron/send-anniversary-digest).
// Every Friday morning each agent gets one email listing the anniversaries
// that fall 7 to 13 days later — the next Friday through the Thursday after
// it — so each anniversary appears in exactly one email, at least a week
// ahead. Dates are plain calendar dates in America/Chicago throughout.

const DAY_MS = 24 * 60 * 60 * 1000;

// Today's calendar date in Chicago as {y, m, d} (m 1-12) plus weekday (0 = Sunday).
export function chicagoToday(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), weekday: weekdays[parts.weekday] };
}

// Calendar arithmetic on UTC midnights, which never shift with DST.
function toUtc({ y, m, d }) {
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms) {
  const dt = new Date(ms);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

export function isoDate({ y, m, d }) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

// The anniversary of `dateString` ("YYYY-MM-DD") in `year`. A Feb 29
// closing is celebrated on Feb 28 in other years.
export function anniversaryInYear(dateString, year) {
  const [, m, d] = dateString.split("-").map(Number);
  return { y: year, m, d: m === 2 && d === 29 && !isLeap(year) ? 28 : d };
}

// The window an email sent on `today` covers: today+7 through today+13.
export function digestWindow(today) {
  const start = toUtc(today) + 7 * DAY_MS;
  return { from: fromUtc(start), to: fromUtc(start + 6 * DAY_MS) };
}

// If this contact's anniversary falls inside the window, {date, years};
// otherwise null. A contact whose first anniversary hasn't come yet (closed
// less than a year before the window) is skipped.
export function anniversaryInWindow(anniversaryDate, window) {
  if (!anniversaryDate || !/^\d{4}-\d{2}-\d{2}/.test(anniversaryDate)) return null;
  const date = anniversaryDate.slice(0, 10);
  const closedYear = Number(date.slice(0, 4));
  const from = toUtc(window.from);
  const to = toUtc(window.to);
  for (const year of new Set([window.from.y, window.to.y])) {
    const occ = anniversaryInYear(date, year);
    const t = toUtc(occ);
    const years = year - closedYear;
    if (t >= from && t <= to && years >= 1) return { date: occ, years };
  }
  return null;
}

// Never twice in one week, even if the trigger fires more than once.
export function isEligibleForAnniversaryDigest(lastSentAt, now = new Date()) {
  if (!lastSentAt) return true;
  return now.getTime() - new Date(lastSentAt).getTime() >= 5 * DAY_MS;
}

// contacts: [{id, agent_id, first_name, last_name, street, city, phone, email, anniversary_date}]
// agents:   [{id, email, full_name, anniversary_digest_enabled, last_anniversary_digest_sent_at}]
// -> [{agentId, email, fullName, items: [{contact, date, years}]}], items soonest first.
export function findAnniversaryDigestRecipients({ contacts, agents, today, now = new Date() }) {
  const window = digestWindow(today);
  const byAgent = new Map();
  for (const contact of contacts || []) {
    const hit = anniversaryInWindow(contact.anniversary_date, window);
    if (!hit) continue;
    if (!byAgent.has(contact.agent_id)) byAgent.set(contact.agent_id, []);
    byAgent.get(contact.agent_id).push({ contact, ...hit });
  }
  const recipients = [];
  for (const agent of agents || []) {
    const items = byAgent.get(agent.id);
    if (!items?.length || !agent.email) continue;
    if (agent.anniversary_digest_enabled === false) continue;
    if (!isEligibleForAnniversaryDigest(agent.last_anniversary_digest_sent_at, now)) continue;
    items.sort((a, b) => toUtc(a.date) - toUtc(b.date) || (a.contact.last_name || "").localeCompare(b.contact.last_name || ""));
    recipients.push({ agentId: agent.id, email: agent.email, fullName: agent.full_name, items });
  }
  return { window, recipients };
}

function formatLong({ y, m, d }) {
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function buildAnniversaryDigestSubject(recipient) {
  const n = recipient.items.length;
  return `${n} home anniversar${n === 1 ? "y" : "ies"} coming up next week`;
}

export function buildAnniversaryDigestMessage(recipient, window, origin) {
  const firstName = (recipient.fullName || "").split(" ")[0] || "there";
  const lines = recipient.items.map(({ contact, date, years }) => {
    const name = [contact.first_name, contact.last_name].filter(Boolean).join(" ");
    const address = [contact.street, contact.city].filter(Boolean).join(", ");
    const reach = [formatPhone(contact.phone), contact.email].filter(Boolean).join("    ");
    return [
      `  - ${formatLong(date)}: ${name}, ${years} year${years === 1 ? "" : "s"} in their home`,
      address && `    ${address}`,
      reach && `    ${reach}`,
      `    ${origin}/contacts/${contact.id}`,
    ]
      .filter(Boolean)
      .join("\n");
  });
  return [
    `Hi ${firstName},`,
    "",
    `These home anniversaries fall between ${formatLong(window.from)} and ${formatLong(window.to)}:`,
    "",
    lines.join("\n\n"),
    "",
    `You can turn this email off in Settings: ${origin}/settings`,
  ].join("\n");
}
