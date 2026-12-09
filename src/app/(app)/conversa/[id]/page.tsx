import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Resumo da conversa" };

export default function Page() {
  return <PagePlaceholder title="Resumo da conversa" task="7.2" />;
}
