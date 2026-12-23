import { describe, it, expect } from "vitest";
import { rhythmLabel, daysOverdue, buildCallsCalendar, todayCentral } from "./callRhythm";

describe("rhythmLabel", () => {
  it("names the usual choices", () => {
    expect(rhythmLabel(30)).toBe("Every month");
    expect(rhythmLabel(14)).toBe("Every 2 weeks");
    expect(rhythmLabel(0)).toBe("No reminders");
    expect(rhythmLabel(10)).toBe("Every 10 days");
    expect(rhythmLabel(null)).toBe("");
  });
});

describe("todayCentral", () => {
  it("uses Chicago's date late in the evening", () => {
    expect(todayCentral(new Date("2026-12-18T03:00:00Z"))).toBe("2026-12-17");
  });
});

describe("daysOverdue", () => {
  it("counts from the day the call was scheduled", () => {
    expect(daysOverdue({ scheduled_on: "2026-12-01" }, "2026-12-17")).toBe(16);
    expect(daysOverdue({ scheduled_on: "2026-12-17" }, "2026-12-17")).toBe(0);
    expect(daysOverdue({ scheduled_on: "2026-12-24" }, "2026-12-17")).toBe(0);
    expect(daysOverdue({}, "2026-12-17")).toBe(0);
  });
});

describe("buildCallsCalendar", () => {
  const schedule = [
    { contact_id: "c1", first_name: "Sarah", last_name: "Jensen", phone: "+1 712-555-0100", every_days: 30, rhythm_from: "sphere", last_contacted_at: "2026-11-01", scheduled_on: "2026-12-01", due_on: "2026-12-17" },
    { contact_id: "c2", first_name: "Bruce", last_name: "Brinkman", phone: null, every_days: 14, rhythm_from: "warm", last_contacted_at: "2026-12-10", due_on: "2026-12-24" },
    { contact_id: "c3", first_name: "Al", last_name: "Adams", phone: "7125550111", every_days: 91, rhythm_from: "past client", last_contacted_at: null, scheduled_on: "2026-12-17", due_on: "2026-12-17" },
    { contact_id: "c4", first_name: "Far", last_name: "Future", phone: null, every_days: 365, rhythm_from: null, last_contacted_at: "2026-12-01", due_on: "2027-12-01" },
  ];
  const ics = buildCallsCalendar(schedule, {
    today: "2026-12-17",
    origin: "https://app.example.com",
    agentName: "Dave Pepin",
    now: new Date("2026-12-17T15:00:00Z"),
  });
  const unfolded = ics.replace(/\r\n /g, "");

  it("is a valid calendar with CRLF line endings", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
  it("has one all-day summary per day, only inside the window", () => {
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20261217");
    expect(unfolded).toContain("DTEND;VALUE=DATE:20261218");
    expect(unfolded).toContain("SUMMARY:Calls due: 2");
    expect(unfolded).toContain("SUMMARY:Calls due: 1");
    expect(unfolded).not.toContain("Future");
  });
  it("lists names, phones, rhythm, overdue days and links", () => {
    expect(unfolded).toContain("Sarah Jensen - 712-555-0100");
    expect(unfolded).toContain("Every month (sphere)\\, 16 days overdue");
    expect(unfolded).toContain("Al Adams - 712-555-0111");
    expect(unfolded).toContain("https://app.example.com/contacts/c1");
    expect(unfolded).toContain("X-WR-CALNAME:Lighthouse calls (Dave Pepin)");
  });
  it("keeps the same UID for a day so updates replace the old event", () => {
    expect(unfolded).toContain("UID:lighthouse-calls-20261217@lighthouse");
  });
});

import { rhythmText, toWeekday, quickCallDates } from "./callRhythm";
describe("scheduled follow-ups", () => {
  it("labels a picked date and otherwise the rhythm", () => {
    expect(rhythmText({ booked: true, every_days: 30, rhythm_from: "sphere" })).toBe("Follow-up you scheduled");
    expect(rhythmText({ booked: false, every_days: 30, rhythm_from: "sphere" })).toBe("Every month (sphere)");
  });
  it("moves weekend picks to Monday", () => {
    expect(toWeekday("2026-12-26")).toBe("2026-12-28");
    expect(toWeekday("2026-12-27")).toBe("2026-12-28");
    expect(toWeekday("2026-12-24")).toBe("2026-12-24");
  });
  it("offers weekday quick picks", () => {
    const q = quickCallDates("2026-12-23");
    expect(q.map((x) => x.date)).toEqual(["2026-12-24", "2026-12-30", "2027-01-06", "2027-01-22"]);
  });
});
