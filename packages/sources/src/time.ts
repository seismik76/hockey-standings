/**
 * Calgary local time. Both schedule sources give a game's start as a wall
 * clock time on its date ("7:45 PM", "8:00 pm MDT"); stored as an instant, it
 * needs Calgary's offset on that date, from the runtime's time zone database
 * (tzdata 2026c has -06:00 all year from 2026; older data has -07:00 in
 * winter). The web formats with the same database, so a time shows as given.
 */

const TIME_ZONE = "America/Edmonton";

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** How far Calgary's wall clock is ahead of UTC at instant `t`, in ms (negative). */
function offsetAt(t: number): number {
  const p = Object.fromEntries(parts.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!);
  return wall - Math.floor(t / 60_000) * 60_000;
}

/** "2026-12-20", 19, 45 → the instant it is 7:45 PM that day in Calgary. */
export function calgaryInstant(date: string, hour: number, minute: number): Date {
  const wall = Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute) * 60_000;
  // Twice, so a time near a daylight-saving change takes that side's offset.
  const first = wall - offsetAt(wall);
  return new Date(wall - offsetAt(first));
}

/**
 * "7:45 PM" or "8:00 pm MDT" on a date → that instant in Calgary; null for
 * anything else ("TBD", empty). The zone abbreviation is not read: every game
 * of both sources is played in Alberta.
 */
export function parseClockTime(date: string, text: string | null | undefined): Date | null {
  const m = text?.trim().match(/^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?\b/i);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 1 || h > 12 || min > 59) return null;
  const pm = m[3]!.toLowerCase() === "p";
  return calgaryInstant(date, (h % 12) + (pm ? 12 : 0), min);
}
