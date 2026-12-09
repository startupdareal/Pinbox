import { describe, expect, it } from "vitest";
import { APP_NAME } from "@/lib/app-info";

describe("smoke", () => {
  it("resolves the @/ path alias and runs TypeScript", () => {
    expect(APP_NAME).toBe("Pinbox");
  });
});
