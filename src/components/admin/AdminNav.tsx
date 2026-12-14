"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminCopy } from "@/lib/admin-copy";
import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";

/** The two admin links; the current one is lime with aria-current (req. 4). */
export function AdminNav() {
  const pathname = usePathname();
  // Built while rendering: in the demo, the routes start with /demo.
  const links = [
    { href: routes.admin, label: adminCopy.kpis, icon: <ChartIcon /> },
    { href: routes.adminUsers, label: adminCopy.users, icon: <PeopleIcon /> },
  ];
  return (
    <ul className="flex flex-col gap-2">
      {links.map((link) => {
        const current = pathname === link.href;
        return (
          <li key={link.href}>
            <Link
              href={link.href}
              aria-current={current ? "page" : undefined}
              className={cx(
                "flex min-h-12 items-center gap-3 rounded-m px-4 text-body-m font-medium no-underline",
                current ? "bg-primary text-black" : "text-white hover:bg-[#191919]",
              )}
            >
              {link.icon}
              {link.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ChartIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 20h16" />
      <path d="M7 16v-4" />
      <path d="M12 16V6" />
      <path d="M17 16v-7" />
    </svg>
  );
}

function PeopleIcon() {
  return (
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
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21c0-4 3-6 7-6s7 2 7 6" />
      <path d="M16 4a4 4 0 0 1 0 8" />
      <path d="M22 21c0-3-2-5-4-5.5" />
    </svg>
  );
}
