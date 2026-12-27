import { commands, type EnqueueRequest } from '../bindings';
import type { Drag } from './payload';

/** What adding the dropped things to the queue asks for; an album card's page names its list. */
export async function requestOfDrag({ videoIds, list }: Drag): Promise<EnqueueRequest | null> {
  if (videoIds.length > 0) return { kind: 'tracks', videoIds: [...videoIds] };
  if (list === null) return null;
  if (list.kind === 'playlist') return { kind: 'list', playlistId: list.playlistId };
  const reply = await commands.entity({ browseId: list.browseId, params: null });
  if (reply.kind !== 'loaded' || reply.entity.kind !== 'album') return null;
  const playlistId = reply.entity.header.play?.playlistId ?? null;
  return playlistId === null ? null : { kind: 'list', playlistId };
}
