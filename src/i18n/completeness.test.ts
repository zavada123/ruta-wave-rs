import ts from 'typescript';
import { expect, test } from 'vitest';

import { english } from './en';

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.*', '!./**'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const cyrillic = /\p{Script=Cyrillic}/u;

/** What the code calls, such as `t` for `t('Пауза')`. */
function called(node: ts.Node): string | null {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression)
    ? node.expression.text
    : null;
}

/** Whether a literal is the text given to `t`, or one of the forms given to `plural`. */
function translated(node: ts.Node): boolean {
  if (called(node.parent) === 't') {
    return ts.isCallExpression(node.parent) && node.parent.arguments[0] === node;
  }
  let inside: ts.Node = node;
  while (!ts.isArrayLiteralExpression(inside)) {
    if (ts.isSourceFile(inside)) return false;
    inside = inside.parent;
  }
  return called(inside.parent) === 'plural';
}

/** The words a piece of code writes itself; of a template, those outside its values. */
function own(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) return node.text;
  return ts.isTemplateExpression(node)
    ? [node.head, ...node.templateSpans.map((span) => span.literal)]
        .map((part) => part.text)
        .join('{}')
    : null;
}

/** Every text written in the code, and the Ukrainian ones that nothing translates. */
function read(): { readonly used: Set<string>; readonly left: string[] } {
  const used = new Set<string>();
  const left: string[] = [];
  for (const [file, code] of Object.entries(sources)) {
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const written = own(node);
      if (written !== null) {
        if (called(node.parent) === 't') used.add(written);
        if (cyrillic.test(written) && !translated(node)) left.push(`${file}: ${written.trim()}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { used, left };
}

const names = (text: string): string[] => [...text.matchAll(/\{\w+\}/g)].map(([name]) => name);

test('every text of the interface has its English, and no English is left over', () => {
  const { used, left } = read();

  expect(Object.keys(sources).length).toBeGreaterThan(50);
  expect(left).toEqual([]);
  expect(Object.keys(english).filter((key) => !used.has(key))).toEqual([]);
});

test('the English of a text takes the same values', () => {
  const differ = Object.entries(english).filter(
    ([ukrainian, translation]) =>
      names(ukrainian).toSorted().join() !== names(translation).toSorted().join(),
  );

  expect(differ).toEqual([]);
});

test('no English is cut short of how its text ends', () => {
  const ending = (text: string): string => /[.!?…:]?$/.exec(text)?.[0] ?? '';
  const cut = Object.entries(english).filter(
    ([ukrainian, translation]) => ending(ukrainian) !== ending(translation),
  );

  expect(cut).toEqual([]);
});
