import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTeamName } from "../communities.js";
import {
  AEHL_CALGARY_DIVISION,
  HockeyTechShapeError,
  hockeyTechScheduleRequest,
  hockeyTechSeasonsRequest,
  hockeyTechStandingsRequest,
  parseHockeyTechSchedule,
  parseHockeyTechSeasons,
  parseHockeyTechStandings,
  seasonDate,
  unwrapJsonp,
} from "../hockeytech.js";

const fixture = (name: string) =>
  unwrapJsonp(readFileSync(new URL(`../../fixtures/hockeytech/${name}`, import.meta.url), "utf8"));

describe("requests", () => {
  it("ask the AEHL U13 AA feed with the site's own settings", () => {
    const params = (url: string) => Object.fromEntries(new URL(url).searchParams);
    expect(params(hockeyTechSeasonsRequest().url)).toMatchObject({
      feed: "statviewfeed",
      view: "seasonsForLeague",
      league: "18",
      client_code: "hockeyalberta",
      site_id: "18",
    });
    expect(params(hockeyTechStandingsRequest(273).url)).toMatchObject({
      view: "teams",
      groupTeamsBy: "division",
      season: "273",
    });
    expect(params(hockeyTechScheduleRequest(273).url)).toMatchObject({
      view: "schedule",
      team: "-1",
      season: "273",
      month: "-1",
    });
  });
});

describe("unwrapJsonp", () => {
  it("takes the object out of its parentheses, and lets plain JSON through", () => {
    expect(unwrapJsonp('({"a":1})\n')).toEqual({ a: 1 });
    expect(unwrapJsonp('{"a":1}')).toEqual({ a: 1 });
  });
});

describe("parseHockeyTechSeasons", () => {
  it("labels each season and names its phase", () => {
    const seasons = parseHockeyTechSeasons(fixture("seasons-18.jsonp"));
    expect(seasons).toContainEqual({
      sourceId: 273,
      name: "AEHL U13AA 2026-27 Regular Season",
      label: "2026-27",
      phase: "regular",
    });
    expect(seasons.find((s) => s.sourceId === 188)).toMatchObject({
      label: "2025-26",
      phase: "regular",
    });
    expect(seasons.find((s) => s.sourceId === 289)).toMatchObject({
      label: null,
      phase: "exhibition",
    });
    expect(seasons.find((s) => s.sourceId === 235)).toMatchObject({ phase: "playoffs" });
  });

  it("throws when the shape changes", () => {
    expect(() => parseHockeyTechSeasons({ seasons: [{ id: 1 }] })).toThrow(HockeyTechShapeError);
  });
});

describe("parseHockeyTechStandings", () => {
  it("reads the Calgary division: Hockey Calgary's 11 U13 AA teams, one per association", () => {
    const lines = parseHockeyTechStandings(fixture("standings-273.jsonp"));
    const calgary = lines.filter((l) => l.division === AEHL_CALGARY_DIVISION);
    expect(calgary).toHaveLength(11);
    expect(calgary[0]).toEqual({
      division: "Calgary",
      team: { sourceId: 967, name: "Knights" },
      gp: 12,
      w: 12,
      l: 0,
      t: 0,
      otl: 0,
      pts: 24,
      gf: 86,
      ga: 28,
    });
    const communities = calgary.map((l) => parseTeamName(l.team.name).community?.slug);
    expect(new Set(communities).size).toBe(11);
    expect(communities).not.toContain(undefined);
    // A closed pool: every win is someone's loss, every goal someone's against.
    const sum = (k: "w" | "l" | "gf" | "ga") => calgary.reduce((n, l) => n + l[k], 0);
    expect(sum("w")).toBe(sum("l"));
    expect(sum("gf")).toBe(sum("ga"));
    expect(lines.some((l) => l.division === "South Division")).toBe(true);
  });

  it("drops a clinch mark from a team's name", () => {
    const lines = parseHockeyTechStandings(fixture("standings-188.jsonp"));
    expect(lines[0]).toMatchObject({ team: { name: "Springbank Rockies" }, gp: 28, w: 21 });
    expect(lines.every((l) => l.gp === l.w + l.l + l.t + l.otl)).toBe(true);
  });
});

describe("parseHockeyTechSchedule", () => {
  const games = parseHockeyTechSchedule(fixture("schedule-273.jsonp"), "2026-27");

  it("reads final and scheduled games with team ids, dates and arenas", () => {
    expect(games).toHaveLength(169);
    const nov23 = games.find(
      (g) => g.date === "2026-11-23" && g.away.name === "Springbank Rockies",
    );
    // TeamLinkt has this one too: Trails West 1, Springbank 8.
    expect(nov23).toMatchObject({
      home: { name: "Trails West Wolves" },
      homeScore: 1,
      awayScore: 8,
      status: "final",
      resultType: "regulation",
    });
    expect(nov23!.arena).toEqual(expect.any(String));
    const next = games.find((g) => g.date === "2026-12-10" && g.home.name === "Springbank Rockies");
    expect(next).toMatchObject({
      away: { name: "Bow River Bruins" },
      homeScore: null,
      awayScore: null,
      resultType: null,
      status: "scheduled",
      arena: "Springbank - Joe Phillips",
    });
    // Its status is its start, "8:00 pm MDT"; a final game has none.
    const clock = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Edmonton",
      hourCycle: "h23",
      dateStyle: "short",
      timeStyle: "short",
    });
    expect(clock.format(next!.startsAt!)).toBe("2026-12-10, 20:00");
    expect(nov23!.startsAt).toBeNull();
  });

  it("dates the autumn in the season's first year and the winter in its second", () => {
    const dates = games.map((g) => g.date).sort();
    expect(dates[0]! >= "2026-09-01").toBe(true);
    expect(dates.at(-1)! <= "2027-04-30").toBe(true);
    expect(dates.some((d) => d.startsWith("2027-02"))).toBe(true);
  });
});

describe("seasonDate", () => {
  it("checks the weekday against the year it picks", () => {
    expect(seasonDate("Sat, Oct 3", "2026-27")).toBe("2026-10-03");
    expect(seasonDate("Sun, Feb 28", "2026-27")).toBe("2027-02-28");
    expect(() => seasonDate("Fri, Oct 3", "2026-27")).toThrow(/not a Fri/);
    expect(() => seasonDate("Oct 3", "2026-27")).toThrow(/not understood/);
  });
});
