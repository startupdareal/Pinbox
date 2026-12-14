import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const isStaffSessionToken = vi.fn();
vi.mock("@/server/admin/proxy-staff", () => ({ isStaffSessionToken }));

const { config, hasSessionCookie, needsSignIn, proxy, NOT_FOUND_PATH } = await import("./proxy");

// Braces: a function returned from beforeEach would run as its teardown.
beforeEach(() => {
  isStaffSessionToken.mockReset();
});

function request(path: string, cookie?: string) {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: cookie ? { cookie } : {},
  });
}

describe("proxy", () => {
  it.each([
    "/quadro",
    "/quadro/ignorados",
    "/conversa/t1",
    "/contatos",
    "/quadros/novo",
    "/quadros/b1",
    "/configuracoes",
    "/stats",
    "/agenda",
    "/agenda/e1/ics",
  ])("sends a visitor without a session from %s to /entrar", async (path) => {
    const response = await proxy(request(path));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/entrar");
  });

  it.each([
    "authjs.session-token=abc",
    "__Secure-authjs.session-token=abc",
    "other=1; authjs.session-token=abc",
  ])("lets a request with a session cookie through (%s)", async (cookie) => {
    const response = await proxy(request("/quadro", cookie));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores an empty session cookie", () => {
    expect(hasSessionCookie(request("/quadro", "authjs.session-token="))).toBe(false);
  });

  it("ignores other cookies with similar names", () => {
    expect(hasSessionCookie(request("/quadro", "authjs.csrf-token=abc"))).toBe(false);
  });

  it("always lets the login page through", async () => {
    expect((await proxy(request("/entrar"))).headers.get("location")).toBeNull();
    expect(
      (await proxy(request("/entrar?error=OAuthCallbackError"))).headers.get("location"),
    ).toBeNull();
  });

  it("lets anyone read the privacy page (D158) and open the demo", async () => {
    for (const path of ["/privacidade", "/demo", "/demo/quadro"]) {
      expect((await proxy(request(path))).headers.get("location")).toBeNull();
    }
  });

  it.each(["/uma-rota-que-nao-existe", "/quadrox", "/a/b/c", "/_nao-encontrado"])(
    "lets a visitor without a session reach the 404 for %s (PRD 0007, D171)",
    async (path) => {
      const response = await proxy(request(path));
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    },
  );

  it("asks for a session on the app's pages only, not look-alikes", () => {
    expect(needsSignIn("/quadro")).toBe(true);
    expect(needsSignIn("/quadro/ignorados")).toBe(true);
    expect(needsSignIn("/conversa/t1")).toBe(true);
    expect(needsSignIn("/quadrox")).toBe(false);
    expect(needsSignIn("/entrar")).toBe(false);
    expect(needsSignIn("/privacidade")).toBe(false);
    // The demo shows the same screens on made-up data, in the browser.
    expect(needsSignIn("/demo/quadro")).toBe(false);
    // /admin has its own rule (D129).
    expect(needsSignIn("/admin")).toBe(false);
  });
});

describe("proxy matcher", () => {
  // Next compiles the matcher with path-to-regexp; as a plain regex it behaves the same
  // for these paths.
  const matcher = new RegExp(`^${config.matcher[0]}$`);

  it.each(["/", "/quadro", "/conversa/abc", "/entrar", "/quadros/0193-x"])("runs on %s", (path) => {
    expect(matcher.test(path)).toBe(true);
  });

  it.each([
    "/api/auth/callback/google", // Auth.js must handle its own callback
    "/api/auth/session",
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/favicon.ico",
    // The landing page's video, poster and captions load signed out (PRD 0003 Tech. §7).
    "/video/pinbox-reel-v3.mp4",
    "/video/pinbox-reel-v3-poster.jpg",
    "/video/pinbox-reel-v3.pt-BR.vtt",
  ])("skips %s", (path) => {
    expect(matcher.test(path)).toBe(false);
  });
});

describe("proxy: /admin (PRD 0006 req. 2, D129)", () => {
  const notFound = "http://localhost:3000" + NOT_FOUND_PATH;
  const rewrittenTo = (response: Response) => response.headers.get("x-middleware-rewrite");

  it.each(["/admin", "/admin/usuarios", "/admin/usuarios?q=ana"])(
    "rewrites %s to the 404 without a session cookie, and reads nothing",
    async (path) => {
      const response = await proxy(request(path));
      expect(rewrittenTo(response)).toBe(notFound);
      expect(response.headers.get("location")).toBeNull();
      expect(isStaffSessionToken).not.toHaveBeenCalled();
    },
  );

  it("rewrites to the 404 for a session that isn't staff (or expired)", async () => {
    isStaffSessionToken.mockResolvedValue(false);
    const response = await proxy(request("/admin", "authjs.session-token=abc"));
    expect(isStaffSessionToken).toHaveBeenCalledWith("abc");
    expect(rewrittenTo(response)).toBe(notFound);
  });

  it("rewrites to the 404 when the check fails", async () => {
    isStaffSessionToken.mockImplementation(async () => {
      throw new Error("db down");
    });
    const response = await proxy(request("/admin", "__Secure-authjs.session-token=abc"));
    expect(isStaffSessionToken).toHaveBeenCalledWith("abc");
    expect(rewrittenTo(response)).toBe(notFound);
  });

  it("lets staff through", async () => {
    isStaffSessionToken.mockResolvedValue(true);
    const response = await proxy(request("/admin/usuarios", "authjs.session-token=abc"));
    expect(rewrittenTo(response)).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("doesn't treat look-alike paths as admin", async () => {
    // An unknown address like any other: the 404, without a staff lookup (D171).
    const response = await proxy(request("/administracao"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(isStaffSessionToken).not.toHaveBeenCalled();
  });
});
