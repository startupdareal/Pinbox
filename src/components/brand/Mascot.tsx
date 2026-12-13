import Image from "next/image";
import { LogoMark } from "../icons";

/**
 * The Pinbox mascot (PRD 0007 §4.1): a chibi executive covered in lime post-its. The SVGs in
 * public/mascot/ are generated: never edit them by hand, and give a changed file a new name
 * (they are cached for a year).
 *
 * Usage rules, from the design:
 * - Always next to text that says what to do. Never the only carrier of information.
 * - Leave at least half a head of space around it.
 * - On dark backgrounds, place it on a lime or cream circle.
 * - Never on screens about errors with data, account deletion, disconnecting Gmail, or the
 *   admin area: the tone there is serious (tests/guards/mascot-placement.test.ts).
 * - Don't recolor the post-its or the tie.
 * - Below 32 px, use the post-it logo instead of the avatar (this component does it).
 */

export const MASCOT_POSES = {
  principal: {
    file: "mascote-principal.svg",
    width: 400,
    height: 520,
    alt: "Mascote do Pinbox coberto de post-its, com gravata laranja e maleta preta",
  },
  soterrado: {
    file: "mascote-soterrado.svg",
    width: 400,
    height: 520,
    alt: "Mascote do Pinbox soterrado de post-its, com os olhos girando",
  },
  "404": {
    file: "mascote-404.svg",
    width: 400,
    height: 520,
    alt: "Mascote do Pinbox soterrado de post-its, procurando a página",
  },
  "sob-controle": {
    file: "mascote-sob-controle.svg",
    width: 400,
    height: 520,
    alt: "Mascote do Pinbox calmo, segurando um post-it resolvido",
  },
  comemorando: {
    file: "mascote-comemorando.svg",
    width: 400,
    height: 520,
    alt: "Mascote do Pinbox comemorando com os braços para cima",
  },
  avatar: { file: "mascote-avatar.svg", width: 284, height: 284, alt: "Mascote do Pinbox" },
} as const;

export type MascotPose = keyof typeof MASCOT_POSES;

/** Below this width the avatar's face is a smudge: the post-it logo takes its place. */
export const AVATAR_MIN_SIZE = 32;

export function Mascot({
  pose,
  size,
  decorative = false,
  eager = false,
  className,
}: {
  pose: MascotPose;
  /** The width in px; the height follows the file's ratio. Defaults to the file's width. */
  size?: number;
  /** Next to text that already says everything: hidden from screen readers (`alt=""`). */
  decorative?: boolean;
  /** Load right away instead of lazily, for a mascot in the first screenful. */
  eager?: boolean;
  className?: string;
}) {
  const { file, width, height, alt } = MASCOT_POSES[pose];
  const w = size ?? width;
  if (pose === "avatar" && w < AVATAR_MIN_SIZE) {
    if (decorative) return <LogoMark size={w} />;
    return (
      <span role="img" aria-label={alt} className="inline-flex">
        <LogoMark size={w} />
      </span>
    );
  }
  return (
    <Image
      src={`/mascot/${file}`}
      alt={decorative ? "" : alt}
      width={w}
      height={Math.round((w * height) / width)}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      className={className}
    />
  );
}
