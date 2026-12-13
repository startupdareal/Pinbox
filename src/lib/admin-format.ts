// pt-BR numbers for the admin area (PRD 0006 §4.4). "—" stands for "no data".

export const NO_DATA = "—";
const LOCALE = "pt-BR";
const ADMIN_TIME_ZONE = "America/Sao_Paulo";

/** 1240 → "1.240". */
export function formatCount(n: number): string {
  return new Intl.NumberFormat(LOCALE).format(n);
}

/** "N pessoas" / "1 pessoa". */
export function formatPeople(n: number): string {
  return `${formatCount(n)} ${n === 1 ? "pessoa" : "pessoas"}`;
}

/** 0.948 → "94,8%"; 0.6 → "60%". Null → "—". */
export function formatPercent(share: number | null, decimals = 1): string {
  if (share === null) return NO_DATA;
  const value = Math.round(share * 100 * 10 ** decimals) / 10 ** decimals;
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: decimals }).format(value)}%`;
}

/** +3, −2 (a real minus sign), 0. */
export function formatChange(n: number): string {
  if (n > 0) return `+${formatCount(n)}`;
  if (n < 0) return `−${formatCount(-n)}`;
  return "0";
}

/** 1.3 → "1,3". */
export function formatDecimal(n: number, decimals = 1): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

/** Minutes as "14 min" or "1h 05min" (D144); "2h 35min" for Tempo de volta. */
export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return NO_DATA;
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  return `${hours}h ${String(total % 60).padStart(2, "0")}min`;
}

/** Short waits: "1,8 min" (sync delay). */
export function formatShortMinutes(minutes: number | null): string {
  return minutes === null ? NO_DATA : `${formatDecimal(minutes)} min`;
}

/** Milliseconds as "3,2 s". */
export function formatSeconds(ms: number | null): string {
  return ms === null ? NO_DATA : `${formatDecimal(ms / 1000)} s`;
}

/** Days as "2,1 dias" / "1,0 dia". */
export function formatDays(days: number | null): string {
  if (days === null) return NO_DATA;
  return `${formatDecimal(days)} ${days === 1 ? "dia" : "dias"}`;
}

/** Tokens as "41 mil" above 1,000, else the number. */
export function formatTokens(n: number | null): string {
  if (n === null) return NO_DATA;
  if (n < 1000) return formatCount(Math.round(n));
  return `${formatCount(Math.round(n / 1000))} mil`;
}

/** "Atualizado às 09:40", in São Paulo time. */
export function formatUpdatedAt(iso: string): string {
  const time = new Intl.DateTimeFormat(LOCALE, {
    timeZone: ADMIN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
  return `Atualizado às ${time}`;
}

/** "2026-10-19" → "19/10". */
export function formatDayMonth(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}
