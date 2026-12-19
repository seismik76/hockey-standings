"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { COMMUNITY_VIEWS, SECTIONS, communityHref, communityOf, sectionOf } from "@/lib/nav";

type Community = { slug: string; name: string };

// The visitor's community, kept in their own browser only: the server never
// sees it, so pages stay cached and the same for everyone. There is no
// default; it is the last community page they opened.
const KEY = "hockey-standings:community";
const listeners = new Set<() => void>();
function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}
function remembered(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function remember(slug: string) {
  try {
    if (localStorage.getItem(KEY) === slug) return;
    localStorage.setItem(KEY, slug);
  } catch {
    return;
  }
  for (const l of listeners) l();
}

/** The site header: the sections, and a community menu that knows where you are. */
export function SiteNav({ communities }: { communities: Community[] }) {
  const pathname = usePathname();
  const section = sectionOf(pathname);
  const here = communityOf(pathname);
  const saved = useSyncExternalStore(subscribe, remembered, () => null);
  const hereSlug = here?.slug;
  useEffect(() => {
    if (hereSlug) remember(hereSlug);
  }, [hereSlug]);

  const names = new Map(communities.map((c) => [c.slug, c.name]));
  const mine = here?.slug ?? (saved && names.has(saved) ? saved : null);

  return (
    <header className="mx-auto max-w-3xl px-4 pt-4">
      <div className="flex items-center justify-between gap-3">
        <Link href="/" className="font-semibold text-[var(--fg)] no-underline">
          Hockey Calgary standings
        </Link>
        <CommunityMenu
          communities={communities}
          mine={mine}
          mineName={mine ? names.get(mine)! : null}
          here={here}
          active={section === "community"}
          pathname={pathname}
        />
      </div>
      <nav className="site-sections mt-3" aria-label="Sections">
        {SECTIONS.map((s) => (
          <Link key={s.key} href={s.href} aria-current={s.key === section ? "page" : undefined}>
            {s.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

function CommunityMenu({
  communities,
  mine,
  mineName,
  here,
  active,
  pathname,
}: {
  communities: Community[];
  mine: string | null;
  mineName: string | null;
  here: ReturnType<typeof communityOf>;
  active: boolean;
  pathname: string;
}) {
  // Open on the page it was opened on: any navigation closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpenOn(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenOn(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  // Switching community keeps the view: Glenlake's next two weeks → Southwest's.
  const view = here?.view ?? "teams";

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="community-button"
        data-active={active || undefined}
        aria-expanded={open}
        aria-controls="community-menu"
        onClick={() => setOpenOn(open ? null : pathname)}
      >
        {mineName ?? "Communities"}
        <span aria-hidden="true" className="ml-1.5 text-xs">
          ▾
        </span>
      </button>
      {open && (
        <div id="community-menu" className="community-menu card">
          {mine && mineName && (
            <div className="border-b border-[var(--border)] p-3">
              <p className="text-sm font-semibold">{mineName}</p>
              <ul className="mt-1.5 space-y-0.5 text-sm">
                {COMMUNITY_VIEWS.map((v) => (
                  <li key={v.key}>
                    <Link
                      href={communityHref(mine, v.key)}
                      aria-current={here?.slug === mine && here.view === v.key ? "page" : undefined}
                      onClick={() => setOpenOn(null)}
                    >
                      {v.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="p-3">
            <p className="muted text-xs">
              {mine ? "Switch community" : "Pick your community"}
              {here && view !== "teams" && (
                <> · {COMMUNITY_VIEWS.find((v) => v.key === view)!.label.toLowerCase()}</>
              )}
            </p>
            <ul className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm">
              {communities.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={communityHref(c.slug, view)}
                    aria-current={c.slug === here?.slug ? "page" : undefined}
                    onClick={() => setOpenOn(null)}
                  >
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
