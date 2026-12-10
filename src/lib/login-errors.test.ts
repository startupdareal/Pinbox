import { describe, expect, it } from "vitest";
import {
  cameFromDisconnect,
  GMAIL_NOT_GRANTED,
  hasGmailReadonly,
  loginProblem,
} from "./login-errors";

describe("loginProblem", () => {
  it.each([
    [GMAIL_NOT_GRANTED, "gmail-declined"], // unticked the Gmail permission
    ["OAuthCallbackError", "gmail-declined"], // "Cancelar" on Google's screen (access_denied)
    ["AccessDenied", "failed"],
    ["OAuthAccountNotLinked", "failed"],
    ["Configuration", "failed"],
    ["MissingCSRF", "failed"],
    ["<script>alert(1)</script>", "failed"], // unknown text maps to fixed copy, never shown
  ])("%s → %s", (error, expected) => {
    expect(loginProblem(error)).toBe(expected);
  });

  it.each([undefined, "", ["OAuthCallbackError", "x"], 42])("%o → no problem", (error) => {
    expect(loginProblem(error)).toBeNull();
  });
});

describe("hasGmailReadonly", () => {
  it("accepts a grant that includes gmail.readonly, in any order", () => {
    expect(
      hasGmailReadonly(
        "https://www.googleapis.com/auth/gmail.readonly openid https://www.googleapis.com/auth/userinfo.email",
      ),
    ).toBe(true);
  });

  it.each([
    ["only sign-in scopes", "openid https://www.googleapis.com/auth/userinfo.email"],
    ["a similar but different scope", "openid https://www.googleapis.com/auth/gmail.metadata"],
    [
      "a scope that merely contains the text",
      "openid xhttps://www.googleapis.com/auth/gmail.readonlyx",
    ],
    ["an empty grant", ""],
    ["no grant", undefined],
  ])("rejects %s", (_, scope) => {
    expect(hasGmailReadonly(scope)).toBe(false);
  });
});

describe("cameFromDisconnect (task 10.2)", () => {
  it("is true only for ?desconectado=1", () => {
    expect(cameFromDisconnect("1")).toBe(true);
    expect(cameFromDisconnect(undefined)).toBe(false);
    expect(cameFromDisconnect("0")).toBe(false);
    expect(cameFromDisconnect(["1"])).toBe(false);
  });
});
