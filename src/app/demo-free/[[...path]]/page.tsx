import type { Metadata } from "next";
import { Suspense } from "react";
import { demoCopy } from "@/demo/copy";
import { DemoApp } from "@/demo/DemoApp";

export const metadata: Metadata = {
  title: demoCopy.freeLabel,
  description:
    "O Pinbox de exemplo numa conta com a cobrança de resposta e a sugestão de quadros desativadas pela equipe.",
};

/**
 * The demo for an account with both features off (PRD 0010): the same screens as /demo,
 * its own saved state. In the browser only, like /demo.
 */
export default function DemoFreePage({ params }: PageProps<"/demo-free/[[...path]]">) {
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
