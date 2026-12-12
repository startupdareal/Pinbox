import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, hasSessionCookie, isPublicPath, proxy } from "./proxy";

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
    "/configuracoes",
  ])("sends a visitor without a session from %s to /entrar", (path) => {
    const response = proxy(request(path));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/entrar");
  });

  it.each([
    "authjs.session-token=abc",
    "__Secure-authjs.session-token=abc",
    "other=1; authjs.session-token=abc",
  ])("lets a request with a session cookie through (%s)", (cookie) => {
    const response = proxy(request("/quadro", cookie));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores an empty session cookie", () => {
    expect(hasSessionCookie(request("/quadro", "authjs.session-token="))).toBe(false);
  });

  it("ignores other cookies with similar names", () => {
    expect(hasSessionCookie(request("/quadro", "authjs.csrf-token=abc"))).toBe(false);
  });

  it("always lets the login page through", () => {
    expect(proxy(request("/entrar")).headers.get("location")).toBeNull();
    expect(proxy(request("/entrar?error=OAuthCallbackError")).headers.get("location")).toBeNull();
  });

  it("treats only /entrar as public, not lookalikes", () => {
    expect(isPublicPath("/entrar")).toBe(true);
    expect(isPublicPath("/entrarx")).toBe(false);
    // The demo runs on made-up data in the browser.
    expect(isPublicPath("/demo")).toBe(true);
    expect(isPublicPath("/demo/quadro")).toBe(true);
    expect(isPublicPath("/demonstracao")).toBe(false);
    expect(isPublicPath("/quadro")).toBe(false);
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
    "/video/pinbox-reel.mp4",
    "/video/pinbox-reel-poster.jpg",
    "/video/pinbox-reel.pt-BR.vtt",
  ])("skips %s", (path) => {
    expect(matcher.test(path)).toBe(false);
  });
});
