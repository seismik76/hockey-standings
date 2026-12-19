import { z } from "zod";
import { parseClockTime } from "./time.js";

/**
 * HockeyTech's statview feed, behind the Alberta Elite Hockey League U13 AA
 * site (aehlu13aa.ca). Hockey Calgary's U13 AA teams play their league games
 * there, as the AEHL's "Calgary" division: a closed pool of the 11
 * associations' teams, with every score that TeamLinkt and Hockey Calgary's
 * own pages leave blank. Read by Pat's decision of 2026-12-08; see
 * docs/SOURCES.md.
 *
 * Pure functions only: request builders and response parsers. The feed
 * answers in JSONP, `({...})`, so a response is unwrapped with
 * `unwrapJsonp` before it is parsed.
 */

export const HOCKEYTECH_FEED = "https://lscluster.hockeytech.com/feed/index.php";

/**
 * The AEHL U13 AA site's feed settings: Hockey Alberta's client, league 18.
 * The key is the public one HockeyTech's own script serves to every visitor
 * of the site (statview-1.4.1/js/client/hockeyalberta/base.r1.js).
 */
export const AEHL_U13_AA = {
  clientCode: "hockeyalberta",
  key: "c5f7fc2efb35ab14",
  leagueId: 18,
  siteId: 18,
} as const;

/** The AEHL division Hockey Calgary's U13 AA teams play in. */
export const AEHL_CALGARY_DIVISION = "Calgary";

/** The AEHL site asks crawlers to wait 10 seconds between requests (robots.txt). */
export const HOCKEYTECH_GAP_MS = 10_000;

export class HockeyTechShapeError extends Error {
  constructor(
    readonly view: string,
    readonly issues: z.core.$ZodIssue[],
  ) {
    super(`HockeyTech ${view} response changed shape: ${z.prettifyError(new z.ZodError(issues))}`);
    this.name = "HockeyTechShapeError";
  }
}

function parseWith<T>(view: string, schema: z.ZodType<T>, json: unknown): T {
  const result = schema.safeParse(json);
  if (!result.success) throw new HockeyTechShapeError(view, result.error.issues);
  return result.data;
}

/** "({...})" → the object inside. Plain JSON passes through. */
export function unwrapJsonp(text: string): unknown {
  const t = text.trim();
  return JSON.parse(t.startsWith("(") && t.endsWith(")") ? t.slice(1, -1) : t);
}

function feedUrl(view: string, params: Record<string, string | number> = {}): string {
  const q = new URLSearchParams({
    feed: "statviewfeed",
    view,
    key: AEHL_U13_AA.key,
    client_code: AEHL_U13_AA.clientCode,
    site_id: String(AEHL_U13_AA.siteId),
    league_id: String(AEHL_U13_AA.leagueId),
    lang: "en",
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  });
  return `${HOCKEYTECH_FEED}?${q}`;
}

/** A number the feed sends as a string ("12") or a number (12). */
const count = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) {
    ctx.addIssue({ code: "custom", message: `not a count: ${JSON.stringify(v)}` });
    return z.NEVER;
  }
  return n;
});
const teamLink = z.object({ teamLink: z.string().regex(/^\d+$/) });

// ---------------------------------------------------------------- seasons --

export type HockeyTechPhase = "regular" | "playoffs" | "exhibition" | "preseason" | "other";

export interface HockeyTechSeason {
  sourceId: number;
  name: string;
  /** "2026-27" from "AEHL U13AA 2026-27 Regular Season"; null for "2026 Exhibition". */
  label: string | null;
  phase: HockeyTechPhase;
}

export function hockeyTechSeasonsRequest(): { method: "GET"; url: string } {
  return { method: "GET", url: feedUrl("seasonsForLeague", { league: AEHL_U13_AA.leagueId }) };
}

const seasonsSchema = z.object({
  seasons: z.array(z.object({ id: z.string().regex(/^\d+$/), name: z.string() })),
});

export function parseHockeyTechSeasons(json: unknown): HockeyTechSeason[] {
  return parseWith("seasonsForLeague", seasonsSchema, json).seasons.map((s) => {
    const name = s.name.trim();
    const years = /\b(\d{4})-(\d{2})\b/.exec(name);
    return {
      sourceId: Number(s.id),
      name,
      label: years ? `${years[1]}-${years[2]}` : null,
      phase: /regular season/i.test(name)
        ? "regular"
        : /playoff/i.test(name)
          ? "playoffs"
          : /exhibition/i.test(name)
            ? "exhibition"
            : /pre-?season/i.test(name)
              ? "preseason"
              : "other",
    };
  });
}

// -------------------------------------------------------------- standings --

export interface HockeyTechStanding {
  /** The division the team plays in: "Calgary". */
  division: string;
  team: { sourceId: number; name: string };
  gp: number;
  w: number;
  l: number;
  t: number;
  otl: number;
  pts: number;
  gf: number;
  ga: number;
}

export function hockeyTechStandingsRequest(seasonId: number): { method: "GET"; url: string } {
  return {
    method: "GET",
    url: feedUrl("teams", {
      groupTeamsBy: "division",
      context: "overall",
      season: seasonId,
      special: "false",
    }),
  };
}

const standingsSchema = z
  .array(
    z.object({
      sections: z.array(
        z.object({
          headers: z.object({ name: z.object({ properties: z.object({ title: z.string() }) }) }),
          data: z.array(
            z.object({
              prop: z.object({ name: teamLink }),
              row: z.object({
                name: z.string(),
                games_played: count,
                wins: count,
                losses: count,
                ties: count,
                ot_losses: count,
                points: count,
                goals_for: count,
                goals_against: count,
              }),
            }),
          ),
        }),
      ),
    }),
  )
  .min(1);

/**
 * One line per team, with its division. A clinch mark the table puts before
 * a name late in a season ("y - Springbank Rockies") is dropped.
 */
export function parseHockeyTechStandings(json: unknown): HockeyTechStanding[] {
  return parseWith("teams", standingsSchema, json)[0]!.sections.flatMap((section) =>
    section.data.map(({ prop, row }) => ({
      division: section.headers.name.properties.title.trim(),
      team: { sourceId: Number(prop.name.teamLink), name: teamName(row.name) },
      gp: row.games_played,
      w: row.wins,
      l: row.losses,
      t: row.ties,
      otl: row.ot_losses,
      pts: row.points,
      gf: row.goals_for,
      ga: row.goals_against,
    })),
  );
}

function teamName(name: string): string {
  return name.replace(/^[a-z*]{1,2} - /, "").trim();
}

// --------------------------------------------------------------- schedule --

export interface HockeyTechGame {
  sourceId: string;
  /** Local game date, YYYY-MM-DD. */
  date: string;
  home: { sourceId: number; name: string };
  away: { sourceId: number; name: string };
  homeScore: number | null;
  awayScore: number | null;
  /** "regulation", "overtime" or "shootout" for a final game; null before it is played. */
  resultType: string | null;
  status: "final" | "scheduled";
  arena: string | null;
  /** The start, from the status of a game not yet played ("8:00 pm MDT"); null once final. */
  startsAt: Date | null;
}

/** The whole season's schedule, every team, in one response. */
export function hockeyTechScheduleRequest(seasonId: number): { method: "GET"; url: string } {
  return {
    method: "GET",
    url: feedUrl("schedule", {
      team: -1,
      season: seasonId,
      month: -1,
      location: "homeaway",
      conference_id: -1,
      division_id: -1,
    }),
  };
}

const scheduleSchema = z
  .array(
    z.object({
      sections: z
        .array(
          z.object({
            data: z.array(
              z.object({
                prop: z.object({ home_team_city: teamLink, visiting_team_city: teamLink }),
                row: z.object({
                  game_id: z.string().regex(/^\d+$/),
                  date_with_day: z.string(),
                  game_status: z.string(),
                  home_team_city: z.string(),
                  visiting_team_city: z.string(),
                  home_goal_count: z.string(),
                  visiting_goal_count: z.string(),
                  venue_name: z.string().nullable(),
                }),
              }),
            ),
          }),
        )
        .min(1),
    }),
  )
  .min(1);

/**
 * Every game of a season. The feed dates a game "Sat, Oct 3", without a
 * year, so the year comes from the season ("2026-27": July to December in
 * 2026, January to June in 2027), and the weekday must agree with it.
 * A game is final when its status starts with "Final"; before that the status
 * is its start time ("8:00 pm MDT") and its scores are "-".
 */
export function parseHockeyTechSchedule(json: unknown, seasonLabel: string): HockeyTechGame[] {
  return parseWith("schedule", scheduleSchema, json)[0]!.sections.flatMap((section) =>
    section.data.map(({ prop, row }) => {
      const final = /^final\b/i.test(row.game_status.trim());
      const date = seasonDate(row.date_with_day, seasonLabel);
      const score = (s: string) => {
        if (!final) return null;
        if (!/^\d+$/.test(s.trim())) {
          throw new Error(`HockeyTech game ${row.game_id} is final with score "${s}"`);
        }
        return Number(s);
      };
      return {
        sourceId: row.game_id,
        date,
        home: { sourceId: Number(prop.home_team_city.teamLink), name: row.home_team_city.trim() },
        away: {
          sourceId: Number(prop.visiting_team_city.teamLink),
          name: row.visiting_team_city.trim(),
        },
        homeScore: score(row.home_goal_count),
        awayScore: score(row.visiting_goal_count),
        resultType: final ? resultType(row.game_status) : null,
        status: final ? "final" : "scheduled",
        arena: row.venue_name?.trim() || null,
        startsAt: final ? null : parseClockTime(date, row.game_status),
      };
    }),
  );
}

function resultType(status: string): string {
  const rest = status
    .trim()
    .replace(/^final\b/i, "")
    .trim()
    .toUpperCase();
  if (rest === "") return "regulation";
  if (/^(OT|\d?OT)$/.test(rest)) return "overtime";
  if (rest === "SO") return "shootout";
  return rest.toLowerCase();
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** "Sat, Oct 3" in season "2026-27" → "2026-10-03". */
export function seasonDate(dateWithDay: string, seasonLabel: string): string {
  const m = /^([A-Za-z]{3}),? ([A-Za-z]{3})\w* (\d{1,2})$/.exec(dateWithDay.trim());
  const first = /^(\d{4})-\d{2}$/.exec(seasonLabel);
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  if (!m || !first || month < 0) {
    throw new Error(`HockeyTech date "${dateWithDay}" in season "${seasonLabel}" not understood`);
  }
  const year = Number(first[1]) + (month >= 6 ? 0 : 1);
  const date = new Date(Date.UTC(year, month, Number(m[3])));
  if (date.getUTCMonth() !== month || WEEKDAYS[date.getUTCDay()] !== m[1]!.toLowerCase()) {
    throw new Error(`HockeyTech date "${dateWithDay}" is not a ${m[1]} in ${year}`);
  }
  return date.toISOString().slice(0, 10);
}
