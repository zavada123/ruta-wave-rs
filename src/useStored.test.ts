import { afterEach, expect, test } from 'vitest';

import { keepStored } from './useStored';

afterEach(() => {
  window.localStorage.clear();
});

test('the choices survive the clearing of a sign-out, the pages do not', () => {
  window.localStorage.setItem('chartsCountry', 'UA');
  window.localStorage.setItem('navigation', '{}');
  const restore = keepStored(['navigation']);
  window.localStorage.clear();
  restore();
  expect(window.localStorage.getItem('chartsCountry')).toBe('UA');
  expect(window.localStorage.getItem('navigation')).toBeNull();
});
