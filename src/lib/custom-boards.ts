// Custom boards' goal (PRD req. 42): rules shared by the form and the server action.

export const GOAL_MIN = 10;
export const GOAL_MAX = 500;
/** A board's name: the LLM's (9.2) or the user's (9.5). */
export const NAME_MAX = 40;
/** Until the build job names it (9.2). */
export const PLACEHOLDER_BOARD_NAME = "Novo quadro";

/** "Ideias para começar": click to fill the box (the design's three). */
export const exampleGoals = [
  "Acompanhar a mudança de apartamento em janeiro",
  "Fechar as renovações de contrato até o fim do ano",
  "Contratar duas pessoas para o time de engenharia",
] as const;

export const goalErrors = {
  tooShort: `Escreva pelo menos ${GOAL_MIN} caracteres.`,
  tooLong: `Use no máximo ${GOAL_MAX} caracteres.`,
} as const;

/** The goal as stored: trimmed, with runs of spaces and blank lines collapsed. */
export function cleanGoal(text: string): string {
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Why the goal can't be used, or null. Counts the cleaned text. */
export function goalError(text: string): string | null {
  const length = cleanGoal(text).length;
  if (length < GOAL_MIN) return goalErrors.tooShort;
  if (length > GOAL_MAX) return goalErrors.tooLong;
  return null;
}

export const nameErrors = {
  empty: "Dê um nome ao quadro.",
  tooLong: `Use no máximo ${NAME_MAX} caracteres.`,
} as const;

/** The name as stored: one line, spaces collapsed. */
export function cleanName(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Why the name can't be used, or null. */
export function nameError(text: string): string | null {
  const length = cleanName(text).length;
  if (length === 0) return nameErrors.empty;
  if (length > NAME_MAX) return nameErrors.tooLong;
  return null;
}

/** When the LLM can't name the board: the goal's first words. */
export function nameFromGoal(goal: string): string {
  const words = goal
    .replace(/[.,;:!?]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  const name = words.join(" ").slice(0, NAME_MAX).trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : PLACEHOLDER_BOARD_NAME;
}
