import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Seu quadro" };

export default function Page() {
  return <PagePlaceholder title="Seu quadro" task="6.3" />;
}
