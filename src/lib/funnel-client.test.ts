// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FUNNEL_PATH, FUNNEL_SESSION_ID, FUNNEL_SESSION_KEY } from "./funnel";
import { funnelSessionId, linkFunnelSession, sendFunnelEvent } from "./funnel-client";

const beacon = vi.fn<(url: string, data?: BodyInit | null) => boolean>(() => true);

beforeEach(() => {
  sessionStorage.clear();
  beacon.mockClear();
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
});

const sent = async () =>
  Promise.all(
    beacon.mock.calls.map(async ([url, data]) => ({
      url,
      body: JSON.parse(await (data as Blob).text()),
    })),
  );

describe("funnelSessionId", () => {
  it("makes one random id per tab, in sessionStorage", () => {
    const id = funnelSessionId();
    expect(id).toMatch(FUNNEL_SESSION_ID);
    expect(funnelSessionId()).toBe(id);
    expect(sessionStorage.getItem(FUNNEL_SESSION_KEY)).toBe(id);
    expect(document.cookie).toBe("");
  });
});

describe("sendFunnelEvent", () => {
  it("sends each event once per tab, with the tab's id", async () => {
    sendFunnelEvent("LANDING_VIEW");
    sendFunnelEvent("LANDING_VIEW");
    sendFunnelEvent("GOOGLE_CLICK");
    const id = funnelSessionId();
    expect(await sent()).toEqual([
      { url: FUNNEL_PATH, body: { name: "LANDING_VIEW", sessionId: id } },
      { url: FUNNEL_PATH, body: { name: "GOOGLE_CLICK", sessionId: id } },
    ]);
  });

  it("falls back to fetch when sendBeacon refuses", () => {
    beacon.mockReturnValueOnce(false);
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    sendFunnelEvent("VIDEO_PLAY");
    expect(fetchMock).toHaveBeenCalledWith(
      FUNNEL_PATH,
      expect.objectContaining({ keepalive: true }),
    );
    vi.unstubAllGlobals();
  });

  it("does nothing when sessionStorage is blocked", () => {
    const spy = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => sendFunnelEvent("LANDING_VIEW")).not.toThrow();
    expect(beacon).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("linkFunnelSession", () => {
  it("sends the tab's id once, and only if the tab has one", async () => {
    linkFunnelSession();
    expect(beacon).not.toHaveBeenCalled();
    const id = funnelSessionId();
    linkFunnelSession();
    linkFunnelSession();
    expect(await sent()).toEqual([{ url: FUNNEL_PATH, body: { link: id } }]);
  });
});
