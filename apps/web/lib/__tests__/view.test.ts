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
  recentGames,
  type CommunityGame,
  scheduled,
  teamCard,
  teamLabel,
  timeLabel,
  upcomingGames,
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
  startsAt: null,
  arena: null,
});

const open = (
  id: number,
  date: string,
  home: number,
  away: number,
  where: { startsAt?: Date; arena?: string } = {},
) => ({
  id,
  date,
  status: "scheduled" as const,
  homeTeamId: home,
  awayTeamId: away,
  homeScore: null,
  awayScore: null,
  resultType: null,
  startsAt: where.startsAt ?? null,
  arena: where.arena ?? null,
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
      startsAt: null,
      arena: null,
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

describe("recentGames", () => {
  const TODAY = "2026-12-15";
  const sw = (id: number, name: string) => ({ id, name, communitySlug: "southwest" });
  const other = (id: number, name: string, communitySlug = "glenlake") => ({
    id,
    name,
    communitySlug,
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
      final(102, "2026-12-10", 10, 11, 2, 2), // Southwest against Southwest: listed once
      final(107, "2026-12-13", 11, 12, 2, 0), // same day as other ages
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
    games: [final(300, "2026-12-05", 31, 30, 2, 5), final(301, "2026-12-13", 30, 31, 3, 1)],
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

  const games = recentGames([u13t2, u13aa, u7, u9], "southwest", TODAY);
  const line = (g: CommunityGame) => [g.date, g.team.name, g.outcome, g.own, g.other, g.home];

  it("lists the last 14 days newest day first, and youngest age, then AA, then tier within a day", () => {
    expect(games.map(line)).toEqual([
      ["2026-12-15", "U13 Southwest 2 Gold", "L", 1, 3, true],
      ["2026-12-13", "U9 Southwest 1", "W", 3, 1, true],
      ["2026-12-13", "Southwest Cougars U13 AA", "L", 3, 6, false],
      ["2026-12-13", "U13 Southwest 2 Black", "W", 2, 0, true],
      ["2026-12-12", "U13 Southwest 2 Gold", null, null, null, false],
      ["2026-12-10", "U13 Southwest 2 Gold", "T", 2, 2, true],
      ["2026-12-05", "U9 Southwest 1", "W", 5, 2, false],
      ["2026-12-02", "U13 Southwest 2 Gold", "W", 4, 1, false],
    ]);
  });

  it("lists a game between two of the community's teams once, from the home side", () => {
    expect(games.filter((g) => g.id === 102)).toEqual([
      expect.objectContaining({
        team: expect.objectContaining({ id: 10 }),
        opponent: expect.objectContaining({ id: 11 }),
        home: true,
      }),
    ]);
  });

  it("gives each game its own league", () => {
    expect(games.find((g) => g.id === 200)?.league.kind).toBe("elite");
    expect(games.find((g) => g.id === 301)?.league.age).toBe("U9");
  });

  it("leaves out U7, which keeps no scores, and other communities' teams", () => {
    expect(games.some((g) => g.league.kind === "u7")).toBe(false);
    expect(games.every((g) => g.team.communitySlug === "southwest")).toBe(true);
  });

  it("works the same for any community", () => {
    expect(recentGames([u13t2, u13aa, u9], "knights", TODAY)).toEqual([
      expect.objectContaining({
        team: expect.objectContaining({ name: "Knights U13 AA" }),
        outcome: "W",
        own: 6,
        other: 3,
        home: true,
      }),
    ]);
  });
});

describe("upcomingGames", () => {
  const TODAY = "2026-12-19";
  const sw = (id: number, name: string) => ({ id, name, communitySlug: "southwest" });
  const other = (id: number, name: string, communitySlug = "glenlake") => ({
    id,
    name,
    communitySlug,
  });
  const at = (iso: string) => new Date(iso);

  const u11t2: LeagueData = {
    league: summary({ id: 1, phase: "regular", slug: "u11-tier-2-south", age: "U11" }),
    teams: [
      sw(10, "U11 Southwest 2 Gold"),
      sw(11, "U11 Southwest 2 Blue"),
      other(12, "U11 Glenlake Hawks 2 Blue"),
    ],
    games: [
      final(100, "2026-12-18", 10, 12, 4, 2), // yesterday: last two weeks
      final(101, "2026-12-19", 12, 10, 1, 4), // today, played: last two weeks
      open(102, "2026-12-19", 11, 12, {
        startsAt: at("2026-12-20T02:00:00Z"),
        arena: "Cardel Ice 1",
      }),
      open(103, "2026-12-21", 12, 10, {
        startsAt: at("2026-12-22T02:00:00Z"),
        arena: "Cardel Ice 1",
      }),
      open(104, "2026-12-22", 10, 11), // Southwest against Southwest; no time or rink yet
      open(105, "2027-01-01", 10, 12), // 14th day, today included: inside
      open(106, "2027-01-02", 10, 12), // 15th day: outside
      open(107, "2026-12-17", 10, 12), // past, never scored: not upcoming
    ],
  };
  const u7: LeagueData = {
    league: summary({
      id: 2,
      slug: "u7-senior-south",
      name: "U7 SENIOR SOUTH",
      age: "U7",
      kind: "u7",
      tier: null,
    }),
    teams: [sw(40, "U7 Southwest Cougars Sr Gold"), other(41, "U7 Knights Sr 2", "knights")],
    games: [open(400, "2026-12-21", 41, 40, { arena: "Cardel Ice 2" })],
  };
  const u11aa: LeagueData = {
    league: summary({
      id: 3,
      slug: "u11-aa",
      name: "U11 AA",
      age: "U11",
      kind: "elite",
      tier: null,
      region: null,
    }),
    teams: [sw(20, "Southwest U11 AA"), other(21, "Knights U11 AA", "knights")],
    games: [open(200, "2026-12-21", 20, 21)],
  };

  const games = upcomingGames([u11t2, u7, u11aa], "southwest", TODAY);

  it("lists the next 14 days soonest day first, and youngest age, then AA, then tier within a day", () => {
    expect(games.map((g) => [g.date, g.team.name, g.home, g.opponent.name])).toEqual([
      ["2026-12-19", "U11 Southwest 2 Blue", true, "U11 Glenlake Hawks 2 Blue"],
      ["2026-12-21", "U7 Southwest Cougars Sr Gold", false, "U7 Knights Sr 2"],
      ["2026-12-21", "Southwest U11 AA", true, "Knights U11 AA"],
      ["2026-12-21", "U11 Southwest 2 Gold", false, "U11 Glenlake Hawks 2 Blue"],
      ["2026-12-22", "U11 Southwest 2 Gold", true, "U11 Southwest 2 Blue"],
      ["2027-01-01", "U11 Southwest 2 Gold", true, "U11 Glenlake Hawks 2 Blue"],
    ]);
  });

  it("gives each game its start and rink when the schedule has them, and no score", () => {
    expect(games.find((g) => g.id === 103)).toMatchObject({
      startsAt: at("2026-12-22T02:00:00Z"),
      arena: "Cardel Ice 1",
      own: null,
      outcome: null,
    });
    expect(games.find((g) => g.id === 104)).toMatchObject({ startsAt: null, arena: null });
  });

  it("does not repeat a game of the last two weeks", () => {
    const recent = recentGames([u11t2, u7, u11aa], "southwest", TODAY).map((g) => g.id);
    expect(games.some((g) => recent.includes(g.id))).toBe(false);
  });

  it("works the same for any community", () => {
    expect(upcomingGames([u11t2, u7, u11aa], "knights", TODAY).map((g) => g.team.name)).toEqual([
      "U7 Knights Sr 2",
      "Knights U11 AA",
    ]);
  });
});

describe("timeLabel", () => {
  it("shows a start in Calgary time", () => {
    expect(timeLabel(new Date("2026-07-11T01:45:00Z"))).toBe("7:45 PM");
    expect(timeLabel(new Date("2027-04-10T14:00:00Z"))).toBe("8:00 AM");
  });
});

describe("addDays", () => {
  it("crosses months and years", () => {
    expect(addDays("2026-12-15", -13)).toBe("2026-12-02");
    expect(addDays("2027-01-05", -13)).toBe("2026-12-23");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});
