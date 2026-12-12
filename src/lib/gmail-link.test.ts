import { describe, expect, it } from "vitest";
import { gmailThreadUrl } from "./gmail-link";

describe("gmailThreadUrl (PRD 0005 req. 27, D91)", () => {
  it("opens the connected account by default (candidate a)", () => {
    expect(gmailThreadUrl("18c2a7f04be91d3e", "voce+pinbox@exemplo.com.br")).toBe(
      "https://mail.google.com/mail/?authuser=voce%2Bpinbox%40exemplo.com.br#all/18c2a7f04be91d3e",
    );
  });

  it("builds the other two candidates for the manual check", () => {
    expect(gmailThreadUrl("abc", "voce@exemplo.com.br", "u-email")).toBe(
      "https://mail.google.com/mail/u/voce%40exemplo.com.br/#all/abc",
    );
    expect(gmailThreadUrl("abc", "voce@exemplo.com.br", "u-0")).toBe(
      "https://mail.google.com/mail/u/0/#all/abc",
    );
  });

  it("falls back to the first account without an address, and encodes the id", () => {
    expect(gmailThreadUrl("a/b c", null)).toBe("https://mail.google.com/mail/u/0/#all/a%2Fb%20c");
  });
});
