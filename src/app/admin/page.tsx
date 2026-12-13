import { Suspense } from "react";
import { requireStaff } from "@/server/admin/staff";

// Indicadores (PRD 0006 §4.4). Placeholder until task 4.0.

async function Kpis() {
  await requireStaff();
  return <h1 className="text-heading-h4">Indicadores</h1>;
}

export default function AdminKpisPage() {
  return (
    <Suspense fallback={null}>
      <Kpis />
    </Suspense>
  );
}
