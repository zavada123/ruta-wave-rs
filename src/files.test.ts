import { expect, test } from 'vitest';

// Windows takes `Credits.tsx` and `credits.ts` for one name, so an import of one finds the other.
test('no two modules differ only in the case of their names', () => {
  const names = Object.keys(import.meta.glob('./**/*.{ts,tsx}')).map((file) =>
    file.replace(/\.tsx?$/, '').toLowerCase(),
  );

  expect(names).not.toEqual([]);
  expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
});
