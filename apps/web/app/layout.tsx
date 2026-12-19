import { COMMUNITIES } from "@hockey/sources";
import type { Metadata, Viewport } from "next";
import { SiteNav } from "./_components/site-nav";
import "./globals.css";

// The associations the app knows, A to Z: a fixed list, so the header needs no
// database and every page, cached or not, gets the same one.
const communities = [...COMMUNITIES]
  .map(({ slug, name }) => ({ slug, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

export const metadata: Metadata = {
  title: { default: "Hockey Calgary standings", template: "%s · Hockey Calgary standings" },
  description:
    "Scores and standings for every Hockey Calgary Community Council league, seen from any community.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfbfc" },
    { media: "(prefers-color-scheme: dark)", color: "#1e2126" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-CA">
      <body className="min-h-screen">
        <SiteNav communities={communities} />
        <main className="mx-auto max-w-3xl px-4 pb-12">{children}</main>
        <footer className="muted mx-auto max-w-3xl px-4 pb-8 text-xs">
          Unofficial. Scores from Hockey Calgary&apos;s TeamLinkt site; standings are computed from
          those games and may differ from official tie-breaks.
        </footer>
      </body>
    </html>
  );
}
