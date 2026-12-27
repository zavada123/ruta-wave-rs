import { commands, type Item, type PodcastSection } from '../bindings';
import type { Source } from '../catalog/pageStore';
import { unseen } from '../catalog/sources';

export interface PodcastPart {
  readonly section: PodcastSection;
  readonly items: Item[];
}

export const podcastSections = [
  'shows',
  'episodes',
  'channels',
] as const satisfies readonly PodcastSection[];

/** The parts of the podcasts page. Each is fetched, and fails, on its own. */
export const podcastsSource: Source<PodcastSection, PodcastPart> = {
  async first(section) {
    const reply = await commands.podcasts(section);
    if (reply.kind === 'failed') return reply;
    return {
      kind: 'loaded',
      data: { section, items: reply.page.items },
      next: reply.page.continuation ?? null,
    };
  },
  async more(token, data) {
    const reply = await commands.podcastsMore(data.section, token);
    if (reply.kind === 'failed') return reply;
    const items = unseen(data.items, reply.page.items);
    return {
      kind: 'loaded',
      data: { ...data, items: [...data.items, ...items] },
      next: items.length === 0 ? null : (reply.page.continuation ?? null),
    };
  },
};
