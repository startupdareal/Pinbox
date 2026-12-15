import type { Metadata } from "next";
import { Suspense } from "react";
import { UsersScreen } from "@/components/admin/users/UsersScreen";
import { adminUsersCopy } from "@/lib/admin-copy";
import { parseUsersQuery } from "@/lib/admin-users";
import { requireStaff, staffAccess } from "@/server/admin/staff";
import { searchUsers } from "@/server/admin/users";
import { getDb } from "@/server/db";
import { deleteUser, openUser, resyncUser, setUserFeature } from "./actions";

// Usuários (PRD 0006 §4.5). The staff check comes first, then the SEARCH_USERS row (without
// the search text, D151), then the list. The drawer's data comes from its own action.

export const metadata: Metadata = { title: `${adminUsersCopy.title} · Admin` };

async function Users({
  searchParams,
}: {
  searchParams: PageProps<"/admin/usuarios">["searchParams"];
}) {
  const staff = await requireStaff();
  const query = parseUsersQuery(await searchParams);
  const now = new Date();
  const data = await staffAccess(staff, "SEARCH_USERS", null, () =>
    searchUsers(getDb(), query, now),
  );
  return (
    <UsersScreen
      data={data}
      query={query}
      now={now}
      staffName={staff.name}
      canDelete={staff.role === "ADMIN"}
      canEditFeatures={staff.role === "ADMIN"}
      actions={{ openUser, resyncUser, deleteUser, setUserFeature }}
    />
  );
}

export default function AdminUsersPage({ searchParams }: PageProps<"/admin/usuarios">) {
  return (
    <Suspense fallback={null}>
      <Users searchParams={searchParams} />
    </Suspense>
  );
}
