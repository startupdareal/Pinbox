import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_PATHS } from "@/lib/routes";
import { needsSignIn } from "@/proxy";
import { root } from "./source-files";

// D171: the proxy sends a visitor without a session to /entrar only from the app's own
// pages, and lets every other address reach the 404. A new page under src/app/(app) that
// isn't in APP_PATHS would then show its 404-or-page to signed-out visitors instead of the
// login (requireUser() still protects its data). This keeps the list complete.

const APP_DIR = path.join(root, "src", "app", "(app)");

/** The first URL segment of each route folder in the signed-in app. */
function topLevelRoutes(): string[] {
  return readdirSync(APP_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
    .map((entry) => `/${entry.name}`);
}

describe("signed-in app paths", () => {
  it("cover every route folder in src/app/(app)", () => {
    const routes = topLevelRoutes();
    expect(routes.length).toBeGreaterThan(5);
    expect(routes.filter((route) => !needsSignIn(route))).toEqual([]);
  });

  it("only list folders that exist", () => {
    const routes = new Set(topLevelRoutes());
    expect(APP_PATHS.filter((p) => !routes.has(`/${p.split("/")[1]}`))).toEqual([]);
  });
});
