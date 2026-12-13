import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { ToastProvider } from "@/components/ui/Toast";
import { requireStaff } from "@/server/admin/staff";

// The staff-only admin area (PRD 0006). Outside the (app) group, so the user app's sidebar
// and links don't apply (req. 4). Nothing renders before the staff check: the fallback is
// empty, so a non-staff visitor who got past the proxy sees only the 404 (D129).

export const metadata: Metadata = { robots: { index: false, follow: false } };

async function StaffOnly({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  return (
    <ToastProvider>
      <AdminShell staffName={staff.name}>{children}</AdminShell>
    </ToastProvider>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={null}>
      <StaffOnly>{children}</StaffOnly>
    </Suspense>
  );
}
