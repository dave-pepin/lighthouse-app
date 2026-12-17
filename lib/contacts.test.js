import { describe, it, expect } from "vitest";
import {
  normalizeFilters,
  filtersToParams,
  filtersToRpcArgs,
  hasAnyFilter,
  parseCsv,
  csvToImportRows,
  toCsv,
  parseBirthday,
  birthdayInputValue,
  formatBirthday,
  formatDate,
  currentMonthCentral,
  formatPhone,
  pageWindow,
} from "./contacts";

describe("filters", () => {
  it("round-trips through URL params", () => {
    const f = {
      q: "chiefs",
      tags: ["t1", "t2"],
      tagMode: "all",
      birthdayThisMonth: true,
      anniversaryThisMonth: false,
      notContactedMonths: 6,
      closedFrom: "2020-01-01",
      closedTo: "",
      place: "Sioux City",
      missing: ["email", "address"],
    };
    const back = normalizeFilters(new URLSearchParams(filtersToParams(f).toString()));
    expect(back).toEqual({ ...f, closedTo: "" });
  });
  it("drops junk values", () => {
    const f = normalizeFilters({ notContactedMonths: "7", closedFrom: "yesterday", tagMode: "most" });
    expect(f.notContactedMonths).toBeNull();
    expect(f.closedFrom).toBe("");
    expect(f.tagMode).toBe("any");
  });
  it("knows when nothing is set", () => {
    expect(hasAnyFilter({})).toBe(false);
    expect(hasAnyFilter({ q: "  " })).toBe(false);
    expect(hasAnyFilter({ birthdayThisMonth: true })).toBe(true);
  });
  it("turns 'this month' into Chicago's month", () => {
    // 2am UTC on Jan 1 is still Dec 31 in Chicago
    const now = new Date("2027-01-01T02:00:00Z");
    expect(currentMonthCentral(now)).toBe(12);
    const args = filtersToRpcArgs({ anniversaryThisMonth: true }, { now });
    expect(args.p_anniversary_month).toBe(12);
    expect(args.p_birthday_month).toBeNull();
    expect(args.p_tag_ids).toBeNull();
  });
});

describe("parseCsv", () => {
  it("handles quotes, commas and newlines inside fields, CRLF and a BOM", () => {
    const text = '﻿a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n,,\r\n1,2,3';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line1\nline2"],
      ["1", "2", "3"],
    ]);
  });
});

describe("csvToImportRows", () => {
  it("maps the prepared file's columns and keeps row numbers", () => {
    const { mapping, rows } = csvToImportRows("first_name,last_name,email,cloze_id\nBruce,Brinkman,b@x.com,123\n");
    expect(mapping.map((m) => m.field)).toEqual(["first_name", "last_name", "email", null]);
    expect(rows).toEqual([{ _row: 2, first_name: "Bruce", last_name: "Brinkman", email: "b@x.com" }]);
  });
  it("understands Cloze's own headers", () => {
    const { mapping } = csvToImportRows("First Name,Last Name,Mobile Phone,Home Email\n");
    expect(mapping.map((m) => m.field)).toEqual(["first_name", "last_name", "phone", "email"]);
  });
});

describe("toCsv", () => {
  it("quotes only what needs it", () => {
    const csv = toCsv([{ a: "plain", b: 'has "quote", comma' }], [
      { label: "a", value: (r) => r.a },
      { label: "b", value: (r) => r.b },
    ]);
    expect(csv).toBe('a,b\r\nplain,"has ""quote"", comma"');
  });
});

describe("birthdays", () => {
  it("parses with or without a year", () => {
    expect(parseBirthday("08-02")).toEqual({ birthday_month: 8, birthday_day: 2, birthday_year: null });
    expect(parseBirthday("1986-09-01")).toEqual({ birthday_month: 9, birthday_day: 1, birthday_year: 1986 });
    expect(parseBirthday("13-40").birthday_month).toBeNull();
    expect(parseBirthday("").birthday_month).toBeNull();
  });
  it("formats and round-trips", () => {
    const c = { birthday_month: 8, birthday_day: 2, birthday_year: null };
    expect(formatBirthday(c)).toBe("August 2");
    expect(birthdayInputValue(c)).toBe("08-02");
    expect(formatBirthday({ ...c, birthday_year: 1980 })).toBe("August 2, 1980");
  });
});

describe("formatDate", () => {
  it("reads a date-only string without shifting a day", () => {
    expect(formatDate("2025-01-01")).toBe("Jan 1, 2025");
    expect(formatDate("")).toBe("");
  });
});

describe("formatPhone", () => {
  it("drops the +1 and shows US numbers one way", () => {
    expect(formatPhone("+1 712-613-8309")).toBe("712-613-8309");
    expect(formatPhone("(712) 613-8309")).toBe("712-613-8309");
    expect(formatPhone("17126138309")).toBe("712-613-8309");
    expect(formatPhone("+1 712-613-8309 x123")).toBe("712-613-8309 x123");
  });
  it("leaves anything else as it was", () => {
    expect(formatPhone("613-8309")).toBe("613-8309");
    expect(formatPhone("+44 20 7946 0958")).toBe("+44 20 7946 0958");
    expect(formatPhone("")).toBe("");
  });
});

describe("pageWindow", () => {
  it("shows the ends, the neighbours and gaps", () => {
    expect(pageWindow(6, 50)).toEqual([1, "…", 4, 5, 6, 7, 8, "…", 50]);
    expect(pageWindow(1, 50)).toEqual([1, 2, 3, "…", 50]);
    expect(pageWindow(50, 50)).toEqual([1, "…", 48, 49, 50]);
  });
  it("fills a one-page gap instead of showing …", () => {
    expect(pageWindow(4, 50)).toEqual([1, 2, 3, 4, 5, 6, "…", 50]);
  });
  it("lists every page when there are few", () => {
    expect(pageWindow(2, 4)).toEqual([1, 2, 3, 4]);
    expect(pageWindow(1, 1)).toEqual([1]);
  });
});

describe("missing filters", () => {
  it("keeps only known keys and passes them to the search", () => {
    const f = normalizeFilters(new URLSearchParams("missing=email,bogus,address"));
    expect(f.missing).toEqual(["email", "address"]);
    expect(filtersToRpcArgs(f).p_missing).toEqual(["email", "address"]);
    expect(filtersToRpcArgs({}).p_missing).toBeNull();
    expect(hasAnyFilter({ missing: ["phone"] })).toBe(true);
  });
});
