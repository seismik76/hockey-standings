import Link from "next/link";

const TABS = [
  { key: "teams", label: "Teams", path: "" },
  { key: "recent", label: "Last two weeks", path: "/recent" },
] as const;

/** The views of one community: its teams and standings, and its recent scores. */
export function CommunityTabs({
  community,
  current,
}: {
  community: string;
  current: (typeof TABS)[number]["key"];
}) {
  return (
    <nav className="phase-tabs mt-4 flex gap-2" aria-label="Community views">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={`/c/${community}${t.path}`}
          aria-current={t.key === current ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
