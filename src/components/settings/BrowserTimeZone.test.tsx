import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserTimeZone } from "./BrowserTimeZone";

const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

afterEach(() => sessionStorage.clear());

describe("BrowserTimeZone (task 10.5)", () => {
  it("sends the browser's zone once per tab session", async () => {
    const action = vi.fn(async () => {});
    const first = render(<BrowserTimeZone action={action} />);
    await waitFor(() => expect(action).toHaveBeenCalledWith(browserZone));
    first.unmount();
    render(<BrowserTimeZone action={action} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("renders nothing and swallows a failed send", async () => {
    const action = vi.fn(async () => {
      throw new Error("offline");
    });
    const { container } = render(<BrowserTimeZone action={action} />);
    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
