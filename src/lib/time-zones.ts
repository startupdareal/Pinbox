// "Fuso horário" options (PRD req. 54; task 10.5). Brazil's zones come first with the
// design's names; every other zone follows by its IANA name. The full list comes from the
// server's Intl, passed down as a prop, so server and browser render the same options.

/** Brazil's four offsets (no daylight saving since 2019), as in the design. */
export const BRAZIL_TIME_ZONES = [
  { value: "America/Sao_Paulo", label: "Brasília (GMT-3)" },
  { value: "America/Manaus", label: "Manaus (GMT-4)" },
  { value: "America/Noronha", label: "Fernando de Noronha (GMT-2)" },
  { value: "America/Rio_Branco", label: "Rio Branco (GMT-5)" },
] as const;

/** "America/Argentina/Buenos_Aires" → "America/Argentina/Buenos Aires". */
export function timeZoneLabel(zone: string): string {
  return BRAZIL_TIME_ZONES.find((z) => z.value === zone)?.label ?? zone.replaceAll("_", " ");
}

/**
 * Brazil first, then the rest alphabetically. The current zone is always there, even when
 * this runtime lists it under another name (e.g. a browser's alias).
 */
export function timeZoneOptions(all: readonly string[], current: string) {
  const brazil = new Set<string>(BRAZIL_TIME_ZONES.map((z) => z.value));
  const others = [...new Set([...all, current])]
    .filter((zone) => zone && !brazil.has(zone))
    .sort((a, b) => a.localeCompare(b));
  return [
    ...BRAZIL_TIME_ZONES.map(({ value, label }) => ({ value, label })),
    ...others.map((value) => ({ value, label: timeZoneLabel(value) })),
  ];
}

/** Every IANA zone this runtime knows. */
export function knownTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}
