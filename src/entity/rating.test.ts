import { describe, expect, it } from 'vitest';

import { ratedMessage } from '../player/ratings';
import { recounted } from './rating';

describe('recounted', () => {
  it('takes the songs gone out of the count and says it right', () => {
    expect(recounted('117 пісень • 7+ годин', 1)).toBe('116 пісень • 7+ годин');
    expect(recounted('1 204 songs • 80 hours', 2)).toBe('1202 пісні • 80 hours');
    expect(recounted('22 пісні', 1)).toBe('21 пісня');
  });

  it('leaves alone what it cannot read', () => {
    expect(recounted('Багато пісень', 1)).toBe('Багато пісень');
    expect(recounted('5 пісень', 0)).toBe('5 пісень');
  });
});

describe('ratedMessage', () => {
  const done = { limited: false, complete: true };

  it('counts in the right form', () => {
    expect(ratedMessage('like', 1, 1, done)).toBe('Вподобано 1 пісню');
    expect(ratedMessage('like', 3, 3, done)).toBe('Вподобано 3 пісні');
    expect(ratedMessage('dislike', 5, 5, done)).toBe('Не сподобалося 5 пісень');
    expect(ratedMessage('dislike', 21, 21, done)).toBe('Не сподобалася 21 пісня');
  });

  it('says how much was not done and why', () => {
    expect(ratedMessage('like', 2, 3, done)).toBe('Вподобано 2 з 3 пісень');
    expect(ratedMessage('like', 500, 1201, done)).toBe('Вподобано 500 з 1201 пісні');
    expect(ratedMessage('like', 2, 2, { limited: false, complete: false })).toBe(
      'Вподобано 2 пісні. Решту не вдалося завантажити',
    );
    expect(ratedMessage('like', 1, 9, { limited: true, complete: true })).toBe(
      'Вподобано 1 з 9 пісень. YouTube Music обмежує запити, спробуйте пізніше',
    );
  });
});
