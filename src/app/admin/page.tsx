import type { Metadata } from "next";
import { Suspense } from "react";
import { KpisScreen } from "@/components/admin/KpisScreen";
import { getEnv } from "@/env";
import { adminCopy } from "@/lib/admin-copy";
import { loadKpis } from "@/server/admin/kpis";
import { requireStaff } from "@/server/admin/staff";
import { parseAdminPeriod } from "@/server/admin/time";

// Indicadores (PRD 0006 §4.4). The staff check and the VIEW_KPIS log row come before any
// number; the numbers themselves are cached for 10 minutes (D150).

export const metadata: Metadata = { title: `${adminCopy.kpis} · Admin` };

async function Kpis({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  const staff = await requireStaff();
  const period = parseAdminPeriod((await searchParams).periodo);
  const metrics = await loadKpis(staff, period);
  const env = getEnv();
  return (
    <KpisScreen
      metrics={metrics}
      cap={env.GOOGLE_USER_CAP}
      oauthTesting={env.GOOGLE_OAUTH_STATUS === "testing"}
    />
  );
}

export default function AdminKpisPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={null}>
      <Kpis searchParams={searchParams} />
    </Suspense>
  );
}
