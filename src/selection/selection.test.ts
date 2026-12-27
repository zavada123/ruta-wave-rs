import { describe, expect, it } from 'vitest';

import { clicked, everything, moved, nothing, type Selection } from './selection';

const order = ['a', 'b', 'c', 'd', 'e'];

function keys({ keys }: Selection): string[] {
  return order.filter((key) => keys.has(key));
}

describe('clicking', () => {
  it('picks one row alone, adds and takes with Ctrl', () => {
    const one = clicked(nothing, 'b', 'only', order);
    expect(keys(one)).toEqual(['b']);
    const two = clicked(one, 'd', 'toggle', order);
    expect(keys(two)).toEqual(['b', 'd']);
    expect(keys(clicked(two, 'b', 'toggle', order))).toEqual(['d']);
    expect(keys(clicked(two, 'e', 'only', order))).toEqual(['e']);
  });

  it('spans from the anchor with Shift, either way', () => {
    const anchored = clicked(nothing, 'c', 'only', order);
    const down = clicked(anchored, 'e', 'extend', order);
    expect(keys(down)).toEqual(['c', 'd', 'e']);
    expect(keys(clicked(down, 'a', 'extend', order))).toEqual(['a', 'b', 'c']);
    expect(keys(clicked(nothing, 'd', 'extend', order))).toEqual(['d']);
  });
});

describe('moving', () => {
  it('lands on an end, steps without wrapping and spans with Shift', () => {
    expect(keys(moved(nothing, false, false, order))).toEqual(['a']);
    expect(keys(moved(nothing, true, false, order))).toEqual(['e']);
    const b = clicked(nothing, 'b', 'only', order);
    const spanned = moved(moved(b, false, true, order), false, true, order);
    expect(keys(spanned)).toEqual(['b', 'c', 'd']);
    expect(keys(moved(spanned, true, true, order))).toEqual(['b', 'c']);
    expect(keys(moved(clicked(nothing, 'a', 'only', order), true, false, order))).toEqual(['a']);
  });
});

describe('everything', () => {
  it('takes every row', () => {
    expect(keys(everything(order))).toEqual(order);
  });
});
