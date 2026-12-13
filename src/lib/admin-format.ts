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

const parts = (at: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: ADMIN_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

const previousDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** "09:41", in São Paulo time. */
export function formatTime(at: Date): string {
  return parts(at).time;
}

/** "19/10/2026", in São Paulo time. */
export function formatDate(at: Date): string {
  const { day } = parts(at);
  return `${formatDayMonth(day)}/${day.slice(0, 4)}`;
}

/** "Último acesso" (req. 27): "Hoje, 09:12", "Ontem" or "05/12"; "—" when never. */
export function formatSeen(at: Date | null, now: Date): string {
  if (!at) return NO_DATA;
  const { day, time } = parts(at);
  const today = parts(now).day;
  if (day === today) return `Hoje, ${time}`;
  if (day === previousDay(today)) return "Ontem";
  return formatDayMonth(day);
}

/** "Última sincronização": "há 2 min" within the hour, then "Hoje, 08:10" or "05/12, 18:20". */
export function formatSyncedAt(at: Date | null, now: Date): string {
  if (!at) return NO_DATA;
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes >= 0 && minutes < 60) return minutes < 1 ? "agora" : `há ${minutes} min`;
  const { day, time } = parts(at);
  return day === parts(now).day ? `Hoje, ${time}` : `${formatDayMonth(day)}, ${time}`;
}

/** An error code with its time (D153): "gmail_unauthorized · 05/12 18:21". */
export function formatErrorCode(code: string, at: Date | null): string {
  if (!at) return code;
  const { day, time } = parts(at);
  return `${code} · ${formatDayMonth(day)} ${time}`;
}
