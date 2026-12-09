import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Novo quadro" };

export default function Page() {
  return <PagePlaceholder title="Novo quadro" task="9.1" />;
}
