import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Configurações" };

export default function Page() {
  return <PagePlaceholder title="Configurações" task="10.1" />;
}
