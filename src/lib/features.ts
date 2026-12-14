// Features staff can turn off for one user (PRD 0010). Shared by the server, the admin and
// the app: plain data, no database.

/** The `Feature` enum's values (prisma/schema.prisma). */
export const FEATURES = ["FOLLOW_UP_NUDGE", "BOARD_SUGGESTIONS"] as const;
export type FeatureName = (typeof FEATURES)[number];

/** What the app reads: `true` = on. Pages pass these booleans down (PRD 0010 §7). */
export type Features = { followUpNudge: boolean; boardSuggestions: boolean };

/** No row means on (D233). */
export const ALL_ON: Features = { followUpNudge: true, boardSuggestions: true };

export const FEATURE_KEY: Record<FeatureName, keyof Features> = {
  FOLLOW_UP_NUDGE: "followUpNudge",
  BOARD_SUGGESTIONS: "boardSuggestions",
};

export const isFeatureName = (value: unknown): value is FeatureName =>
  FEATURES.includes(value as FeatureName);

/** The features with these turned off; everything else on. */
export function featuresWithOff(off: readonly FeatureName[]): Features {
  const features = { ...ALL_ON };
  for (const name of off) features[FEATURE_KEY[name]] = false;
  return features;
}

/** The names turned off, in FEATURES order. */
export function offFeatures(features: Features): FeatureName[] {
  return FEATURES.filter((name) => !features[FEATURE_KEY[name]]);
}

/** The admin drawer's rows (req. 5) and the words for the table's padlock (req. 7). */
export const featureCopy: Record<
  FeatureName,
  { label: string; description: string; inSentence: string }
> = {
  FOLLOW_UP_NUDGE: {
    label: "Cobrança de resposta",
    description: "Botão Cobrar e a mensagem pronta nos post-its Aguardando.",
    inSentence: "cobrança de resposta",
  },
  BOARD_SUGGESTIONS: {
    label: "Sugestão de quadros por IA",
    description: "Botão Sugerir quadros na barra lateral.",
    inSentence: "sugestão de quadros",
  },
};

/**
 * The padlock's name in the users table (req. 7): "cobrança de resposta desativada", or
 * "cobrança de resposta e sugestão de quadros desativadas". Null when everything is on.
 */
export function lockedLabel(off: readonly FeatureName[]): string | null {
  if (off.length === 0) return null;
  const names = off.map((name) => featureCopy[name].inSentence);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
  return `${list} ${names.length === 1 ? "desativada" : "desativadas"}`;
}

/** `AdminAccessLog.detail` for SET_FEATURE (req. 4): "FOLLOW_UP_NUDGE=off". */
export const featureDetail = (feature: FeatureName, enabled: boolean): string =>
  `${feature}=${enabled ? "on" : "off"}`;

/** The error a locked action returns (req. 12, 16). */
export const FEATURE_LOCKED = "FEATURE_LOCKED";

/**
 * Where "Assine agora" and "suporte" go (D236, D242): read on the server and passed down
 * as props. Null when the variable isn't set.
 */
export type Contact = { upgradeUrl: string | null; supportEmail: string | null };

export const NO_CONTACT: Contact = { upgradeUrl: null, supportEmail: null };

/** The subject of the e-mail "Assine agora" opens while there is no upgrade page (D236). */
export const UPGRADE_SUBJECT = "Quero assinar o Pinbox";

/** "Assine agora": the upgrade page, else an e-mail to support, else nothing (req. 19). */
export function upgradeHref(contact: Contact): string | null {
  if (contact.upgradeUrl) return contact.upgradeUrl;
  if (contact.supportEmail) {
    return `mailto:${contact.supportEmail}?subject=${encodeURIComponent(UPGRADE_SUBJECT)}`;
  }
  return null;
}

/** What the user sees when a feature is off (req. 9, 11, 14). */
export const lockedCopy = {
  upgrade: "Assine agora",
  card: "Cobrança de resposta desativada",
  nudge: "Cobrar",
  nudgeLabel: "Cobrar resposta, bloqueado: desativado na sua conta",
  nudgeSnackbar: "A cobrança de resposta está desativada na sua conta.",
  suggest: "Sugerir quadros",
  suggestTitle: "Desativado na sua conta",
  suggestLabel: "Sugerir quadros, bloqueado: desativado na sua conta",
  suggestNote: "A sugestão de quadros está desativada na sua conta.",
  /** "Fale com o suporte do Pinbox para reativar.", "suporte" a link when there is an e-mail. */
  supportBefore: "Fale com o ",
  support: "suporte",
  supportAfter: " do Pinbox para reativar.",
} as const;
