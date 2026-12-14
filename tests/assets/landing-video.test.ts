import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VIDEO, VIDEO_DURATION } from "@/components/auth/landing-video";

// The landing page's video files (PRD 0003 Tech. §7): a missing or broken asset fails CI
// instead of a blank player on /entrar.

const PUBLIC = path.resolve(__dirname, "../../public");

type Asset = { file: string; kind: "mp4" | "jpeg" | "vtt" };

/** The files the page points at (PRD 0009 req. 1, D221). */
const ASSETS: Asset[] = [
  { file: VIDEO.src.slice(1), kind: "mp4" },
  { file: VIDEO.poster.slice(1), kind: "jpeg" },
  { file: VIDEO.captions.slice(1), kind: "vtt" },
];

/** The movie's length in seconds, from the MP4's `mvhd` box (versions 0 and 1). */
function mp4Duration(bytes: Buffer): number {
  const at = bytes.indexOf("mvhd", 0, "latin1");
  if (at < 0) throw new Error("no mvhd box");
  const version = bytes[at + 4];
  return version === 1
    ? Number(bytes.readBigUInt64BE(at + 28)) / bytes.readUInt32BE(at + 24)
    : bytes.readUInt32BE(at + 20) / bytes.readUInt32BE(at + 16);
}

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
    expect(problem({ file: "video/pinbox-reel-v3.pt-BR.vtt", kind: "mp4" })).toBe(
      "video/pinbox-reel-v3.pt-BR.vtt is not a mp4 file",
    );
    expect(problem({ file: "video/pinbox-reel-v3.mp4", kind: "vtt" })).toBe(
      "video/pinbox-reel-v3.mp4 is not a vtt file",
    );
  });

  it("is as long as VIDEO_DURATION says, so no chapter points past the end (D231)", () => {
    const seconds = mp4Duration(readFileSync(path.join(PUBLIC, VIDEO.src)));
    expect(seconds).toBeGreaterThanOrEqual(VIDEO_DURATION);
    expect(seconds).toBeLessThan(VIDEO_DURATION + 0.5);
  });

  it("no longer ships the old cut (D221)", () => {
    for (const old of ["pinbox-reel.mp4", "pinbox-reel-poster.jpg", "pinbox-reel.pt-BR.vtt"])
      expect(existsSync(path.join(PUBLIC, "video", old))).toBe(false);
  });
});
