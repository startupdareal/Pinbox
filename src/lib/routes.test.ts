import { describe, expect, it } from "vitest";
import { demoBaseOf, routes, sidebarSection } from "./routes";

describe("sidebarSection", () => {
  it.each([
    ["/quadro", { kind: "board" }],
    ["/quadro/ignorados", { kind: "board" }],
    ["/conversa/abc", { kind: "board" }], // conversation pages keep "Quadro" active
    ["/contatos", { kind: "contacts" }],
    ["/configuracoes", { kind: "settings" }],
    ["/stats", { kind: "stats" }],
    ["/agenda", { kind: "agenda" }],
    ["/agenda/0193-event/ics", { kind: "agenda" }],
    ["/quadros/novo", { kind: "new-board" }],
    ["/quadros/0193-board", { kind: "custom-board", boardId: "0193-board" }],
    ["/entrar", { kind: "none" }],
    ["/", { kind: "none" }],
    ["/quadrox", { kind: "none" }], // a prefix alone isn't a match
  ])("%s → %o", (path, expected) => {
    expect(sidebarSection(path)).toEqual(expected);
  });
});

describe("routes", () => {
  it("builds dynamic paths, encoding the id", () => {
    expect(routes.conversation("18c2f0a")).toBe("/conversa/18c2f0a");
    expect(routes.customBoard("a b")).toBe("/quadros/a%20b");
    expect(sidebarSection(routes.customBoard("a b"))).toEqual({
      kind: "custom-board",
      boardId: "a b",
    });
  });
});

describe("the two demos (PRD 0010)", () => {
  it("knows each prefix, and not look-alikes", () => {
    expect(demoBaseOf("/demo")).toBe("/demo");
    expect(demoBaseOf("/demo/quadro")).toBe("/demo");
    expect(demoBaseOf("/demo-free")).toBe("/demo-free");
    expect(demoBaseOf("/demo-free/admin/usuarios")).toBe("/demo-free");
    expect(demoBaseOf("/demox")).toBeNull();
    expect(demoBaseOf("/quadro")).toBeNull();
  });

  it("marks the sidebar the same under /demo-free", () => {
    expect(sidebarSection("/demo-free/contatos")).toEqual({ kind: "contacts" });
    expect(sidebarSection("/demo-free/quadros/b1")).toEqual({
      kind: "custom-board",
      boardId: "b1",
    });
  });
});
