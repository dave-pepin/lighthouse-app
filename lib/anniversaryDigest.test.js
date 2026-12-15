import { describe, it, expect } from "vitest";
import {
  chicagoToday,
  digestWindow,
  anniversaryInWindow,
  anniversaryInYear,
  isEligibleForAnniversaryDigest,
  findAnniversaryDigestRecipients,
  buildAnniversaryDigestMessage,
  buildAnniversaryDigestSubject,
  isoDate,
} from "./anniversaryDigest";

// Friday, Dec 18 2026
const friday = { y: 2026, m: 12, d: 18, weekday: 5 };

describe("chicagoToday", () => {
  it("uses Chicago's date, not UTC's, late in the evening", () => {
    // 03:00 UTC Saturday is still 9pm Friday in Chicago
    expect(chicagoToday(new Date("2026-12-19T03:00:00Z"))).toEqual({ y: 2026, m: 12, d: 18, weekday: 5 });
  });
  it("is Friday 7am Chicago at 13:00 UTC in winter", () => {
    expect(chicagoToday(new Date("2026-12-18T13:00:00Z")).weekday).toBe(5);
  });
});

describe("digestWindow", () => {
  it("covers next Friday through the Thursday after", () => {
    const w = digestWindow(friday);
    expect(isoDate(w.from)).toBe("2026-12-25");
    expect(isoDate(w.to)).toBe("2026-12-31");
  });
  it("crosses into the new year", () => {
    const w = digestWindow({ y: 2026, m: 12, d: 25 });
    expect(isoDate(w.from)).toBe("2027-01-01");
    expect(isoDate(w.to)).toBe("2027-01-07");
  });
});

describe("anniversaryInWindow", () => {
  const w = digestWindow(friday);
  it("finds an anniversary exactly a week out", () => {
    expect(anniversaryInWindow("2018-12-25", w)).toEqual({ date: { y: 2026, m: 12, d: 25 }, years: 8 });
  });
  it("finds one on the last day of the window", () => {
    expect(anniversaryInWindow("2020-12-31", w).years).toBe(6);
  });
  it("skips one six days out (it was in last week's email)", () => {
    expect(anniversaryInWindow("2018-12-24", w)).toBeNull();
  });
  it("skips one two weeks out (next week's email)", () => {
    expect(anniversaryInWindow("2018-01-01", w)).toBeNull();
  });
  it("finds a January anniversary in a window that spans New Year", () => {
    const nw = digestWindow({ y: 2026, m: 12, d: 25 });
    expect(anniversaryInWindow("2021-01-03", nw)).toEqual({ date: { y: 2027, m: 1, d: 3 }, years: 6 });
  });
  it("skips a closing less than a year old", () => {
    expect(anniversaryInWindow("2026-12-28", w)).toBeNull();
  });
  it("ignores empty dates", () => {
    expect(anniversaryInWindow(null, w)).toBeNull();
    expect(anniversaryInWindow("", w)).toBeNull();
  });
  it("moves a Feb 29 anniversary to Feb 28 in a common year", () => {
    expect(anniversaryInYear("2020-02-29", 2027)).toEqual({ y: 2027, m: 2, d: 28 });
    expect(anniversaryInYear("2020-02-29", 2028)).toEqual({ y: 2028, m: 2, d: 29 });
  });
});

describe("every anniversary lands in exactly one Friday email", () => {
  it("holds across a whole year of Fridays", () => {
    const fridays = [];
    for (let t = Date.UTC(2026, 0, 2); t < Date.UTC(2027, 0, 1); t += 7 * 86400000) {
      const d = new Date(t);
      fridays.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() });
    }
    for (let t = Date.UTC(2026, 0, 9); t < Date.UTC(2027, 0, 8); t += 86400000) {
      const d = new Date(t);
      const date = `2015-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      const hits = fridays.filter((f) => anniversaryInWindow(date, digestWindow(f)));
      expect(hits.length, date).toBe(1);
    }
  });
});

describe("isEligibleForAnniversaryDigest", () => {
  const now = new Date("2026-12-18T13:00:00Z");
  it("is eligible when never sent", () => expect(isEligibleForAnniversaryDigest(null, now)).toBe(true));
  it("is not eligible an hour after a send", () =>
    expect(isEligibleForAnniversaryDigest("2026-12-18T12:00:00Z", now)).toBe(false));
  it("is eligible a week after the last send", () =>
    expect(isEligibleForAnniversaryDigest("2026-12-11T13:00:00Z", now)).toBe(true));
});

describe("findAnniversaryDigestRecipients", () => {
  const contacts = [
    { id: "c1", agent_id: "a1", first_name: "Bruce", last_name: "Brinkman", anniversary_date: "2025-12-30" },
    { id: "c2", agent_id: "a1", first_name: "Alissa", last_name: "Harlan", anniversary_date: "2017-12-26" },
    { id: "c3", agent_id: "a1", first_name: "Out", last_name: "Ofwindow", anniversary_date: "2017-06-01" },
    { id: "c4", agent_id: "a2", first_name: "Off", last_name: "Agent", anniversary_date: "2017-12-26" },
    { id: "c5", agent_id: "a3", first_name: "Recent", last_name: "Send", anniversary_date: "2017-12-26" },
  ];
  const agents = [
    { id: "a1", email: "dave@example.com", full_name: "Dave Pepin", anniversary_digest_enabled: true },
    { id: "a2", email: "off@example.com", full_name: "Off", anniversary_digest_enabled: false },
    { id: "a3", email: "r@example.com", full_name: "R", anniversary_digest_enabled: true, last_anniversary_digest_sent_at: "2026-12-18T12:30:00Z" },
    { id: "a4", email: "none@example.com", full_name: "Nobody", anniversary_digest_enabled: true },
  ];
  const { recipients, window } = findAnniversaryDigestRecipients({
    contacts,
    agents,
    today: friday,
    now: new Date("2026-12-18T13:00:00Z"),
  });

  it("emails only agents with something to send, switched on, not already sent", () => {
    expect(recipients.map((r) => r.agentId)).toEqual(["a1"]);
  });
  it("lists soonest first and leaves out other weeks", () => {
    expect(recipients[0].items.map((i) => i.contact.id)).toEqual(["c2", "c1"]);
    expect(recipients[0].items[1].years).toBe(1);
  });
  it("builds a readable email", () => {
    const msg = buildAnniversaryDigestMessage(recipients[0], window, "https://app.example.com");
    expect(buildAnniversaryDigestSubject(recipients[0])).toBe("2 home anniversaries coming up next week");
    expect(msg).toContain("Hi Dave,");
    expect(msg).toContain("Alissa Harlan, 9 years in their home");
    expect(msg).toContain("Bruce Brinkman, 1 year in their home");
    expect(msg).toContain("https://app.example.com/contacts/c2");
    expect(msg).toContain("https://app.example.com/settings");
  });
});
