import { describe, it, expect } from "vitest";
import { weekBounds, isWeekday, groupWeek, dayLabel, buildCallDigestSubject, buildCallDigestMessage, leftThisWeek, isPaused } from "./callDigest";

// Monday Dec 21, 2026 .. Sunday Dec 27
const MON = "2026-12-21";
const WED = "2026-12-23";

describe("weekBounds / isWeekday", () => {
  it("runs Monday to Sunday", () => {
    expect(weekBounds(WED)).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekBounds(MON)).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekBounds("2026-12-27")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
  });
  it("knows business days", () => {
    expect(isWeekday(MON)).toBe(true);
    expect(isWeekday("2026-12-25")).toBe(true);
    expect(isWeekday("2026-12-26")).toBe(false);
    expect(isWeekday("2026-12-27")).toBe(false);
  });
  it("labels days", () => {
    expect(dayLabel(WED, WED)).toBe("Today");
    expect(dayLabel("2026-12-24", WED)).toBe("Tomorrow");
    expect(dayLabel("2026-12-25", WED)).toBe("Friday, Dec 25");
  });
});

const row = (id, first, due, extra = {}) => ({
  contact_id: id,
  first_name: first,
  last_name: "Test",
  phone: "+1 712-555-0100",
  every_days: 30,
  rhythm_from: "sphere",
  last_contacted_at: null,
  scheduled_on: due,
  due_on: due < WED ? WED : due,
  ...extra,
});

describe("groupWeek", () => {
  const schedule = [
    row("a", "Ann", WED),
    row("b", "Bob", "2026-12-15"), // overdue, rolled to today
    row("c", "Cal", "2026-12-24"),
    row("d", "Dee", "2026-12-26"),
    row("e", "Eve", "2026-12-28"), // next week
    row("f", "Fay", "2027-01-21", { last_contacted_at: "2026-12-22" }), // called this week
    row("g", "Gus", "2027-01-18", { last_contacted_at: "2026-12-19" }), // called last week
  ];
  const week = groupWeek(schedule, WED);

  it("puts overdue first in today's list", () => {
    expect(week.today.map((r) => r.first_name)).toEqual(["Bob", "Ann"]);
  });
  it("lists the rest of this week by day, not next week", () => {
    expect(week.days.map((d) => [d.date, d.rows.map((r) => r.first_name)])).toEqual([
      ["2026-12-24", ["Cal"]],
      ["2026-12-26", ["Dee"]],
    ]);
  });
  it("counts who was checked off since Monday", () => {
    expect(week.done.map((r) => r.first_name)).toEqual(["Fay"]);
  });
});

describe("the email", () => {
  const schedule = [row("a", "Ann", WED), row("b", "Bob", "2026-12-15"), row("c", "Cal", "2026-12-24"), row("d", "Dee", "2026-12-25")];

  it("on Monday lists the whole week", () => {
    const monSchedule = schedule.map((r) => ({ ...r, due_on: r.scheduled_on < MON ? MON : r.scheduled_on }));
    const week = groupWeek(monSchedule, MON);
    expect(leftThisWeek(week).map((r) => r.first_name)).toEqual(["Bob", "Ann", "Cal", "Dee"]);
    expect(buildCallDigestSubject(week, MON)).toBe("4 calls to make this week");
    const msg = buildCallDigestMessage({ fullName: "Dave Pepin", week, today: MON, origin: "https://app.example.com" });
    expect(msg).toContain("Here's everyone to call this week (4):");
  });

  it("later in the week lists only who's left, with phone, rhythm, overdue days and links", () => {
    // Ann was checked off on Tuesday: her next call is next month
    const left = schedule.map((r) => (r.contact_id === "a" ? { ...r, last_contacted_at: "2026-12-22", scheduled_on: "2027-01-21", due_on: "2027-01-21" } : r));
    const week = groupWeek(left, WED);
    expect(buildCallDigestSubject(week, WED)).toBe("3 calls left this week");
    const msg = buildCallDigestMessage({ fullName: "Dave Pepin", week, today: WED, origin: "https://app.example.com" });
    expect(msg).toContain("Good morning Dave,");
    expect(msg).toContain("Still to call this week (3):");
    expect(msg).toContain("Overdue and due today (1):");
    expect(msg).toContain("Bob Test, 712-555-0100");
    expect(msg).toContain("Every month (sphere), 8 days overdue");
    expect(msg).toContain("Tomorrow (1):");
    expect(msg).toContain("https://app.example.com/contacts/c");
    expect(msg).toContain("Checked off so far this week: 1 (Ann Test)");
    expect(msg).not.toContain("https://app.example.com/contacts/a\n");
  });

  it("says when everyone's done", () => {
    const week = groupWeek([], WED);
    expect(buildCallDigestSubject(week, WED)).toBe("No calls left this week");
  });
});

describe("isPaused", () => {
  it("pauses through the given date, inclusive", () => {
    expect(isPaused("2026-12-31", WED)).toBe(true);
    expect(isPaused(WED, WED)).toBe(true);
    expect(isPaused("2026-12-22", WED)).toBe(false);
    expect(isPaused(null, WED)).toBe(false);
  });
});
