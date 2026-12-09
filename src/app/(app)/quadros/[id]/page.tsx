import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Quadro personalizado" };

export default function Page() {
  return <PagePlaceholder title="Quadro personalizado" task="9.3" />;
}
