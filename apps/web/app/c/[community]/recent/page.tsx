import { communityLeagues } from "@hockey/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CommunityTabs } from "@/app/_components/community-tabs";
import { getDb, nameOfCommunity, seasonOrNull } from "@/lib/data";
import {
  type RecentGame,
  addDays,
  calgaryToday,
  dateLabel,
  groupBy,
  leagueHref,
  leagueLabel,
  recentByTeam,
  teamLabel,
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
  return { title: name ? `${name}: last two weeks` : "Community not found" };
}

export default async function RecentPage({ params }: Props) {
  const { community } = await params;
  const [name, season] = await Promise.all([nameOfCommunity(community), seasonOrNull()]);
  if (!name || !season) notFound();

  const today = calgaryToday();
  const teams = recentByTeam(
    await communityLeagues(getDb(), season, community),
    community,
    today,
    DAYS,
  );

  return (
    <>
      <h1 className="mt-4 text-2xl font-semibold">{name}</h1>
      <p className="muted mt-1">
        Every {name} game from {dateLabel(addDays(today, -(DAYS - 1)))} to {dateLabel(today)},
        newest first, by team from the youngest age up.
      </p>
      <CommunityTabs community={community} current="recent" />
      {teams.length === 0 && <p className="mt-6">No {name} games in the last two weeks.</p>}

      {groupBy(teams, (t) => t.league.age ?? "Other").map(([age, inAge]) => (
        <section key={age} className="mt-8">
          <h2 className="text-lg font-semibold">{age}</h2>
          <div className="mt-3 space-y-3">
            {inAge.map(({ team, league, games }) => (
              <article key={team.id} className="card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3 className="font-semibold">{teamLabel(team.name, league.age)}</h3>
                  <Link className="text-sm" href={leagueHref(league)}>
                    {leagueLabel(league.name)}
                  </Link>
                </div>
                <ul className="mt-2 space-y-1 text-sm">
                  {games.map((g) => (
                    <GameLine key={g.id} game={g} age={league.age} />
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function GameLine({ game: g, age }: { game: RecentGame; age: string | null }) {
  return (
    <li className="flex gap-3">
      <span className="muted w-24 shrink-0 tabular-nums">{dateLabel(g.date)}</span>
      <span>
        {g.outcome ? (
          <strong
            className={`tabular-nums ${g.outcome === "W" ? "text-win" : g.outcome === "L" ? "text-loss" : ""}`}
          >
            {g.outcome} {g.own}–{g.other}
          </strong>
        ) : (
          <span className="muted">No score posted</span>
        )}{" "}
        {g.home ? "vs" : "at"} {teamLabel(g.opponent.name, age)}
      </span>
    </li>
  );
}
