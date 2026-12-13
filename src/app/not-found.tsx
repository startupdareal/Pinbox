import type { Metadata } from "next";
import { NotFoundView } from "@/components/not-found/NotFoundView";
import { displayFontVariables } from "./not-found-fonts";

// The root 404 (PRD 0007 §4.2): every address no route matches, and every notFound() with
// no closer not-found.tsx, including /admin for anyone who isn't staff (D129, D172). Static,
// so the response keeps its 404 status. Next adds the noindex tag to 404s by itself (D175).
// The display fonts are imported here only (D173).

export const metadata: Metadata = { title: "Página não encontrada" };

export default function NotFound() {
  return (
    <div className={displayFontVariables}>
      <NotFoundView />
    </div>
  );
}
