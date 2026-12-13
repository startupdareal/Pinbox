"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { adminCopy } from "@/lib/admin-copy";
import { routes } from "@/lib/routes";
import { SegmentedControl } from "../ui/SegmentedControl";

const PERIODS = [7, 30, 90] as const;

/** 7, 30 or 90 dias, kept in `?periodo=` (req. 13). */
export function PeriodControl({ period }: { period: (typeof PERIODS)[number] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  return (
    <SegmentedControl
      label={adminCopy.period}
      hideLabel
      options={PERIODS.map((days) => ({ value: days, label: adminCopy.periodLabel(days) }))}
      value={period}
      onChange={(next) =>
        startTransition(() => router.push(`${routes.admin}?periodo=${next}`, { scroll: false }))
      }
    />
  );
}
