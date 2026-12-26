import { commands, type BrowseTarget, type Entity, type Shelf } from '../bindings';
import type { Source } from '../catalog/pageStore';
import { unseen } from '../catalog/sources';

export interface EntityData {
  readonly entity: Entity;
  /** What the site shows below a playlist; asked for after its last track. */
  readonly related: readonly Shelf[];
}

/** Where a page goes on: the next rows, then what comes below them. */
function nextOf(entity: Entity): string | null {
  switch (entity.kind) {
    case 'playlist':
      return entity.continuation ?? entity.related ?? null;
    case 'podcast':
      return entity.continuation ?? null;
    case 'album':
    case 'artist':
      return null;
  }
}

export const entitySource: Source<BrowseTarget, EntityData> = {
  async first(target) {
    const reply = await commands.entity(target);
    if (reply.kind === 'failed') return reply;
    const data = { entity: reply.entity, related: [] };
    return { kind: 'loaded', data, next: nextOf(reply.entity) };
  },
  async more(token, data) {
    const { entity } = data;
    if (entity.kind === 'playlist' && token === entity.related) {
      const reply = await commands.browseMore(token);
      if (reply.kind === 'failed') return reply;
      return { kind: 'loaded', data: { ...data, related: reply.page.shelves }, next: null };
    }
    if (entity.kind !== 'playlist' && entity.kind !== 'podcast') {
      return { kind: 'failed', reason: 'unexpected' };
    }
    const list = entity.kind === 'playlist' ? 'tracks' : 'episodes';
    const reply = await commands.listMore(list, token);
    if (reply.kind === 'failed') return reply;
    const rows = entity.kind === 'playlist' ? entity.tracks : entity.episodes;
    const fresh = unseen(rows, reply.part.items);
    // A list that repeats itself has ended.
    const continuation = fresh.length === 0 ? null : (reply.part.continuation ?? null);
    const grown: Entity =
      entity.kind === 'playlist'
        ? { ...entity, continuation, tracks: [...rows, ...fresh] }
        : { ...entity, continuation, episodes: [...rows, ...fresh] };
    return { kind: 'loaded', data: { ...data, entity: grown }, next: nextOf(grown) };
  },
};
