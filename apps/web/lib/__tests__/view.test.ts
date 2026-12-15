import type { LeagueData, LeagueSummary } from "@hockey/db";
import { describe, expect, it } from "vitest";
import {
  addDays,
  compareLeagues,
  dateLabel,
  groupBy,
  leagueLabel,
  leagueTable,
  calgaryToday,
  ordinal,
  recentByTeam,
  scheduled,
  teamCard,
  teamLabel,
} from "../view.js";

const summary = (over: Partial<LeagueSummary> = {}): LeagueSummary => ({
  id: 1,
  phase: "seeding",
  phaseName: "2026-2027 Seeding",
  slug: "u13-tier-2-south",
  name: "U13 TIER 2 SOUTH",
  age: "U13",
  kind: "tier",
  tier: 2,
  region: "south",
  teams: 3,
  games: 3,
  finals: 2,
  lastPlayed: "2026-10-25",
  ...over,
});

const knights = { id: 1, name: "U13 Knights 2 White", communitySlug: "knights" };
const glenlake = { id: 2, name: "U13 Glenlake Hawks 2 Blue", communitySlug: "glenlake" };
const southwest = { id: 3, name: "U13 Southwest 2 Gold", communitySlug: "southwest" };

const final = (id: number, date: string, home: number, away: number, hs: number, as: number) => ({
  id,
  date,
  status: "final" as const,
  homeTeamId: home,
  awayTeamId: away,
  homeScore: hs,
  awayScore: as,
  resultType: "regulation",
});

const data: LeagueData = {
  league: summary(),
  teams: [glenlake, knights, southwest],
  games: [
    final(1, "2026-10-18", 1, 2, 3, 1), // Knights beat Glenlake
    final(2, "2026-10-25", 2, 3, 2, 2), // Glenlake tie Southwest
    {
      id: 3,
      date: "2026-11-01",
      status: "scheduled",
      homeTeamId: 3,
      awayTeamId: 2,
      homeScore: null,
      awayScore: null,
      resultType: null,
    },
  ],
};

describe("leagueTable", () => {
  it("ranks every team from final games only", () => {
    expect(leagueTable(data).map((r) => [r.rank, r.team.name, r.gp, r.pts])).toEqual([
      [1, "U13 Knights 2 White", 1, 2],
      [2, "U13 Southwest 2 Gold", 1, 1],
      [3, "U13 Glenlake Hawks 2 Blue", 2, 1],
    ]);
  });
});

describe("teamCard", () => {
  it("gives rank, latest results first, and the next game", () => {
    const card = teamCard(data, leagueTable(data), glenlake.id, "2026-10-31")!;
    expect(card.row.rank).toBe(3);
    expect(card.of).toBe(3);
    expect(
      card.results.map((r) => [r.date, r.outcome, r.own, r.other, r.opponent.name, r.home]),
    ).toEqual([
      ["2026-10-25", "T", 2, 2, "U13 Southwest 2 Gold", true],
      ["2026-10-18", "L", 1, 3, "U13 Knights 2 White", false],
    ]);
    expect(card.next).toEqual({ date: "2026-11-01", opponent: southwest, home: false });
  });

  it("is null for a team not in the league", () => {
    expect(teamCard(data, leagueTable(data), 99, "2026-10-31")).toBeNull();
  });

  it("never calls a past game without a score the next one", () => {
    expect(teamCard(data, leagueTable(data), glenlake.id, "2026-11-02")!.next).toBeNull();
    expect(teamCard(data, leagueTable(data), glenlake.id, "2026-11-01")!.next?.date).toBe(
      "2026-11-01",
    );
  });
});

describe("scheduled", () => {
  it("splits open games at today", () => {
    expect(scheduled(data.games, "2026-11-01").upcoming.map((g) => g.id)).toEqual([3]);
    expect(scheduled(data.games, "2026-11-02")).toMatchObject({
      upcoming: [],
      noScore: [{ id: 3 }],
    });
  });

  it("knows Calgary's date across midnight UTC", () => {
    // 2026-11-01 05:30 UTC is still Oct 31 in Calgary (UTC-6).
    expect(calgaryToday(new Date("2026-11-01T05:30:00Z"))).toBe("2026-10-31");
  });
});

describe("labels", () => {
  it.each([
    ["U13 TIER 2 SOUTH", "U13 Tier 2 South"],
    ["U15 TIER 1 NBC", "U15 Tier 1 NBC"],
    ["U9 FLAMES WCHL", "U9 Flames WCHL"],
    ["U21 Junior C", "U21 Junior C"],
    ["U7 SENIOR WEST", "U7 Senior West"],
  ])("leagueLabel(%s)", (name, label) => {
    expect(leagueLabel(name)).toBe(label);
  });

  it("drops a matching age prefix from team names", () => {
    expect(teamLabel("U13 Knights 2 White", "U13")).toBe("Knights 2 White");
    expect(teamLabel("Glenlake Hawks Junior C", "U21")).toBe("Glenlake Hawks Junior C");
  });

  it("formats calendar dates without shifting them", () => {
    expect(dateLabel("2026-10-31")).toBe("Sat Oct 31");
    expect(dateLabel("2027-01-01")).toBe("Fri Jan 1");
  });

  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "101st",
      "111th",
    ]);
  });
});

describe("compareLeagues", () => {
  it("puts the latest phase first, then age, tier and region", () => {
    const leagues = [
      summary({ slug: "a", phase: "seeding", age: "U13", tier: 2, region: "south" }),
      summary({ slug: "b", phase: "seeding", age: "U9", tier: 1, region: "south" }),
      summary({ slug: "c", phase: "seeding", age: "U13", tier: 1, region: "south" }),
      summary({
        slug: "d",
        phase: "regular",
        age: "U21",
        kind: "junior",
        tier: null,
        region: null,
      }),
      summary({ slug: "e", phase: "seeding", age: "U13", tier: 1, region: "north" }),
      summary({
        slug: "f",
        phase: "seeding",
        age: "U13",
        kind: "flames",
        tier: null,
        region: null,
      }),
    ];
    expect(leagues.sort(compareLeagues).map((l) => l.slug)).toEqual(["d", "b", "e", "c", "a", "f"]);
  });

  it("groups in order", () => {
    expect(groupBy([1, 2, 3, 4, 5], (n) => n % 2)).toEqual([
      [1, [1, 3, 5]],
      [0, [2, 4]],
    ]);
  });
});

describe("recentByTeam", () => {
  const TODAY = "2026-12-15";
  const sw = (id: number, name: string) => ({ id, name, communitySlug: "southwest" });
  const other = (id: number, name: string, communitySlug = "glenlake") => ({
    id,
    name,
    communitySlug,
  });
  const open = (id: number, date: string, home: number, away: number) => ({
    id,
    date,
    status: "scheduled" as const,
    homeTeamId: home,
    awayTeamId: away,
    homeScore: null,
    awayScore: null,
    resultType: null,
  });

  const u13t2: LeagueData = {
    league: summary({ id: 1, phase: "regular" }),
    teams: [
      sw(10, "U13 Southwest 2 Gold"),
      sw(11, "U13 Southwest 2 Black"),
      other(12, "U13 Glenlake Hawks 2 Blue"),
    ],
    games: [
      final(100, "2026-12-01", 10, 12, 9, 0), // 15 days back: outside
      final(101, "2026-12-02", 12, 10, 1, 4), // 14 days back, today included: inside
      final(102, "2026-12-10", 10, 11, 2, 2), // Southwest against Southwest: both teams
      open(103, "2026-12-12", 12, 10), // past, never scored
      final(104, "2026-12-15", 10, 12, 1, 3), // today, played
      open(105, "2026-12-15", 11, 12), // today, not played yet
      open(106, "2026-12-20", 10, 12), // to come
    ],
  };
  const u13aa: LeagueData = {
    league: summary({
      id: 2,
      phase: "other",
      slug: "u13-aa",
      name: "U13 AA",
      kind: "elite",
      tier: null,
      region: null,
    }),
    teams: [sw(20, "Southwest Cougars U13 AA"), other(21, "Knights U13 AA", "knights")],
    games: [final(200, "2026-12-13", 21, 20, 6, 3)],
  };
  const u9: LeagueData = {
    league: summary({ id: 3, slug: "u9-tier-1", name: "U9 TIER 1 SOUTH", age: "U9", tier: 1 }),
    teams: [sw(30, "U9 Southwest 1"), other(31, "U9 Glenlake Hawks 1")],
    games: [final(300, "2026-12-05", 31, 30, 2, 5)],
  };
  const u7: LeagueData = {
    league: summary({
      id: 4,
      slug: "u7-junior-south",
      name: "U7 JUNIOR SOUTH",
      age: "U7",
      kind: "u7",
      tier: null,
    }),
    teams: [sw(40, "U7 Southwest 1"), other(41, "U7 Glenlake Hawks 1")],
    games: [open(400, "2026-12-06", 40, 41)],
  };

  const teams = recentByTeam([u13t2, u13aa, u7, u9], "southwest", TODAY);

  it("lists the community's teams youngest first, then AA, then by tier and name", () => {
    expect(teams.map((t) => t.team.name)).toEqual([
      "U9 Southwest 1",
      "Southwest Cougars U13 AA",
      "U13 Southwest 2 Black",
      "U13 Southwest 2 Gold",
    ]);
  });

  it("keeps the last 14 days, today included, newest first, with past games that never got a score", () => {
    const gold = teams.find((t) => t.team.id === 10)!;
    expect(gold.games.map((g) => [g.date, g.outcome, g.own, g.other, g.home])).toEqual([
      ["2026-12-15", "L", 1, 3, true],
      ["2026-12-12", null, null, null, false],
      ["2026-12-10", "T", 2, 2, true],
      ["2026-12-02", "W", 4, 1, false],
    ]);
  });

  it("gives a game between two of the community's teams to both", () => {
    const black = teams.find((t) => t.team.id === 11)!;
    expect(black.games).toEqual([
      expect.objectContaining({
        id: 102,
        home: false,
        outcome: "T",
        opponent: expect.objectContaining({ id: 10 }),
      }),
    ]);
  });

  it("leaves out U7, which keeps no scores, and other communities' teams", () => {
    expect(teams.some((t) => t.league.kind === "u7")).toBe(false);
    expect(teams.every((t) => t.team.communitySlug === "southwest")).toBe(true);
  });

  it("works the same for any community", () => {
    expect(recentByTeam([u13t2, u13aa, u9], "knights", TODAY)).toEqual([
      expect.objectContaining({
        team: expect.objectContaining({ name: "Knights U13 AA" }),
        games: [expect.objectContaining({ outcome: "W", own: 6, other: 3, home: true })],
      }),
    ]);
  });
});

describe("addDays", () => {
  it("crosses months and years", () => {
    expect(addDays("2026-12-15", -13)).toBe("2026-12-02");
    expect(addDays("2027-01-05", -13)).toBe("2026-12-23");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});
