import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendFunnelEvent = vi.fn();
const linkFunnelSession = vi.fn();
vi.mock("@/lib/funnel-client", () => ({ sendFunnelEvent, linkFunnelSession }));

const { FunnelBeacon, FunnelLink } = await import("./FunnelBeacon");
const { PendingGoogleButton } = await import("./PendingGoogleButton");
const { LandingView } = await import("./LandingView");

beforeEach(() => {
  sendFunnelEvent.mockClear();
  linkFunnelSession.mockClear();
});

describe("funnel events in the landing page (PRD 0006 req. 6)", () => {
  it("FunnelBeacon sends its event on mount", () => {
    render(<FunnelBeacon event="CONSENT_DENIED" />);
    expect(sendFunnelEvent).toHaveBeenCalledWith("CONSENT_DENIED");
  });

  it("FunnelLink links the tab after sign-in", () => {
    render(<FunnelLink />);
    expect(linkFunnelSession).toHaveBeenCalledTimes(1);
  });

  it("the landing page sends LANDING_VIEW", () => {
    render(<LandingView action={vi.fn()} />);
    expect(sendFunnelEvent).toHaveBeenCalledWith("LANDING_VIEW");
  });

  it("the Google button sends GOOGLE_CLICK", () => {
    render(
      <form onSubmit={(event) => event.preventDefault()}>
        <PendingGoogleButton label="Continuar com o Google" />
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Continuar com o Google" }));
    expect(sendFunnelEvent).toHaveBeenCalledWith("GOOGLE_CLICK");
  });

  it("the video sends VIDEO_PLAY when it plays and VIDEO_COMPLETE at 54 s (D224)", () => {
    const { container } = render(<LandingView action={vi.fn()} />);
    const video = container.querySelector("video")!;
    fireEvent.play(video);
    expect(sendFunnelEvent).toHaveBeenCalledWith("VIDEO_PLAY");
    Object.defineProperty(video, "currentTime", { value: 53.9, configurable: true });
    fireEvent.timeUpdate(video);
    expect(sendFunnelEvent).not.toHaveBeenCalledWith("VIDEO_COMPLETE");
    Object.defineProperty(video, "currentTime", { value: 54, configurable: true });
    fireEvent.timeUpdate(video);
    expect(sendFunnelEvent).toHaveBeenCalledWith("VIDEO_COMPLETE");
  });
});
