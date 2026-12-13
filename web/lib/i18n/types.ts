export type AppLocaleId =
  | "zh-CN"
  | "zh-TW"
  | "zh-HK"
  | "en"
  | "ja"
  | "ko"
  | "de"
  | "es"
  | "fr"
  | "ru";

export type NonDefaultLocaleId = Exclude<AppLocaleId, "zh-CN">;

export const APP_LOCALE_KEY = "luoyue-ui-locale";
export const DEFAULT_APP_LOCALE: AppLocaleId = "zh-CN";
export const APP_LOCALE_CHANGE_EVENT = "luoyue-locale-change";

export type AppLocaleOption = {
  id: AppLocaleId;
  /** Native display name — always rendered untranslated so users can recognize their own language. */
  nativeName: string;
  /** Compact script/region pill (e.g. CN, TW, HK, EN, JP...). */
  codeBadge: string;
  /** Short button label for compact top-bar pickers. */
  shortLabel: string;
  /** BCP 47 tag for <html lang="...">. */
  htmlLang: string;
  /** Whether the locale uses full-width CJK punctuation (e.g. ：). */
  cjkPunctuation: boolean;
};

export const APP_LOCALE_OPTIONS: readonly AppLocaleOption[] = [
  {
    id: "zh-CN",
    nativeName: "简体中文",
    codeBadge: "CN",
    shortLabel: "简中",
    htmlLang: "zh-CN",
    cjkPunctuation: true,
  },
  {
    id: "zh-TW",
    nativeName: "繁體中文（台灣）",
    codeBadge: "TW",
    shortLabel: "繁中·台",
    htmlLang: "zh-TW",
    cjkPunctuation: true,
  },
  {
    id: "zh-HK",
    nativeName: "繁體中文（香港）",
    codeBadge: "HK",
    shortLabel: "繁中·港",
    htmlLang: "zh-HK",
    cjkPunctuation: true,
  },
  {
    id: "en",
    nativeName: "English",
    codeBadge: "EN",
    shortLabel: "EN",
    htmlLang: "en",
    cjkPunctuation: false,
  },
  {
    id: "ja",
    nativeName: "日本語",
    codeBadge: "JP",
    shortLabel: "日本語",
    htmlLang: "ja",
    cjkPunctuation: true,
  },
  {
    id: "ko",
    nativeName: "한국어",
    codeBadge: "KR",
    shortLabel: "한국어",
    htmlLang: "ko",
    cjkPunctuation: false,
  },
  {
    id: "de",
    nativeName: "Deutsch",
    codeBadge: "DE",
    shortLabel: "DE",
    htmlLang: "de",
    cjkPunctuation: false,
  },
  {
    id: "es",
    nativeName: "Español",
    codeBadge: "ES",
    shortLabel: "ES",
    htmlLang: "es",
    cjkPunctuation: false,
  },
  {
    id: "fr",
    nativeName: "Français",
    codeBadge: "FR",
    shortLabel: "FR",
    htmlLang: "fr",
    cjkPunctuation: false,
  },
  {
    id: "ru",
    nativeName: "Русский",
    codeBadge: "RU",
    shortLabel: "RU",
    htmlLang: "ru",
    cjkPunctuation: false,
  },
] as const;

export type LocaleDictionary = {
  exact: Record<string, string>;
  templates: ReadonlyArray<readonly [string, string]>;
};

const VALID_LOCALE_IDS = new Set<string>(APP_LOCALE_OPTIONS.map((item) => item.id));

export function resolveAppLocale(value: unknown): AppLocaleId {
  if (typeof value !== "string") return DEFAULT_APP_LOCALE;
  const trimmed = value.trim();
  if (VALID_LOCALE_IDS.has(trimmed)) {
    return trimmed as AppLocaleId;
  }
  const lower = trimmed.toLowerCase();
  if (lower === "zh-tw" || lower === "zh-hant-tw") return "zh-TW";
  if (lower === "zh-hk" || lower === "zh-mo" || lower === "zh-hant-hk") return "zh-HK";
  if (lower === "zh" || lower === "zh-cn" || lower === "zh-hans" || lower === "zh-hans-cn") return "zh-CN";
  if (lower.startsWith("en")) return "en";
  if (lower.startsWith("ja")) return "ja";
  if (lower.startsWith("ko")) return "ko";
  if (lower.startsWith("de")) return "de";
  if (lower.startsWith("es")) return "es";
  if (lower.startsWith("fr")) return "fr";
  if (lower.startsWith("ru")) return "ru";
  return DEFAULT_APP_LOCALE;
}

export function getAppLocaleOption(locale: AppLocaleId): AppLocaleOption {
  return APP_LOCALE_OPTIONS.find((item) => item.id === locale) ?? APP_LOCALE_OPTIONS[0];
}

export function readAppLocale(storage?: Pick<Storage, "getItem"> | null): AppLocaleId {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    return resolveAppLocale(store?.getItem(APP_LOCALE_KEY));
  } catch {
    return DEFAULT_APP_LOCALE;
  }
}

export const APP_LOCALE_INIT_SCRIPT = `(() => {
  try {
    const raw = localStorage.getItem("${APP_LOCALE_KEY}");
    const valid = ${JSON.stringify(APP_LOCALE_OPTIONS.map((item) => item.id))};
    const locale = raw && valid.includes(raw) ? raw : "${DEFAULT_APP_LOCALE}";
    document.documentElement.lang = locale;
    document.documentElement.dataset.locale = locale;
  } catch {}
})();`;
