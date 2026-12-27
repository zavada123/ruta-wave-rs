import { ListEnd, ListPlus, ListStart, CircleMinus, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import type { Item } from '../bindings';
import { anchorUnder } from '../menu/place';
import { usePlayer, usePlayerStore } from '../player/context';
import { usePlaylistPrompts } from '../playlists/context';
import { songsOf } from './songs';
import { plural, t } from '../i18n';

const DOUBLE_CLICK_MS = 500;

function BarButton({
  label,
  help,
  Icon,
  disabled = false,
  onPress,
}: {
  readonly label: string;
  readonly help: string;
  readonly Icon: LucideIcon;
  readonly disabled?: boolean;
  readonly onPress: (button: HTMLButtonElement, byKeyboard: boolean) => void;
}): ReactElement {
  return (
    <button
      type="button"
      aria-label={help}
      title={help}
      disabled={disabled}
      onClick={(event) => {
        onPress(event.currentTarget, event.detail === 0);
      }}
    >
      <Icon aria-hidden />
      <span>{label}</span>
    </button>
  );
}

/** What can be done with the picked tracks, from two of them on. */
export function SelectionBar({
  tracks,
  remove,
  onClear,
}: {
  readonly tracks: readonly Item[];
  /** Takes them out of the list; absent where it cannot be. */
  readonly remove?: { readonly help: string; readonly run: () => void } | undefined;
  readonly onClear: () => void;
}): ReactElement | null {
  const store = usePlayerStore();
  const prompts = usePlaylistPrompts();
  // The queue can be changed only when there is one, and not during an advertisement.
  const locked = usePlayer(
    (snapshot) => (snapshot.view?.song ?? null) === null || snapshot.view?.ad === true,
  );
  const several = tracks.length > 1;
  // The bar stays a moment after the pick narrows: the rows under it must not move between the
  // two clicks of a double click.
  const [open, setOpen] = useState(several);
  if (several && !open) setOpen(true);
  useEffect(() => {
    if (several) return undefined;
    const closing = setTimeout(() => {
      setOpen(false);
    }, DOUBLE_CLICK_MS);
    return () => {
      clearTimeout(closing);
    };
  }, [several]);
  if (!open) return null;
  const videoIds = songsOf(tracks);
  const none = videoIds.length === 0;
  const count = tracks.length;
  return (
    <div className="selection-anchor" data-idle={!several} inert={!several}>
      <div className="selection-bar" role="toolbar" aria-label={t('Вибрані пісні')}>
        <strong>
          {plural(
            count,
            [
              `Вибрано ${String(count)} пісню`,
              `Вибрано ${String(count)} пісні`,
              `Вибрано ${String(count)} пісень`,
            ],
            [`${String(count)} song selected`, `${String(count)} songs selected`],
          )}
        </strong>
        <BarButton
          label={t('Далі')}
          help={t('Грати наступною')}
          Icon={ListStart}
          disabled={none || locked}
          onPress={() => {
            store.enqueue({ kind: 'tracks', videoIds }, true);
          }}
        />
        <BarButton
          label={t('Черга')}
          help={t('Додати до черги')}
          Icon={ListEnd}
          disabled={none || locked}
          onPress={() => {
            store.enqueue({ kind: 'tracks', videoIds }, false);
          }}
        />
        <BarButton
          label={t('Плейлист')}
          help={t('Додати до плейлиста…')}
          Icon={ListPlus}
          disabled={none}
          onPress={(button, byKeyboard) => {
            prompts.addTo(videoIds, anchorUnder(button, byKeyboard));
          }}
        />
        {remove && (
          <BarButton
            label={t('Прибрати')}
            help={remove.help}
            Icon={CircleMinus}
            onPress={remove.run}
          />
        )}
        <BarButton label={t('Очистити')} help={t('Очистити')} Icon={X} onPress={onClear} />
      </div>
    </div>
  );
}
