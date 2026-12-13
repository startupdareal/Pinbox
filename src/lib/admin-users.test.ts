import { describe, expect, it } from "vitest";
import {
  emailMatches,
  idPrefixRange,
  parseOpenUser,
  parseUsersQuery,
  shortId,
  usersSearch,
} from "./admin-users";

describe("Usuários URL state (D151, D152)", () => {
  it("reads the search, filter and page, falling back to defaults", () => {
    expect(parseUsersQuery({})).toEqual({ q: "", filter: "todos", page: 1 });
    expect(parseUsersQuery({ q: "  ana ", filtro: "gmail", pagina: "3" })).toEqual({
      q: "ana",
      filter: "gmail",
      page: 3,
    });
    expect(parseUsersQuery({ filtro: "outro", pagina: "-2" })).toMatchObject({
      filter: "todos",
      page: 1,
    });
    expect(parseUsersQuery({ q: "x".repeat(300) }).q).toHaveLength(100);
    expect(parseUsersQuery({ q: ["a", "b"] }).q).toBe("a");
  });

  it("writes the URL without defaults", () => {
    expect(usersSearch({ q: "", filter: "todos", page: 1 })).toBe("");
    expect(usersSearch({ q: "ana souza", filter: "ia", page: 2 })).toBe(
      "?q=ana+souza&filtro=ia&pagina=2",
    );
  });

  it("only takes an ID-shaped ?usuario=", () => {
    const id = "01A26E07-7B92-7199-9AFA-4378D2862D31";
    expect(parseOpenUser({ usuario: id })).toBe(id.toLowerCase());
    expect(parseOpenUser({ usuario: "'; drop table" })).toBeNull();
    expect(parseOpenUser({})).toBeNull();
  });
});

describe("IDs (D155)", () => {
  it("shows 8 characters", () => {
    expect(shortId("01a26e07-7b92-7199-9afa-4378d2862d31")).toBe("01a26e07…");
  });

  it("turns a prefix into the range of IDs that start with it", () => {
    expect(idPrefixRange("01A26E07-7b")).toEqual({
      gte: "01a26e07-7b00-0000-0000-000000000000",
      lte: "01a26e07-7bff-ffff-ffff-ffffffffffff",
    });
    expect(idPrefixRange("ana")).toBeNull();
    expect(idPrefixRange("")).toBeNull();
  });
});

describe("the delete confirmation (D157)", () => {
  it("ignores case and every space", () => {
    expect(emailMatches(" Ana@Exemplo.com ", "ana@exemplo.com")).toBe(true);
    expect(emailMatches("ana @exemplo. com", "ana@exemplo.com")).toBe(true);
    expect(emailMatches("ana@exemplo.co", "ana@exemplo.com")).toBe(false);
    expect(emailMatches("   ", "")).toBe(false);
  });
});
