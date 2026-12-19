import { readFileSync } from "node:fs";
import { getDb, schema, upsertLeague, upsertPhase } from "@hockey/db";
import { closeDb, setUpTestDatabase, truncateAll } from "@hockey/db/testing";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { collect, scheduleBetween, scoresBetween, seasonLabelFor } from "../collect.js";
import { type HttpRequest, type Transport, createClient } from "../http.js";

beforeAll(() => setUpTestDatabase("hockey_test_collector"));
beforeEach(truncateAll);
afterAll(closeDb);

const FIXTURES = new URL("../../../../packages/sources/fixtures/", import.meta.url);
const fixture = (path: string) => readFileSync(new URL(path, FIXTURES), "utf8");

const SEEDING = 61563;
const U13_T2_SOUTH = 332824;
const TODAY = "2026-10-31";
/** No pacing in tests, not even the AEHL's 10 seconds. */
const FAST = { gapMs: 0, sourceGapMs: {} };

/**
 * TeamLinkt and Hockey Calgary as captured on 2026-10-31: the real seasons,
 * divisions and league index, real scores and standings for U13 Tier 2 South,
 * and empty ones for every other league, and an empty schedule ahead for
 * all of them. The AEHL U13 AA feed as captured on 2026-12-08.
 */
const captured: Transport = async (req) => {
  const ok = (text: string) => ({ status: 200, text });
  const body = (req.body ?? {}) as { season_id?: number; division_id?: number };
  const path = new URL(req.url).pathname;

  if (req.source === "hockeycalgary") return ok(fixture("hockeycalgary/community-council.html"));
  if (req.source === "hockeytech") {
    const view = new URL(req.url).searchParams.get("view");
    if (view === "seasonsForLeague") return ok(fixture("hockeytech/seasons-18.jsonp"));
    if (view === "teams") return ok(fixture("hockeytech/standings-273.jsonp"));
    if (view === "schedule") return ok(fixture("hockeytech/schedule-273.jsonp"));
    return { status: 404, text: "not found" };
  }
  if (path.endsWith("/seasons")) return ok(fixture("teamlinkt/seasons.json"));
  if (path.endsWith("/divisions")) {
    return ok(
      req.url.endsWith(`season_id=${SEEDING}`) ? fixture("teamlinkt/divisions-61563.json") : "[]",
    );
  }
  const ours = body.season_id === SEEDING && body.division_id === U13_T2_SOUTH;
  if (path.endsWith("/standings")) {
    return ok(
      ours
        ? fixture("teamlinkt/standings-61563-332824.json")
        : JSON.stringify({ columns: [], teams: [], divisionId: body.division_id }),
    );
  }
  if (path.endsWith("/roster")) {
    // Rosters for the anonymised capture's players, numbered in order.
    const players = (
      JSON.parse(fixture("teamlinkt/statistics-61563-332824-pts.json")) as {
        players: { name: string; teamId: number }[];
      }
    ).players;
    const teamIds = [...new Set(players.map((p) => p.teamId))];
    const teams = teamIds.map((id) => ({
      id,
      players: players
        .filter((p) => p.teamId === id)
        .map((p, i) => ({ name: p.name, jerseyNumber: String(i + 2) })),
    }));
    return ok(JSON.stringify({ teams, divisionId: null }));
  }
  if (path.endsWith("/statistics")) {
    // Statistic ids as TeamLinkt numbers them, and one page of players: the
    // anonymised U13 Tier 2 South capture for seeding, nothing elsewhere.
    const statistics = [
      { id: 11220789, abbreviation: "GP" },
      { id: 11220792, abbreviation: "G" },
      { id: 11220793, abbreviation: "A" },
      { id: 11220800, abbreviation: "PTS" },
      { id: 11220790, abbreviation: "PIM" },
      { id: 11220804, abbreviation: "W" },
      { id: 11220805, abbreviation: "L" },
      { id: 11220806, abbreviation: "T" },
      { id: 11220811, abbreviation: "SO" },
      { id: 11220808, abbreviation: "GA" },
    ];
    const statBody = body as { season_id?: number; statistic_abbreviation?: string };
    const players =
      statBody.season_id === SEEDING && statBody.statistic_abbreviation === "PTS"
        ? (
            JSON.parse(fixture("teamlinkt/statistics-61563-332824-pts.json")) as {
              players: unknown[];
            }
          ).players
        : [];
    return ok(JSON.stringify({ statistics, players, page: 1, total: players.length }));
  }
  if (path.endsWith("/scores")) {
    return ok(
      ours
        ? fixture("teamlinkt/scores-61563-332824.json")
        : JSON.stringify({ games: [], divisionId: body.division_id }),
    );
  }
  if (path.endsWith("/schedule")) {
    return ok(JSON.stringify({ games: [], groupInstanceId: body.division_id, nextCursor: null }));
  }
  return { status: 404, text: "not found" };
};

/** A schedule game as TeamLinkt's schedule endpoint gives it. */
const slot = (
  id: number,
  date: string,
  startTime: string,
  location: string,
  home = { id: 948274, name: "U13 Knights 2 White" },
  away = { id: 945190, name: "U13 Glenlake Hawks 2 Blue" },
) => ({
  id,
  date,
  homeTeam: home.name,
  homeTeamId: home.id,
  awayTeam: away.name,
  awayTeamId: away.id,
  location,
  startTime,
  startTbd: false,
  groupInstanceId: U13_T2_SOUTH,
  isGame: true,
});

describe("createClient", () => {
  it("spaces one source's requests by its own gap, and leaves the others alone", async () => {
    const db = getDb();
    const at: Record<string, number[]> = { teamlinkt: [], hockeytech: [] };
    const stamp: Transport = async (req) => {
      at[req.source]!.push(Date.now());
      return { status: 200, text: "[]" };
    };
    const client = createClient(db, stamp, { gapMs: 0, sourceGapMs: { hockeytech: 150 } });
    const get = (source: "teamlinkt" | "hockeytech") =>
      client.request({ source, method: "GET", url: `https://example.test/${source}` }, () => ({
        value: null,
        records: 0,
      }));
    await get("hockeytech");
    await get("teamlinkt");
    await get("hockeytech");

    expect(at.hockeytech![1]! - at.hockeytech![0]!).toBeGreaterThanOrEqual(145);
    expect(at.teamlinkt![0]! - at.hockeytech![0]!).toBeLessThan(100);
  });
});

describe("seasonLabelFor", () => {
  it("rolls over in September", () => {
    expect(seasonLabelFor("2026-08-31")).toBe("2025-26");
    expect(seasonLabelFor("2026-09-01")).toBe("2026-27");
    expect(seasonLabelFor("2027-02-21")).toBe("2026-27");
    expect(seasonLabelFor("2099-12-01")).toBe("2099-00");
  });
});

describe("collect", () => {
  it("loads every Community Council league of the season", async () => {
    const db = getDb();
    const summary = await collect(db, createClient(db, captured, FAST), { today: TODAY });

    expect(summary).toMatchObject({
      season: "2026-27",
      // The regular season has started in TeamLinkt's calendar but has no divisions yet.
      // The two "other" seasons are read for AA only, and have none here.
      phases: expect.arrayContaining([
        "2026-2027 Regular Season",
        "2026-2027 Seeding",
        "2026-2027 Season",
        "2026-2027 TeamLinkt",
        "AEHL U13AA 2026-27 Regular Season",
      ]),
      // 59 Community Council leagues, less U11 AA, empty in seeding and so
      // skipped; and U13 AA from the AEHL: 11 teams, 165 games.
      leagues: 59,
      teams: 12 + 11,
      gamesChanged: 25 + 165,
      errors: [],
      unmatchedTeams: [],
    });

    const [{ n: leagues }] = (await db.select({ n: count() }).from(schema.leagues)) as [
      { n: number },
    ];
    expect(leagues).toBe(59);
    const [league] = await db
      .select()
      .from(schema.leagues)
      .where(eq(schema.leagues.slug, "u13-tier-2-south"));
    expect(league).toMatchObject({
      kind: "tier",
      tier: 2,
      region: "south",
      stream: "community-council",
    });
    expect(
      await db.select().from(schema.leagueTeams).where(eq(schema.leagueTeams.leagueId, league!.id)),
    ).toHaveLength(12);
    expect(await db.select().from(schema.games)).toHaveLength(25 + 165);

    const glenlake = await db
      .select()
      .from(schema.teams)
      .where(eq(schema.teams.communitySlug, "glenlake"));
    expect(glenlake.map((t) => t.name).sort()).toEqual([
      "Glenlake Hawks U13 AA",
      "U13 Glenlake Hawks 2 Blue",
      "U13 Glenlake Hawks 2 Green",
      "U13 Glenlake Hawks 2 White",
    ]);
  });

  it("writes anonymous player lines for the leagues it collected", async () => {
    const db = getDb();
    const summary = await collect(db, createClient(db, captured, FAST), { today: TODAY });
    // The anonymised capture: 50 U13 Tier 2 South players, every team ours,
    // each on its team's roster with a number.
    expect(summary.playerStats).toBe(50);
    const lines = await db.select().from(schema.playerStats);
    expect(lines).toHaveLength(50);
    expect(lines.every((l) => l.rostered && l.jersey !== null)).toBe(true);
    expect(lines.reduce((n, l) => n + l.g, 0)).toBeGreaterThan(0);
    // Nothing name-like reaches the table: its columns are ids and numbers.
    expect(Object.keys(lines[0]!).sort()).toEqual(
      [
        "a",
        "g",
        "goalie",
        "goalsAgainst",
        "gp",
        "id",
        "jersey",
        "leagueId",
        "losses",
        "phaseId",
        "pim",
        "rostered",
        "shutouts",
        "teamId",
        "ties",
        "wins",
      ].sort(),
    );
  });

  it("logs every request, and changes nothing on a second run", async () => {
    const db = getDb();
    const first = await collect(db, createClient(db, captured, FAST), { today: TODAY });
    const second = await collect(db, createClient(db, captured, FAST), { today: TODAY });

    expect(second.gamesChanged).toBe(0);
    const fetches = await db.select().from(schema.fetches);
    expect(fetches).toHaveLength(first.requests + second.requests);
    // seasons + league index + 4 division lists + standings, scores and the
    // schedule ahead for 59 Community Council leagues (seeding runs to Nov 15),
    // the AEHL's seasons, standings and schedule,
    // and player stats for seeding: a probe, then games played, points and
    // three goalie passes, one page each here, and the rosters, ten leagues a request.
    const rosterCalls = fetches.filter((f) => f.url.endsWith("/roster")).length;
    expect(rosterCalls).toBeGreaterThan(0);
    expect(first.requests).toBe(6 + 59 * 3 + 3 + 6 + rosterCalls);
    // Player stats are fetched once a day: the second run, straight after, skips them.
    expect(second.requests).toBe(first.requests - 6 - rosterCalls);
    const tomorrow = await collect(db, createClient(db, captured, FAST), {
      today: TODAY,
      now: new Date(Date.now() + 21 * 3_600_000),
    });
    expect(tomorrow.requests).toBe(first.requests);
    // --force-stats fetches them again straight away.
    const forced = await collect(db, createClient(db, captured, FAST), {
      today: TODAY,
      forceStats: true,
    });
    expect(forced.requests).toBe(first.requests);
    expect(
      fetches.every((f) => f.status === 200 && f.contentHash?.length === 64 && f.error === null),
    ).toBe(true);
    const scores = fetches.find(
      (f) =>
        (f.body as { division_id?: number } | null)?.division_id === U13_T2_SOUTH &&
        f.url.endsWith("/scores"),
    );
    expect(scores).toMatchObject({
      records: 25,
      body: { season_id: SEEDING, from: "2026-10-17", to: TODAY },
    });
  });

  it("adds the schedule ahead: rinks and start times, games to come, and drops cancelled ones", async () => {
    const db = getDb();
    // Today's 4192947 is final in scores (Knights 3, Glenlake 1); the schedule
    // adds where and when. 9000001 and 9000002 are still to come.
    let ahead = [
      slot(4192947, "2026-10-31", "6:15 PM", "Cardel Ice 2"),
      slot(9000001, "2026-11-07", "7:45 PM", "Trico Arena #1"),
      slot(9000002, "2026-11-08", "8:00 AM", "Acadia Recreation Complex"),
    ];
    const windows: unknown[] = [];
    const scheduled: Transport = async (req) => {
      const body = (req.body ?? {}) as { season_id?: number; division_id?: number };
      if (req.url.endsWith("/schedule") && body.division_id === U13_T2_SOUTH) {
        windows.push(body);
        return {
          status: 200,
          text: JSON.stringify({ games: ahead, groupInstanceId: U13_T2_SOUTH, nextCursor: null }),
        };
      }
      return captured(req);
    };
    const summary = await collect(db, createClient(db, scheduled, FAST), { today: TODAY });
    expect(summary.errors).toEqual([]);
    expect(summary.gamesChanged).toBe(25 + 2 + 165);
    // Seeding ends Nov 15, before the 21 days ahead do.
    expect(windows).toEqual([
      { season_id: SEEDING, division_id: U13_T2_SOUTH, from: TODAY, to: "2026-11-15" },
    ]);

    const game = async (sourceId: string) =>
      (await db.select().from(schema.games).where(eq(schema.games.sourceId, sourceId)))[0];
    expect(await game("4192947")).toMatchObject({
      status: "final",
      homeScore: 3,
      awayScore: 1,
      arena: "Cardel Ice 2",
    });
    expect(await game("9000001")).toMatchObject({
      status: "scheduled",
      date: "2026-11-07",
      homeScore: null,
      arena: "Trico Arena #1",
    });
    expect((await game("9000001"))!.startsAt).toEqual(expect.any(Date));

    // 9000002 is cancelled, and 9000001 moves to another rink.
    ahead = [ahead[0]!, { ...ahead[1]!, location: "Cardel Ice 1" }];
    const again = await collect(db, createClient(db, scheduled, FAST), { today: TODAY });
    expect(again.gamesChanged).toBe(1);
    expect(await game("9000002")).toBeUndefined();
    expect(await game("9000001")).toMatchObject({ arena: "Cardel Ice 1" });
    // A final game is never dropped, even when the schedule stops listing it.
    ahead = [];
    await collect(db, createClient(db, scheduled, FAST), { today: TODAY });
    expect(await game("4192947")).toMatchObject({ status: "final", arena: "Cardel Ice 2" });
    expect(await game("9000001")).toBeUndefined();
  });

  it("carries on past a league that fails, and records why", async () => {
    const db = getDb();
    const flaky: Transport = (req: HttpRequest) => {
      const body = req.body as { division_id?: number } | undefined;
      return body?.division_id === U13_T2_SOUTH
        ? Promise.resolve({ status: 503, text: "busy" })
        : captured(req);
    };
    const summary = await collect(db, createClient(db, flaky, FAST), { today: TODAY });

    expect(summary.leagues).toBe(58);
    expect(summary.errors).toEqual([
      expect.stringMatching(
        /^2026-2027 Seeding \/ U13 TIER 2 SOUTH: POST .*\/standings answered 503$/,
      ),
    ]);
    const failed = await db.select().from(schema.fetches).where(eq(schema.fetches.status, 503));
    expect(failed).toHaveLength(1);
    expect(failed[0]!.error).toMatch(/answered 503/);
  });
});

describe("AA", () => {
  const OTHER = 56273;
  const U13_AA = 332817;
  // The "2026-2027 TeamLinkt" season lists every division, and U13 AA has games.
  const withAa: Transport = async (req) => {
    const body = (req.body ?? {}) as { season_id?: number; division_id?: number };
    const path = new URL(req.url).pathname;
    if (path.endsWith("/divisions") && req.url.endsWith(`season_id=${OTHER}`)) {
      return { status: 200, text: fixture("teamlinkt/divisions-61563.json") };
    }
    if (body.season_id === OTHER && body.division_id === U13_AA) {
      if (path.endsWith("/standings")) {
        return { status: 200, text: fixture("teamlinkt/standings-61563-332824.json") };
      }
      if (path.endsWith("/scores")) {
        return { status: 200, text: fixture("teamlinkt/scores-61563-332824.json") };
      }
    }
    return captured(req);
  };

  const otherLeagues = (db: ReturnType<typeof getDb>) =>
    db
      .select({
        slug: schema.leagues.slug,
        stream: schema.leagues.stream,
        source: schema.phases.source,
        id: schema.leagues.id,
      })
      .from(schema.leagues)
      .innerJoin(schema.phases, eq(schema.phases.id, schema.leagues.phaseId))
      .where(eq(schema.phases.kind, "other"));

  it("reads U13 AA from the AEHL, not TeamLinkt, and only AA from the other seasons", async () => {
    const db = getDb();
    const summary = await collect(db, createClient(db, withAa, FAST), { today: TODAY });
    expect(summary.errors).toEqual([]);
    // U11 AA is listed in TeamLinkt's other season too, with no games, so skipped;
    // TeamLinkt's U13 AA is not read at all.
    const other = await otherLeagues(db);
    expect(other).toEqual([
      { slug: "u13-aa", stream: "aa", source: "hockeytech", id: expect.any(Number) },
    ]);
    expect(summary.leagues).toBe(59);

    const games = await db
      .select()
      .from(schema.games)
      .where(eq(schema.games.leagueId, other[0]!.id));
    expect(games).toHaveLength(165);
    expect(games.filter((g) => g.status === "final")).toHaveLength(72);
    const teams = await db
      .select({ name: schema.teams.name, community: schema.teams.communitySlug })
      .from(schema.leagueTeams)
      .innerJoin(schema.teams, eq(schema.teams.id, schema.leagueTeams.teamId))
      .where(eq(schema.leagueTeams.leagueId, other[0]!.id));
    expect(teams).toHaveLength(11);
    expect(new Set(teams.map((t) => t.community)).size).toBe(11);
    expect(teams.map((t) => t.name)).toContain("Springbank Rockies U13 AA");
  });

  it("drops the U13 AA league an earlier run read from TeamLinkt", async () => {
    const db = getDb();
    const phaseId = await upsertPhase(db, {
      seasonLabel: "2026-27",
      kind: "other",
      source: "teamlinkt",
      sourceId: String(OTHER),
      name: "2026-2027 TeamLinkt",
      startDate: "2026-05-01",
      endDate: "2027-04-30",
    });
    await upsertLeague(db, {
      phaseId,
      sourceId: "333271",
      slug: "u13-aa",
      name: "U13 AA",
      age: "U13",
      kind: "elite",
      tier: null,
      region: null,
      level: "AA",
      stream: "aa",
    });

    await collect(db, createClient(db, captured, FAST), { today: TODAY });

    expect((await otherLeagues(db)).map((l) => l.source)).toEqual(["hockeytech"]);
  });

  it("carries on without U13 AA when the AEHL feed fails", async () => {
    const db = getDb();
    const down: Transport = (req) =>
      req.source === "hockeytech" ? Promise.resolve({ status: 403, text: "no" }) : captured(req);
    const summary = await collect(db, createClient(db, down, FAST), { today: TODAY });
    expect(summary.leagues).toBe(58);
    expect(summary.errors).toEqual([
      expect.stringMatching(/^AEHL \/ U13 AA: GET .* answered 403$/),
    ]);
  });
});

describe("scheduleBetween", () => {
  const window = {
    seasonId: 60742,
    divisionId: U13_T2_SOUTH,
    from: "2026-12-19",
    to: "2027-01-08",
  };
  const answer = (games: unknown[], nextCursor: unknown = null): Transport => {
    return async () => ({
      status: 200,
      text: JSON.stringify({ games, groupInstanceId: U13_T2_SOUTH, nextCursor }),
    });
  };

  it("is complete when the window's games all came back", async () => {
    const db = getDb();
    const r = await scheduleBetween(
      createClient(db, answer([slot(1, "2026-12-20", "7:45 PM", "Cardel Ice 1")]), FAST),
      window,
    );
    expect(r).toMatchObject({ complete: true, games: [{ sourceId: "1", arena: "Cardel Ice 1" }] });
  });

  it("drops games outside the window, and then is not complete", async () => {
    const db = getDb();
    const r = await scheduleBetween(
      createClient(
        db,
        answer([
          slot(1, "2026-12-20", "7:45 PM", "Cardel Ice 1"),
          slot(2, "2027-02-01", "7:45 PM", "Cardel Ice 1"),
        ]),
        FAST,
      ),
      window,
    );
    expect(r.complete).toBe(false);
    expect(r.games.map((g) => g.sourceId)).toEqual(["1"]);
  });

  it("splits a window whose answer names a next page, down to a day", async () => {
    const db = getDb();
    const r = await scheduleBetween(createClient(db, answer([], "more"), FAST), {
      ...window,
      to: "2026-12-22",
    });
    expect(r.complete).toBe(false);
    const asked = await db.select().from(schema.fetches);
    // Dec 19 to 22: the whole, two halves, and four days.
    expect(asked).toHaveLength(7);
  });
});

describe("scoresBetween", () => {
  it("halves a window that fills a whole page until each part fits", async () => {
    const db = getDb();
    const windows: string[] = [];
    // 10 games a day: a 30-day window overflows the 50-game page, a 4-day one fits.
    const busy: Transport = async (req) => {
      const { from, to } = req.body as { from: string; to: string };
      windows.push(`${from}..${to}`);
      const games = [];
      for (let d = Date.parse(from); d <= Date.parse(to); d += 86_400_000) {
        const date = new Date(d).toISOString().slice(0, 10);
        for (let i = 0; i < 10; i++) {
          games.push({
            id: Number(date.replaceAll("-", "")) * 100 + i,
            date,
            homeTeamId: 1,
            homeTeamName: "U13 Knights 1",
            awayTeamId: 2,
            awayTeamName: "U13 Southwest 1",
            homeScore: 1,
            awayScore: 0,
            resultType: "regulation",
            divisionId: 5,
            isGame: true,
          });
        }
      }
      return { status: 201, text: JSON.stringify({ games: games.slice(0, 50), divisionId: 5 }) };
    };

    const games = await scoresBetween(createClient(db, busy, FAST), {
      seasonId: 1,
      divisionId: 5,
      from: "2026-10-17",
      to: "2026-11-15",
    });

    expect(games).toHaveLength(300);
    expect(new Set(games.map((g) => g.sourceId)).size).toBe(300);
    expect(windows[0]).toBe("2026-10-17..2026-11-15");
    expect(windows.length).toBeGreaterThan(8);
  });

  it("takes a full page as it is when the season ignores the window", async () => {
    const db = getDb();
    let requests = 0;
    // "2026-2027 TeamLinkt" (U13 AA): the newest 50 games, whatever the dates.
    const newest50: Transport = async () => {
      requests++;
      const games = Array.from({ length: 50 }, (_, i) => ({
        id: 4_000_000 + i,
        date: new Date(Date.parse("2026-12-03") - i * 86_400_000).toISOString().slice(0, 10),
        homeTeamId: 1,
        homeTeamName: "Springbank Rockies U13 AA",
        awayTeamId: 2,
        awayTeamName: "Raiders U13 AA",
        homeScore: i === 0 ? 10 : null,
        awayScore: i === 0 ? 4 : null,
        resultType: i === 0 ? "regulation" : null,
        divisionId: 333271,
        isGame: true,
      }));
      return { status: 201, text: JSON.stringify({ games, divisionId: 333271 }) };
    };

    const games = await scoresBetween(createClient(db, newest50, FAST), {
      seasonId: 56273,
      divisionId: 333271,
      from: "2026-05-01",
      to: "2026-12-08",
    });

    // The whole window holds all 50, so it is split once; its first half,
    // May 1 to Aug 19, comes back with October to December games.
    expect(requests).toBe(2);
    expect(games).toHaveLength(50);
    expect(games.filter((g) => g.status === "final")).toHaveLength(1);
  });
});
