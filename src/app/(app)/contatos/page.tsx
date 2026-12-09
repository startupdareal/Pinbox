import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Contatos" };

export default function Page() {
  return <PagePlaceholder title="Contatos" task="8.3" />;
}
