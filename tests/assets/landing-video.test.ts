import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The landing page's video files (PRD 0003 Tech. §7): a missing or broken asset fails CI
// instead of a blank player on /entrar.

const PUBLIC = path.resolve(__dirname, "../../public");

type Asset = { file: string; kind: "mp4" | "jpeg" | "vtt" };

const ASSETS: Asset[] = [
  { file: "video/pinbox-reel.mp4", kind: "mp4" },
  { file: "video/pinbox-reel-poster.jpg", kind: "jpeg" },
  { file: "video/pinbox-reel.pt-BR.vtt", kind: "vtt" },
];

/** What is wrong with one asset, or null: missing, empty, or not the kind of file it says. */
function problem({ file, kind }: Asset, root = PUBLIC): string | null {
  const full = path.join(root, file);
  if (!existsSync(full)) return `${file} is missing`;
  const bytes = readFileSync(full);
  if (bytes.length === 0) return `${file} is empty`;
  const ok =
    kind === "mp4"
      ? bytes.subarray(4, 8).toString("latin1") === "ftyp"
      : kind === "jpeg"
        ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : bytes.toString("utf8").replace(/^﻿/, "").startsWith("WEBVTT");
  return ok ? null : `${file} is not a ${kind} file`;
}

describe("landing video assets", () => {
  it.each(ASSETS)("public/$file exists and is a $kind file", (asset) => {
    expect(problem(asset)).toBeNull();
  });

  it("reports a missing or mislabeled file", () => {
    expect(problem({ file: "video/nope.mp4", kind: "mp4" })).toBe("video/nope.mp4 is missing");
    expect(problem({ file: "video/pinbox-reel.pt-BR.vtt", kind: "mp4" })).toBe(
      "video/pinbox-reel.pt-BR.vtt is not a mp4 file",
    );
    expect(problem({ file: "video/pinbox-reel.mp4", kind: "vtt" })).toBe(
      "video/pinbox-reel.mp4 is not a vtt file",
    );
  });
});
