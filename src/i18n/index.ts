import { english } from './en';
import { language } from './language';

export { language, type Language } from './language';

/** A text of the interface: itself in Ukrainian, and the key to its English. */
export type Text = keyof typeof english;

/** The names between braces in a text. */
type Names<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Names<Rest>
  : never;

/** What a text has to be given: nothing, or a value for each of its names. */
type Values<S extends string> = [Names<S>] extends [never]
  ? []
  : [values: Readonly<Record<Names<S>, string | number>>];

/** The text in the language of the interface. */
export function t<K extends Text>(key: K, ...[values]: Values<K>): string {
  const text: string = language === 'en' ? english[key] : key;
  if (values === undefined) return text;
  const given: Readonly<Record<string, string | number>> = values;
  return text.replace(/\{(\w+)\}/g, (kept: string, name: string) => String(given[name] ?? kept));
}

const ukrainianRules = new Intl.PluralRules('uk');
const englishRules = new Intl.PluralRules('en');

/**
 * The form of a word for this many: 1 пісня, 2 пісні, 5 пісень; 1 song, 2 songs.
 */
export function plural(
  count: number,
  [one, few, many]: readonly [one: string, few: string, many: string],
  [single, several]: readonly [one: string, other: string],
): string {
  if (language === 'en') return englishRules.select(count) === 'one' ? single : several;
  const form = ukrainianRules.select(count);
  if (form === 'one') return one;
  return form === 'few' ? few : many;
}
