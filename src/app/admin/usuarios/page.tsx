import { Suspense } from "react";
import { requireStaff } from "@/server/admin/staff";

// Usuários (PRD 0006 §4.5). Placeholder until task 5.0.

async function Users() {
  await requireStaff();
  return <h1 className="text-heading-h4">Usuários</h1>;
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={null}>
      <Users />
    </Suspense>
  );
}
