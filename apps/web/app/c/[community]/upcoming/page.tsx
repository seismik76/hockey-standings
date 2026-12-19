import { communityLeagues } from "@hockey/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CommunityTabs } from "@/app/_components/community-tabs";
import { getDb, nameOfCommunity, seasonOrNull } from "@/lib/data";
import {
  type CommunityGame,
  addDays,
  calgaryToday,
  dateLabel,
  groupBy,
  leagueHref,
  leagueLabel,
  teamLabel,
  timeLabel,
  upcomingGames,
} from "@/lib/view";

// ISR, like the community page: see lib/data.ts.
export const revalidate = 300;
export function generateStaticParams(): { community: string }[] {
  return [];
}

const DAYS = 14;

type Props = { params: Promise<{ community: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = await nameOfCommunity((await params).community);
  return { title: name ? `${name}: next two weeks` : "Community not found" };
}

export default async function UpcomingPage({ params }: Props) {
  const { community } = await params;
  const [name, season] = await Promise.all([nameOfCommunity(community), seasonOrNull()]);
  if (!name || !season) notFound();

  const today = calgaryToday();
  const games = upcomingGames(
    await communityLeagues(getDb(), season, community),
    community,
    today,
    DAYS,
  );
  const last = addDays(today, DAYS - 1);
  const dayName = (date: string) =>
    date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : null;

  return (
    <>
      <h1 className="mt-4 text-2xl font-semibold">{name}</h1>
      <p className="muted mt-1">
        Every scheduled {name} game from {dateLabel(today)} to {dateLabel(last)}, soonest day first,
        youngest age first within a day.
      </p>
      <CommunityTabs community={community} current="upcoming" />
      {games.length === 0 && (
        <p className="mt-6">No {name} games scheduled in the next two weeks.</p>
      )}

      {groupBy(games, (g) => g.date).map(([date, onDate]) => (
        <section key={date} className="mt-8">
          <h2 className="text-lg font-semibold">
            {dateLabel(date)}
            {dayName(date) && <span className="muted ml-2 font-normal">{dayName(date)}</span>}
          </h2>
          <ul className="card mt-3 divide-y divide-[var(--border)] text-sm">
            {onDate.map((g) => (
              <GameLine key={g.id} game={g} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function GameLine({ game: g }: { game: CommunityGame }) {
  const age = g.league.age;
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2">
      <span className="muted w-10 shrink-0 font-semibold">{age ?? ""}</span>
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{teamLabel(g.team.name, age)}</span>{" "}
        {g.startsAt ? (
          <strong className="tabular-nums">{timeLabel(g.startsAt)}</strong>
        ) : (
          <span className="muted">time TBD</span>
        )}{" "}
        {g.home ? "vs" : "at"} {teamLabel(g.opponent.name, age)}
        {g.arena && <span className="muted"> · {g.arena}</span>}
      </span>
      <Link className="muted text-xs" href={leagueHref(g.league)}>
        {leagueLabel(g.league.name)}
      </Link>
    </li>
  );
}
