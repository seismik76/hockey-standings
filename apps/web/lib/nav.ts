// Where a page sits in the site, from its path alone: which top-level section
// it belongs to, and for a community page, which community and which view.
// Pure, so the header (a client component) and the tests share it.

export const SECTIONS = [
  { key: "compare", label: "Compare", href: "/" },
  { key: "leagues", label: "Leagues", href: "/leagues" },
  { key: "stats", label: "Stats", href: "/stats" },
  { key: "history", label: "Past seasons", href: "/history" },
] as const;

export type Section = (typeof SECTIONS)[number]["key"] | "community";

/** The views every community has, in tab order. */
export const COMMUNITY_VIEWS = [
  { key: "teams", label: "Teams", path: "" },
  { key: "recent", label: "Last two weeks", path: "/recent" },
  { key: "upcoming", label: "Next two weeks", path: "/upcoming" },
] as const;

export type CommunityView = (typeof COMMUNITY_VIEWS)[number]["key"];

/** The top-level section a path belongs to; null for one that matches none (a 404). */
export function sectionOf(pathname: string): Section | null {
  if (pathname === "/") return "compare";
  if (pathname.startsWith("/c/")) return "community";
  if (pathname === "/leagues" || pathname.startsWith("/l/")) return "leagues";
  if (pathname === "/stats") return "stats";
  if (pathname === "/history") return "history";
  return null;
}

/** "/c/glenlake/recent" → glenlake, recent. Null off the community pages. */
export function communityOf(pathname: string): { slug: string; view: CommunityView } | null {
  const m = pathname.match(/^\/c\/([a-z0-9-]+)(\/[a-z]+)?\/?$/);
  if (!m) return null;
  const view = COMMUNITY_VIEWS.find((v) => v.path === (m[2] ?? ""));
  return view ? { slug: m[1]!, view: view.key } : null;
}

export function communityHref(slug: string, view: CommunityView = "teams"): string {
  return `/c/${slug}${COMMUNITY_VIEWS.find((v) => v.key === view)!.path}`;
}
