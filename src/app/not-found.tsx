import type { Metadata } from "next";
import { displayFontVariables } from "./not-found-fonts";

// The root 404 (PRD 0007 §4.2). Bare for now: task 2.2 checks where its fonts end up.

export const metadata: Metadata = { title: "Página não encontrada" };

export default function NotFound() {
  return (
    <main className={displayFontVariables}>
      <p style={{ fontFamily: "var(--font-mono-label)" }}>ERRO 404 · PÁGINA NÃO ENCONTRADA</p>
      <p style={{ fontFamily: "var(--font-marker)" }}>404</p>
      <h1>
        <span style={{ fontFamily: "var(--font-serif-italic)" }}>Desculpa,</span>{" "}
        <span style={{ fontFamily: "var(--font-grotesque)" }}>mas não tem</span>{" "}
        <span style={{ fontFamily: "var(--font-shrikhand)" }}>nada aqui.</span>
      </h1>
      <p style={{ fontFamily: "var(--font-hand)" }}>juro que procurei em todos os post-its…</p>
    </main>
  );
}
