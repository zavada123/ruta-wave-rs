const rules = new Intl.PluralRules('uk');

/** The Ukrainian form of a word for this many: 1 пісня, 2 пісні, 5 пісень. */
export function plural(count: number, one: string, few: string, many: string): string {
  const form = rules.select(count);
  if (form === 'one') return one;
  return form === 'few' ? few : many;
}
