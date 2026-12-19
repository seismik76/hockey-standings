import Link from "next/link";
import { COMMUNITY_VIEWS, type CommunityView, communityHref } from "@/lib/nav";

/** The views of one community: its teams and standings, its recent scores, and its games to come. */
export function CommunityTabs({
  community,
  current,
}: {
  community: string;
  current: CommunityView;
}) {
  return (
    <nav className="phase-tabs mt-4 flex flex-wrap gap-2" aria-label="Community views">
      {COMMUNITY_VIEWS.map((v) => (
        <Link
          key={v.key}
          href={communityHref(community, v.key)}
          aria-current={v.key === current ? "page" : undefined}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}
