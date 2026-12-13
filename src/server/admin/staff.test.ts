import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const findUnique = vi.fn();
const notFound = vi.fn(() => {
  // next/navigation's notFound() throws to stop rendering; mimic that.
  throw new Error("NOT_FOUND");
});

vi.mock("../auth/session", () => ({ getCurrentUser }));
vi.mock("../db", () => ({ getDb: () => ({ staffMember: { findUnique } }) }));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const { requireStaff } = await import("./staff");

const user = { id: "u1", email: "ana@pinbox.example", name: "Ana Martins", image: null };

beforeEach(() => {
  getCurrentUser.mockReset();
  findUnique.mockReset();
});

describe("requireStaff", () => {
  it("is a 404 without a session", async () => {
    getCurrentUser.mockResolvedValue(null);
    await expect(requireStaff()).rejects.toThrow("NOT_FOUND");
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("is a 404 for a user without a staff row", async () => {
    getCurrentUser.mockResolvedValue(user);
    findUnique.mockResolvedValue(null);
    await expect(requireStaff()).rejects.toThrow("NOT_FOUND");
  });

  it("returns the staff member, named by email when there's no name", async () => {
    getCurrentUser.mockResolvedValue(user);
    findUnique.mockResolvedValue({ role: "SUPPORT", user: { name: null, email: user.email } });
    expect(await requireStaff()).toEqual({ userId: "u1", name: user.email, role: "SUPPORT" });
  });

  it("is a 404 for SUPPORT where ADMIN is required, and lets ADMIN through", async () => {
    getCurrentUser.mockResolvedValue(user);
    findUnique.mockResolvedValue({
      role: "SUPPORT",
      user: { name: "Ana Martins", email: user.email },
    });
    await expect(requireStaff("ADMIN")).rejects.toThrow("NOT_FOUND");
    findUnique.mockResolvedValue({
      role: "ADMIN",
      user: { name: "Ana Martins", email: user.email },
    });
    expect(await requireStaff("ADMIN")).toMatchObject({ role: "ADMIN", name: "Ana Martins" });
  });
});
