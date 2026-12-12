import type { Metadata } from "next";
import { Suspense } from "react";
import { demoCopy } from "@/demo/copy";
import { DemoApp } from "@/demo/DemoApp";

export const metadata: Metadata = {
  title: demoCopy.label,
  description: "O Pinbox com uma caixa de entrada de exemplo: todas as telas, com dados fictícios.",
};

/**
 * The public demo: every screen of the app under /demo, on made-up data. It renders in
 * the browser only (the visitor's changes are in localStorage), so the server sends the
 * loading text and nothing else: no session, database, Gmail or AI provider is involved.
 */
export default function DemoPage({ params }: PageProps<"/demo/[[...path]]">) {
  return (
    <Suspense
      fallback={
        <p aria-busy="true" className="p-10 text-body-m">
          {demoCopy.loading}
        </p>
      }
    >
      <DemoApp params={params} />
    </Suspense>
  );
}
