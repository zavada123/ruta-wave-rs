import { commands } from '../bindings';
import type { BrowseTarget, EnqueueRequest, Entity, Item, PlayRequest } from '../bindings';
import { playRequestOf, requestOfWatch } from '../player/items';

async function load(page: BrowseTarget): Promise<Entity | null> {
  const reply = await commands.entity(page);
  return reply.kind === 'loaded' ? reply.entity : null;
}

/** The list an album or a playlist plays; an album card may not name it, so its page is asked. */
async function listOf({ target }: Item): Promise<string | null> {
  if (target.kind === 'playlist') {
    return target.playlistId ?? target.page.browseId.replace(/^VL/, '');
  }
  if (target.kind !== 'album') return null;
  const named = target.playlistId ?? null;
  if (named !== null) return named;
  const entity = await load(target.page);
  return entity?.kind === 'album' ? (entity.header.play?.playlistId ?? null) : null;
}

/** What plays an item: itself, or for a show its latest episode. */
export async function playOf(item: Item): Promise<PlayRequest | null> {
  const direct = playRequestOf(item);
  if (direct !== null) return direct;
  const { target } = item;
  if (target.kind === 'podcast') {
    const entity = await load(target.page);
    if (entity?.kind !== 'podcast') return null;
    const latest = entity.episodes.find((episode) => episode.available);
    return latest === undefined ? null : playRequestOf(latest);
  }
  const playlistId = await listOf(item);
  return playlistId === null ? null : { kind: 'list', playlistId, params: null };
}

/** The radio that starts from an item: the site's mixes have these names. */
export async function radioOf(item: Item): Promise<PlayRequest | null> {
  const { target } = item;
  if (target.kind === 'song') {
    const { videoId } = target;
    return { kind: 'track', videoId, playlistId: `RDAMVM${videoId}` };
  }
  if (target.kind === 'artist') {
    const entity = await load(target.page);
    return entity?.kind === 'artist' ? requestOfWatch(entity.artist.radio) : null;
  }
  const playlistId = await listOf(item);
  return playlistId === null
    ? null
    : { kind: 'list', playlistId: `RDAMPL${playlistId}`, params: null };
}

/** An artist's or a list's songs in a random order: only its page says how to ask for that. */
export async function shuffleOf({ target }: Item): Promise<PlayRequest | null> {
  if (target.kind !== 'artist' && target.kind !== 'playlist' && target.kind !== 'album') {
    return null;
  }
  const entity = await load(target.page);
  if (entity === null || entity.kind === 'podcast') return null;
  return entity.kind === 'artist'
    ? requestOfWatch(entity.artist.shuffle)
    : (requestOfWatch(entity.header.shuffle) ?? requestOfWatch(entity.header.play));
}

/** What adding an item to the queue asks for. */
export async function enqueueOf(item: Item): Promise<EnqueueRequest | null> {
  const { target } = item;
  if (target.kind === 'song' || target.kind === 'episode') {
    return { kind: 'tracks', videoIds: [target.videoId] };
  }
  const playlistId = await listOf(item);
  return playlistId === null ? null : { kind: 'list', playlistId };
}
