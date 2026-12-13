import Link from "next/link";
import type { ReactNode } from "react";
import { adminCopy } from "@/lib/admin-copy";
import { routes } from "@/lib/routes";
import { LogoMark } from "../icons";
import { AdminNav } from "./AdminNav";

/**
 * The staff area's frame (PRD 0006 req. 4, D159): a black sidebar with the orange "Admin"
 * badge, so it's obvious this isn't the user app. Outside the (app) layout.
 */
export function AdminShell({ staffName, children }: { staffName: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-wrap bg-white text-black">
      <nav
        aria-label={adminCopy.navLabel}
        className="surface-dark flex max-w-[280px] flex-[1_1_280px] flex-col gap-10 px-6 py-8"
      >
        <div className="flex items-center gap-2">
          <LogoMark />
          <span className="font-display text-heading-h6">Pinbox</span>
          <span className="ml-1 rounded-m bg-secondary px-2.5 py-0.5 text-body-xss font-bold text-black">
            {adminCopy.badge}
          </span>
        </div>
        <AdminNav />
        <Link
          href={routes.board}
          className="flex min-h-11 items-center gap-3 px-4 text-body-s font-medium text-white no-underline"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {adminCopy.backToApp}
        </Link>
        <div className="mt-auto flex flex-col gap-1 rounded-m bg-[#191919] p-4">
          <span className="text-body-xss font-medium text-gray-700">{adminCopy.team}</span>
          <span className="text-body-s font-bold">{staffName}</span>
          <span className="text-body-xss text-gray-700">{adminCopy.logged}</span>
        </div>
      </nav>
      <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-12 p-10">{children}</main>
    </div>
  );
}
