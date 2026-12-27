// Minimal i18n: ja default, en fallback. Dictionaries stay tiny and local.
export type Locale = "ja" | "en";
export function detectLocale(): Locale {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "en" || q === "ja") return q;
  const saved = localStorage.getItem("tp-lang");
  if (saved === "en" || saved === "ja") return saved;
  return navigator.language.toLowerCase().startsWith("ja") ? "ja" : "en";
}
export function setLocale(l: Locale): void { localStorage.setItem("tp-lang", l); }
export function pick(locale: Locale, ja: string, en: string): string { return locale === "ja" ? ja : en; }
