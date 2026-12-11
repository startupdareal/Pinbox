// "Onde erramos?" (PRD 0002 req. 15): the reasons, in the dialog's order, and their
// labels. Browser-safe; the values match the RejectReason enum.

import type { RejectReason } from "@/generated/prisma/enums";

export const REJECT_REASONS = [
  "WRONG_CATEGORY",
  "BAD_SUMMARY",
  "OUT_OF_PERIOD",
] as const satisfies readonly RejectReason[];

export const rejectReasonLabel: Record<RejectReason, string> = {
  WRONG_CATEGORY: "Categorizado errado",
  BAD_SUMMARY: "Resumo não estava bom",
  OUT_OF_PERIOD: "Fora do período selecionado",
};
