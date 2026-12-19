// U13 AA from the Alberta Elite Hockey League's HockeyTech feed: Hockey
// Calgary's 11 U13 AA teams are the AEHL's "Calgary" division, and every
// score TeamLinkt leaves blank is there (Pat, 2026-12-08; docs/SOURCES.md).
import {
  type Database,
  dropLeagues,
  setLeagueTeams,
  upsertGames,
  upsertLeague,
  upsertPhase,
  upsertTeams,
} from "@hockey/db";
import {
  AEHL_CALGARY_DIVISION,
  hockeyTechScheduleRequest,
  hockeyTechSeasonsRequest,
  hockeyTechStandingsRequest,
  parseHockeyTechSchedule,
  parseHockeyTechSeasons,
  parseHockeyTechStandings,
  parseTeamName,
  unwrapJsonp,
} from "@hockey/sources";
import type { Client } from "./http.js";

/** The league as the site shows it: the slug and name TeamLinkt gave it, so /l/other/u13-aa stays put. */
export const U13_AA = { slug: "u13-aa", name: "U13 AA", age: "U13", level: "AA" } as const;

export interface AehlResult {
  phase: string;
  teams: number;
  games: number;
  gamesChanged: number;
}

/**
 * The season's AEHL regular season, Calgary division only, as the U13 AA
 * league of an "other" phase, the AA phase the site already shows. Teams are
 * named as TeamLinkt names them ("Springbank Rockies U13 AA"). Returns null
 * when the AEHL has no regular season for this hockey season yet.
 *
 * Three requests, 10 seconds apart (the client paces them). Then the
 * TeamLinkt copy of U13 AA, schedule only, is dropped, so a game is never
 * counted from both.
 */
export async function collectAehl(
  db: Database,
  client: Client,
  { season, unmatched }: { season: string; unmatched: Set<string> },
): Promise<AehlResult | null> {
  const seasons = await feed(client, hockeyTechSeasonsRequest(), parseHockeyTechSeasons);
  const regular = seasons.find((s) => s.phase === "regular" && s.label === season);
  if (!regular) return null;

  const standings = await feed(
    client,
    hockeyTechStandingsRequest(regular.sourceId),
    parseHockeyTechStandings,
  );
  const calgary = standings.filter((s) => s.division === AEHL_CALGARY_DIVISION);
  if (calgary.length === 0) {
    throw new Error(`no ${AEHL_CALGARY_DIVISION} division in ${regular.name}`);
  }
  const ours = new Set(calgary.map((s) => s.team.sourceId));
  const games = (
    await feed(client, hockeyTechScheduleRequest(regular.sourceId), (json) =>
      parseHockeyTechSchedule(json, season),
    )
  ).filter((g) => ours.has(g.home.sourceId) && ours.has(g.away.sourceId));
  if (games.length === 0) return null;
  const dates = games.map((g) => g.date).sort();

  return db.transaction(async (tx) => {
    const phaseId = await upsertPhase(tx, {
      seasonLabel: season,
      kind: "other",
      source: "hockeytech",
      sourceId: String(regular.sourceId),
      name: regular.name,
      startDate: dates[0]!,
      endDate: dates.at(-1)!,
    });
    const leagueId = await upsertLeague(tx, {
      phaseId,
      sourceId: AEHL_CALGARY_DIVISION.toLowerCase(),
      slug: U13_AA.slug,
      name: U13_AA.name,
      age: U13_AA.age,
      kind: "elite",
      tier: null,
      region: null,
      level: U13_AA.level,
      stream: "aa",
    });
    const ids = await upsertTeams(
      tx,
      calgary.map(({ team }) => {
        const community = parseTeamName(team.name).community;
        if (!community) unmatched.add(team.name);
        return {
          source: "hockeytech" as const,
          sourceId: String(team.sourceId),
          name: `${team.name} U13 AA`,
          communitySlug: community?.slug ?? null,
          age: null,
          stream: null,
          number: null,
          colour: null,
        };
      }),
    );
    await setLeagueTeams(tx, leagueId, [...ids.values()]);
    const gamesChanged = await upsertGames(
      tx,
      games.map((g) => ({
        source: "hockeytech" as const,
        sourceId: g.sourceId,
        leagueId,
        date: g.date,
        arena: g.arena,
        startsAt: g.startsAt,
        homeTeamId: ids.get(String(g.home.sourceId))!,
        awayTeamId: ids.get(String(g.away.sourceId))!,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        resultType: g.resultType,
        status: g.status,
      })),
    );
    await dropLeagues(tx, { seasonLabel: season, source: "teamlinkt", slug: U13_AA.slug });
    return { phase: regular.name, teams: ids.size, games: games.length, gamesChanged };
  });
}

/** A HockeyTech request, logged with how many records the response held. */
async function feed<T extends unknown[]>(
  client: Client,
  req: { method: "GET"; url: string },
  parse: (json: unknown) => T,
): Promise<T> {
  return client.request({ source: "hockeytech", ...req }, (text) => {
    const value = parse(unwrapJsonp(text));
    return { value, records: value.length };
  });
}
