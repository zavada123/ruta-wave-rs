import { commands, type Item, type Rating } from '../bindings';
import type { Listed } from '../player/ratings';
import { plural } from '../i18n';

function videoIdOf({ target }: Item): string[] {
  return target.kind === 'song' ? [target.videoId] : [];
}

/** Every track of a page, reading its list on to the end. */
export async function everyTrack(
  rows: readonly Item[],
  continuation: string | null,
): Promise<Listed> {
  const videoIds = rows.flatMap(videoIdOf);
  const asked = new Set<string>();
  let token = continuation;
  while (token !== null && !asked.has(token)) {
    asked.add(token);
    const reply = await commands.listMore('tracks', token);
    if (reply.kind === 'failed') return { videoIds, complete: false };
    if (reply.part.items.length === 0) break;
    videoIds.push(...reply.part.items.flatMap(videoIdOf));
    token = reply.part.continuation ?? null;
  }
  return { videoIds, complete: true };
}

/** Whether a liked song has stopped being liked since the list came. */
export function unliked({ target }: Item, chosen: ReadonlyMap<string, Rating>): boolean {
  if (target.kind !== 'song') return false;
  const rating = chosen.get(target.videoId);
  return rating !== undefined && rating !== 'like';
}

/** "117 пісень • 7+ годин" with `gone` fewer songs; unchanged where no count can be read. */
export function recounted(details: string, gone: number): string {
  if (gone === 0) return details;
  const [first = '', ...rest] = details.split(' • ');
  const count = /^(\d{1,3}(?:[,. \u{a0}\u{202f}]\d{3})+|\d+)[ \u{a0}]\p{L}+$/u.exec(first)?.[1];
  if (count === undefined) return details;
  const left = Number(count.replaceAll(/\D/g, '')) - gone;
  return [
    `${String(left)} ${plural(left, ['пісня', 'пісні', 'пісень'], ['song', 'songs'])}`,
    ...rest,
  ].join(' • ');
}
