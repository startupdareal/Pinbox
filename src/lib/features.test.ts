import { describe, expect, it } from "vitest";
import {
  ALL_ON,
  featureDetail,
  featuresWithOff,
  isFeatureName,
  lockedLabel,
  offFeatures,
} from "./features";

describe("features (PRD 0010)", () => {
  it("is all on with nothing off (D233)", () => {
    expect(featuresWithOff([])).toEqual(ALL_ON);
    expect(ALL_ON).toEqual({ followUpNudge: true, boardSuggestions: true });
  });

  it("turns off only what's listed, and lists it back in order", () => {
    const features = featuresWithOff(["BOARD_SUGGESTIONS"]);
    expect(features).toEqual({ followUpNudge: true, boardSuggestions: false });
    expect(offFeatures(features)).toEqual(["BOARD_SUGGESTIONS"]);
    expect(offFeatures(featuresWithOff(["BOARD_SUGGESTIONS", "FOLLOW_UP_NUDGE"]))).toEqual([
      "FOLLOW_UP_NUDGE",
      "BOARD_SUGGESTIONS",
    ]);
  });

  it("names the table's padlock (req. 7)", () => {
    expect(lockedLabel([])).toBeNull();
    expect(lockedLabel(["FOLLOW_UP_NUDGE"])).toBe("cobrança de resposta desativada");
    expect(lockedLabel(["BOARD_SUGGESTIONS"])).toBe("sugestão de quadros desativada");
    expect(lockedLabel(["FOLLOW_UP_NUDGE", "BOARD_SUGGESTIONS"])).toBe(
      "cobrança de resposta e sugestão de quadros desativadas",
    );
  });

  it("writes the access log's detail and nothing else (req. 4)", () => {
    expect(featureDetail("FOLLOW_UP_NUDGE", false)).toBe("FOLLOW_UP_NUDGE=off");
    expect(featureDetail("BOARD_SUGGESTIONS", true)).toBe("BOARD_SUGGESTIONS=on");
  });

  it("accepts only known feature names", () => {
    expect(isFeatureName("FOLLOW_UP_NUDGE")).toBe(true);
    expect(isFeatureName("ADMIN")).toBe(false);
    expect(isFeatureName(null)).toBe(false);
  });
});
