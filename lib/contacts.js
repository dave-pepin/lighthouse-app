// Shared, framework-free helpers for the Contacts feature: the filter set
// behind /contacts (URL <-> object <-> search_contacts() arguments), CSV
// reading/writing for import and export, and display formatting. Kept free
// of React and Supabase so it can be unit-tested (lib/contacts.test.js).

export const TAG_TYPES = ["sport", "team", "activity"];

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// ---------------------------------------------------------------- filters

// The one shape a filter set takes everywhere: the list page's URL, a
// saved group's contact_groups.filters, and the export/copy-emails actions.
// Details a contact can be missing, for the "Missing" filters. Keys match
// search_contacts()'s p_missing values.
export const MISSING_FIELDS = [
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "address", label: "Home address" },
  { key: "birthday", label: "Birthday" },
  { key: "closing", label: "Closing date" },
];
const MISSING_KEYS = MISSING_FIELDS.map((m) => m.key);

export const EMPTY_FILTERS = {
  q: "",
  tags: [],
  tagMode: "any",
  birthdayThisMonth: false,
  anniversaryThisMonth: false,
  notContactedMonths: null,
  closedFrom: "",
  closedTo: "",
  place: "",
  missing: [],
};

const NOT_CONTACTED_CHOICES = [3, 6, 12];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Anything from a URL or a stored group, cleaned into EMPTY_FILTERS' shape.
export function normalizeFilters(input = {}) {
  const get = (k) => (input instanceof URLSearchParams ? input.get(k) : input[k]);
  const getAll = (k) => {
    if (input instanceof URLSearchParams) return input.getAll(k).flatMap((v) => v.split(","));
    const v = input[k];
    if (Array.isArray(v)) return v;
    return typeof v === "string" && v ? v.split(",") : [];
  };
  const truthy = (v) => v === true || v === "1" || v === "true";
  const months = Number(get("notContactedMonths"));
  const tags = [...new Set(getAll("tags").map((t) => String(t).trim()).filter(Boolean))];
  return {
    q: String(get("q") || "").trim().slice(0, 200),
    tags,
    tagMode: get("tagMode") === "all" ? "all" : "any",
    birthdayThisMonth: truthy(get("birthdayThisMonth")),
    anniversaryThisMonth: truthy(get("anniversaryThisMonth")),
    notContactedMonths: NOT_CONTACTED_CHOICES.includes(months) ? months : null,
    closedFrom: DATE_RE.test(get("closedFrom") || "") ? get("closedFrom") : "",
    closedTo: DATE_RE.test(get("closedTo") || "") ? get("closedTo") : "",
    place: String(get("place") || "").trim().slice(0, 60),
    missing: [...new Set(getAll("missing"))].filter((k) => MISSING_KEYS.includes(k)),
  };
}

// Only the filters that are set, as URL params (so links stay short).
export function filtersToParams(filters) {
  const f = normalizeFilters(filters);
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.tags.length) p.set("tags", f.tags.join(","));
  if (f.tags.length > 1 && f.tagMode === "all") p.set("tagMode", "all");
  if (f.birthdayThisMonth) p.set("birthdayThisMonth", "1");
  if (f.anniversaryThisMonth) p.set("anniversaryThisMonth", "1");
  if (f.notContactedMonths) p.set("notContactedMonths", String(f.notContactedMonths));
  if (f.closedFrom) p.set("closedFrom", f.closedFrom);
  if (f.closedTo) p.set("closedTo", f.closedTo);
  if (f.place) p.set("place", f.place);
  if (f.missing.length) p.set("missing", f.missing.join(","));
  return p;
}

export function hasAnyFilter(filters) {
  return filtersToParams(filters).toString() !== "";
}

// "This month" is the agent's month (America/Chicago), not the server's UTC.
export function currentMonthCentral(now = new Date()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "numeric" }).format(now));
}

// Arguments for the search_contacts() database function.
export function filtersToRpcArgs(filters, { limit = 50, offset = 0, now = new Date() } = {}) {
  const f = normalizeFilters(filters);
  const month = currentMonthCentral(now);
  return {
    p_q: f.q || null,
    p_tag_ids: f.tags.length ? f.tags : null,
    p_tag_mode: f.tagMode,
    p_birthday_month: f.birthdayThisMonth ? month : null,
    p_anniversary_month: f.anniversaryThisMonth ? month : null,
    p_not_contacted_months: f.notContactedMonths,
    p_closed_from: f.closedFrom || null,
    p_closed_to: f.closedTo || null,
    p_place: f.place || null,
    p_limit: limit,
    p_offset: offset,
    p_missing: f.missing.length ? f.missing : null,
  };
}

// Page numbers to show in the pager: the first and last pages, the current
// page with two on each side, and "…" for the gaps. pageWindow(6, 50) ->
// [1, "…", 4, 5, 6, 7, 8, "…", 50].
export function pageWindow(current, total) {
  if (total <= 1) return [1];
  const pages = new Set([1, total]);
  for (let p = current - 2; p <= current + 2; p++) if (p >= 1 && p <= total) pages.add(p);
  const sorted = [...pages].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] === 2) out.push(p - 1);
    else if (i > 0 && p - sorted[i - 1] > 2) out.push("…");
    out.push(p);
  });
  return out;
}

// ---------------------------------------------------------------- display

export function fullName(c) {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}

// US numbers shown as 712-555-0100: a leading +1 / 1 country code is
// dropped and an extension kept ("712-555-0100 x12"). Anything that isn't
// a 10-digit US number is shown exactly as stored.
export function formatPhone(phone) {
  const raw = String(phone || "").trim();
  if (!raw) return "";
  const [main, ext] = raw.split(/\s*(?:x|ext\.?)\s*(?=\d+$)/i);
  let digits = main.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return raw;
  const formatted = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return ext ? `${formatted} x${ext}` : formatted;
}

export function formatBirthday(c) {
  if (!c.birthday_month || !c.birthday_day) return "";
  const base = `${MONTHS[c.birthday_month - 1]} ${c.birthday_day}`;
  return c.birthday_year ? `${base}, ${c.birthday_year}` : base;
}

// "YYYY-MM-DD" -> "Jan 15, 2025", read as a plain calendar date so a
// UTC-midnight parse can't shift it a day.
export function formatDate(dateString) {
  if (!dateString || !DATE_RE.test(dateString.slice(0, 10))) return "";
  const [y, m, d] = dateString.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Birthday form value ("MM-DD" or "YYYY-MM-DD") <-> the three columns.
export function parseBirthday(value) {
  const v = String(value || "").trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year = null, month, day;
  if (m) [, year, month, day] = m.map(Number);
  else if ((m = v.match(/^(\d{1,2})[-/](\d{1,2})$/))) [, month, day] = m.map(Number);
  else return { birthday_month: null, birthday_day: null, birthday_year: null };
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { birthday_month: null, birthday_day: null, birthday_year: null };
  }
  return { birthday_month: month, birthday_day: day, birthday_year: year || null };
}

export function birthdayInputValue(c) {
  if (!c?.birthday_month || !c?.birthday_day) return "";
  const mm = String(c.birthday_month).padStart(2, "0");
  const dd = String(c.birthday_day).padStart(2, "0");
  return c.birthday_year ? `${c.birthday_year}-${mm}-${dd}` : `${mm}-${dd}`;
}

// ---------------------------------------------------------------- CSV

// RFC 4180-ish: quoted fields, doubled quotes, commas and newlines inside
// quotes, CRLF or LF line endings, a leading byte-order mark.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const s = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

// The prepared import file's columns, plus a few common alternatives
// (including Cloze's own export headers) mapped onto the same fields.
export const IMPORT_FIELDS = [
  "first_name", "last_name", "phone", "phone_2", "email", "email_2", "street", "city", "state", "zip",
  "closing_date", "anniversary_date", "birthday", "spouse_name", "kids", "tags", "interest_tags", "notes",
  "last_contacted",
];

const HEADER_ALIASES = {
  "first name": "first_name", "last name": "last_name", "mobile phone": "phone", "phone": "phone",
  "home email": "email", "email": "email", "other email": "email_2", "home street": "street",
  "home city": "city", "home state": "state", "home postal code": "zip", "zip code": "zip", "postal code": "zip",
  "closing date": "closing_date", "date closed": "closing_date", "birthday": "birthday", "spouse": "spouse_name",
  "custom spouse": "spouse_name", "children": "kids", "custom children": "kids", "notes": "notes",
  "last interaction": "last_contacted", "last contacted": "last_contacted",
};

export function mapHeader(header) {
  const h = String(header || "").trim();
  const lower = h.toLowerCase();
  if (IMPORT_FIELDS.includes(lower)) return lower;
  if (HEADER_ALIASES[lower]) return HEADER_ALIASES[lower];
  const snake = lower.replace(/\s+/g, "_");
  return IMPORT_FIELDS.includes(snake) ? snake : null;
}

// Parsed CSV -> { mapping: [{header, field}], rows: [{field: value, _row}] }.
// The first column to claim a field wins; unmapped columns are ignored.
export function csvToImportRows(text) {
  const [header = [], ...body] = parseCsv(text);
  const taken = new Set();
  const mapping = header.map((h) => {
    const field = mapHeader(h);
    if (!field || taken.has(field)) return { header: h, field: null };
    taken.add(field);
    return { header: h, field };
  });
  const rows = body.map((cells, i) => {
    const r = { _row: i + 2 };
    mapping.forEach(({ field }, col) => {
      if (field) r[field] = (cells[col] ?? "").trim();
    });
    return r;
  });
  return { mapping, rows };
}

export function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map((c) => esc(c.label)).join(","), ...rows.map((r) => columns.map((c) => esc(c.value(r))).join(","))].join("\r\n");
}

export const EXPORT_COLUMNS = [
  { label: "first_name", value: (c) => c.first_name },
  { label: "last_name", value: (c) => c.last_name },
  { label: "phone", value: (c) => c.phone },
  { label: "phone_2", value: (c) => c.phone_2 },
  { label: "email", value: (c) => c.email },
  { label: "email_2", value: (c) => c.email_2 },
  { label: "street", value: (c) => c.street },
  { label: "city", value: (c) => c.city },
  { label: "state", value: (c) => c.state },
  { label: "zip", value: (c) => c.zip },
  { label: "closing_date", value: (c) => c.closing_date },
  { label: "anniversary_date", value: (c) => c.anniversary_date },
  { label: "birthday", value: (c) => birthdayInputValue(c) },
  { label: "spouse_name", value: (c) => c.spouse_name },
  { label: "kids", value: (c) => c.kids },
  { label: "tags", value: (c) => (c.tags || []).map((t) => t.name).join("; ") },
  { label: "last_contacted", value: (c) => c.last_contacted_at },
];
