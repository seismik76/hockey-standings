#!/usr/bin/env node
// One-time import of U13 AA for 2024-25 and 2025-26 from the Alberta Elite
// Hockey League's HockeyTech feed, where Hockey Calgary's U13 AA teams play as
// the "Calgary" division, into history_standings (origin "hockeytech"). Read
// with Pat's decision of 2026-12-08 (docs/SOURCES.md). The collector reads the
// current season itself.
//
//   pnpm history:aehl [--dry-run]
//
// Three requests (the season list, then each season's standings), 10 seconds
// apart as the AEHL site's robots.txt asks, identified as this app. Only the
// regular seasons are read: the AEHL's regional round robins and playoffs mix
// in teams from outside Calgary, and playoffs are left out of history anyway.
//
// A season is imported only if its Calgary division is one team per
// association, as AA is compared. 2024-25's is not: U13 AA was still zone AA
// then (CBHA, CRAA, CNHA and NWCAA, two to three teams each), which history
// leaves out as it does zone AA at U15 to U18. So only 2025-26 is written.
//
// It replaces only HockeyTech rows, so the other imports are untouched.
// Writes to DATABASE_URL (.env.local locally; hockey_owner for Neon, as
// migrations are). Needs the packages built (pnpm build).

const sources = await import(new URL("../packages/sources/dist/index.js", import.meta.url));
const db = await import(new URL("../packages/db/dist/index.js", import.meta.url));

const dryRun = process.argv.includes("--dry-run");
const SEASONS = ["2024-25", "2025-26"];
const USER_AGENT = "hockey-standings/0.1 (+https://github.com/seismik76/hockey-standings)";
const PUBLIC_PAGE = "https://www.aehlu13aa.ca/stats/standings";

let last = 0;
async function feed(req, parse) {
  const wait = last + sources.HOCKEYTECH_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch(req.url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json, text/javascript" },
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status !== 200) throw new Error(`${req.url} answered ${res.status}`);
  return parse(sources.unwrapJsonp(await res.text()));
}

const league = sources.parseHistoryLeague("U13 AA");
const seasons = (
  await feed(sources.hockeyTechSeasonsRequest(), sources.parseHockeyTechSeasons)
).filter((s) => s.phase === "regular" && SEASONS.includes(s.label));
const missing = SEASONS.filter((label) => !seasons.some((s) => s.label === label));
if (missing.length > 0) {
  console.error(`no AEHL regular season for ${missing.join(", ")}`);
  process.exit(1);
}

const rows = [];
const notes = { unmatched: [], overtimeLosses: [], unbalanced: [], skipped: [] };
for (const season of seasons) {
  const lines = (
    await feed(
      sources.hockeyTechStandingsRequest(season.sourceId),
      sources.parseHockeyTechStandings,
    )
  ).filter((l) => l.division === sources.AEHL_CALGARY_DIVISION);
  const communities = lines.map((l) => sources.parseTeamName(l.team.name).community?.slug);
  const oneEach =
    lines.length > 0 &&
    !communities.includes(undefined) &&
    new Set(communities).size === lines.length;
  if (!oneEach) {
    notes.skipped.push(
      `${season.label}: ${lines.length} teams, not one per association (${lines.map((l) => l.team.name).join(", ")})`,
    );
    continue;
  }
  console.log(`${season.label}: ${lines.length} teams in ${season.name}`);
  const sum = (k) => lines.reduce((n, l) => n + l[k], 0);
  if (sum("w") !== sum("l") + sum("otl") || sum("gf") !== sum("ga")) {
    notes.unbalanced.push(season.label);
  }
  for (const l of lines) {
    const community = sources.parseTeamName(l.team.name).community?.slug ?? null;
    if (!community) notes.unmatched.push(`${season.label} ${l.team.name}`);
    // History has no overtime-loss column: one counts as a loss, as it does
    // for the points share.
    if (l.otl > 0) notes.overtimeLosses.push(`${season.label} ${l.team.name}: ${l.otl}`);
    rows.push({
      seasonLabel: season.label,
      phase: "regular",
      leagueSlug: league.slug,
      leagueName: league.name,
      age: league.age,
      tier: league.tier,
      region: league.region,
      pool: league.pool,
      teamName: `${l.team.name} U13 AA`,
      communitySlug: community,
      gp: l.gp,
      w: l.w,
      l: l.l + l.otl,
      t: l.t,
      gf: l.gf,
      ga: l.ga,
      origin: "hockeytech",
      sourceUrl: PUBLIC_PAGE,
    });
  }
}

for (const r of rows) {
  console.log(
    `  ${r.seasonLabel}  ${r.teamName.padEnd(28)} ${String(r.gp).padStart(3)} GP ${r.w}-${r.l}-${r.t}  ${r.gf}:${r.ga}  ${r.communitySlug ?? "(no community)"}`,
  );
}
console.log(`seasons skipped:`, notes.skipped);
console.log(`teams matching no community:`, notes.unmatched);
console.log(`overtime losses counted as losses:`, notes.overtimeLosses);
console.log(`seasons whose Calgary division does not balance:`, notes.unbalanced);

if (dryRun) {
  console.log("dry run: nothing written");
} else {
  const written = await db.replaceHistory(db.getDb(), rows);
  console.log(
    `wrote ${written} HockeyTech rows to ${new URL(process.env.DATABASE_URL ?? "postgres://?").host}`,
  );
}
await db.closeDb();
