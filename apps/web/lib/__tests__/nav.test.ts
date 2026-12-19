import { describe, expect, it } from "vitest";
import { communityHref, communityOf, sectionOf } from "../nav.js";

describe("sectionOf", () => {
  it("puts every page under its section", () => {
    expect(sectionOf("/")).toBe("compare");
    expect(sectionOf("/leagues")).toBe("leagues");
    expect(sectionOf("/l/regular/u13-tier-2-south")).toBe("leagues");
    expect(sectionOf("/stats")).toBe("stats");
    expect(sectionOf("/history")).toBe("history");
    expect(sectionOf("/c/glenlake")).toBe("community");
    expect(sectionOf("/c/glenlake/upcoming")).toBe("community");
  });

  it("is null for a path that is none of them", () => {
    expect(sectionOf("/nope")).toBeNull();
    expect(sectionOf("/leaguesx")).toBeNull();
  });
});

describe("communityOf", () => {
  it("reads the community and its view", () => {
    expect(communityOf("/c/glenlake")).toEqual({ slug: "glenlake", view: "teams" });
    expect(communityOf("/c/bow-river/recent")).toEqual({ slug: "bow-river", view: "recent" });
    expect(communityOf("/c/trails-west/upcoming/")).toEqual({
      slug: "trails-west",
      view: "upcoming",
    });
  });

  it("is null off the community pages, or for a view that does not exist", () => {
    expect(communityOf("/")).toBeNull();
    expect(communityOf("/leagues")).toBeNull();
    expect(communityOf("/c/glenlake/standings")).toBeNull();
  });
});

describe("communityHref", () => {
  it("builds each view's address, teams by default", () => {
    expect(communityHref("southwest")).toBe("/c/southwest");
    expect(communityHref("southwest", "recent")).toBe("/c/southwest/recent");
    expect(communityHref("southwest", "upcoming")).toBe("/c/southwest/upcoming");
  });

  it("round-trips with communityOf", () => {
    for (const view of ["teams", "recent", "upcoming"] as const) {
      expect(communityOf(communityHref("knights", view))).toEqual({ slug: "knights", view });
    }
  });
});
