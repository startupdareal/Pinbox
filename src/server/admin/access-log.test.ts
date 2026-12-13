import { describe, expect, it } from "vitest";
import { clientIp, truncateIp } from "./access-log";

describe("truncateIp", () => {
  it.each([
    ["203.0.113.57", "203.0.113.0"],
    [" 10.1.2.3 ", "10.1.2.0"],
    ["::ffff:203.0.113.57", "203.0.113.0"],
    ["2001:db8:85a3:8d3:1319:8a2e:370:7348", "2001:db8:85a3::"],
    ["2001:0db8:0000::1", "2001:db8:0::"],
    ["[2001:db8::1]", "2001:db8:0::"],
    ["fe80::1%eth0", "fe80:0:0::"],
    ["::1", "0:0:0::"],
  ])("%s → %s", (raw, truncated) => {
    expect(truncateIp(raw)).toBe(truncated);
  });

  it.each([null, undefined, "", "unknown", "300.1.1.1", "1.2.3"])("%s → null", (raw) => {
    expect(truncateIp(raw)).toBeNull();
  });
});

describe("clientIp", () => {
  const headers = (entries: Record<string, string>) => new Headers(entries);

  it("takes the first x-forwarded-for hop", () => {
    expect(clientIp(headers({ "x-forwarded-for": "203.0.113.57, 10.0.0.1" }))).toBe("203.0.113.57");
  });

  it("falls back to x-real-ip, then null", () => {
    expect(clientIp(headers({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIp(headers({}))).toBeNull();
  });
});
