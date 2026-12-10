import { describe, expect, it } from "vitest";
import { knownTimeZones, timeZoneLabel, timeZoneOptions } from "./time-zones";

describe("time zone options (task 10.5)", () => {
  it("lists Brazil first with the design's names, then the rest alphabetically", () => {
    const options = timeZoneOptions(
      ["Europe/Lisbon", "America/Sao_Paulo", "America/Argentina/Buenos_Aires", "America/Manaus"],
      "America/Sao_Paulo",
    );
    expect(options.map((o) => o.label)).toEqual([
      "Brasília (GMT-3)",
      "Manaus (GMT-4)",
      "Fernando de Noronha (GMT-2)",
      "Rio Branco (GMT-5)",
      "America/Argentina/Buenos Aires",
      "Europe/Lisbon",
    ]);
  });

  it("always includes the current zone, even one the list lacks", () => {
    const options = timeZoneOptions(["Europe/Lisbon"], "America/Buenos_Aires");
    expect(options.map((o) => o.value)).toContain("America/Buenos_Aires");
  });

  it("labels zones without underscores", () => {
    expect(timeZoneLabel("America/Rio_Branco")).toBe("Rio Branco (GMT-5)");
    expect(timeZoneLabel("America/New_York")).toBe("America/New York");
  });

  it("knows the zones the app offers", () => {
    const known = knownTimeZones();
    for (const zone of [
      "America/Sao_Paulo",
      "America/Manaus",
      "America/Noronha",
      "America/Rio_Branco",
    ]) {
      expect(known).toContain(zone);
    }
  });
});
