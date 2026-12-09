import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Ignorados" };

export default function Page() {
  return <PagePlaceholder title="Ignorados" task="6.7" />;
}
