// Languages: texts in the code are in Italian, and are the keys of the translations.
// Each file in src/lingue is one more language: it shows up in the settings by itself.
import * as en from "./en";
import { settings } from "./settings";
import { choose, engineText, reader, shape as strip, translate, type Language } from "./translate";

const files = import.meta.glob<Language>("./lingue/*.ts", { eager: true });
const all: Record<string, Language> = { en, ...Object.fromEntries(Object.entries(files).map(([path, l]) => [path.replace(/^.*\/|\.ts$/g, ""), l])) };

/** Code and name of every available language. */
export const LANGUAGES: [code: string, name: string][] = Object.entries(all).map(([code, l]) => [code, l.NAME]);

const spoken = navigator.languages ?? [navigator.language];
/** Set at startup: it changes by reloading the window. */
export const lang = choose(settings.language, spoken, LANGUAGES.map(([code]) => code));
/** Where to look for a translation: a missing text is shown in English. */
const chain = lang === "it" || lang === "en" ? [all[lang]] : [all[lang], en];

/** Dates and times follow the system's regional variant, if the language is the same. */
export const locale = spoken.find((l) => l.split("-")[0] === lang) ?? (lang === "en" ? "en-GB" : lang);
document.documentElement.lang = lang;

/** Translates a text: tr("Salva") or tr`Eliminare ${nome}?`. */
export function tr(text: string): string;
export function tr(parts: TemplateStringsArray, ...values: unknown[]): string;
export function tr(text: string | TemplateStringsArray, ...values: unknown[]): string {
  return translate(typeof text === "string" ? text : text.reduce((a, p, i) => `${a}{${i - 1}}${p}`), values, chain, lang);
}

const read = reader(Object.keys(en.ENGINE));
/** Translates a message from the engine, which arrives already composed. */
export const engine = (message: unknown): string => (lang === "it" ? String(message) : engineText(String(message), read, chain));
/** Translates a message from the engine that arrives as a fixed text and its values. */
export const engineStep = (text: string, values: string[]) => (chain.find((l) => l.ENGINE[text])?.ENGINE[text] ?? text).replace(/\{(\d)\}/g, (_, i) => values[+i]);
/** A message from the engine without addresses, names and other values. */
export const shape = (message: string) => strip(message, read);
