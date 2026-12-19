import { describe, expect, it } from "vitest";
import { calgaryInstant, parseClockTime } from "../time.js";

/** The wall clock in Calgary at `at`, by the runtime's own time zone data. */
const calgary = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Edmonton",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);

describe("calgaryInstant", () => {
  it("puts a summer wall-clock time at UTC-6", () => {
    expect(calgaryInstant("2026-07-10", 19, 45).toISOString()).toBe("2026-07-11T01:45:00.000Z");
  });

  it("gives back the same wall clock in any season, across midnight UTC", () => {
    for (const [date, h, m] of [
      ["2026-12-20", 19, 45],
      ["2027-01-15", 7, 0],
      ["2027-03-14", 12, 30],
      ["2026-11-01", 23, 59],
    ] as const) {
      const at = calgaryInstant(date, h, m);
      expect(calgary(at)).toBe(
        `${date}, ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
      );
    }
  });
});

describe("parseClockTime", () => {
  it("reads TeamLinkt's and HockeyTech's start times", () => {
    expect(calgary(parseClockTime("2026-12-20", "7:45 PM")!)).toBe("2026-12-20, 19:45");
    expect(calgary(parseClockTime("2026-12-20", "10:30 AM")!)).toBe("2026-12-20, 10:30");
    expect(calgary(parseClockTime("2026-12-10", "8:00 pm MDT")!)).toBe("2026-12-10, 20:00");
    expect(calgary(parseClockTime("2026-12-10", "12:15 pm")!)).toBe("2026-12-10, 12:15");
    expect(calgary(parseClockTime("2026-12-10", "12:05 AM")!)).toBe("2026-12-10, 00:05");
  });

  it("is null for anything that is not a clock time", () => {
    expect(parseClockTime("2026-12-20", "TBD")).toBeNull();
    expect(parseClockTime("2026-12-20", "")).toBeNull();
    expect(parseClockTime("2026-12-20", null)).toBeNull();
    expect(parseClockTime("2026-12-20", "13:00 PM")).toBeNull();
    expect(parseClockTime("2026-12-20", "Final")).toBeNull();
  });
});
