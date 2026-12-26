import { ChartLine, ListMusic, Smile, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import type { Route } from '../navigation';
import { sectionInfo, type Section } from '../sections';

interface Props {
  readonly section: Section;
  readonly route: Route | null;
  readonly signedIn: boolean;
  readonly onOpen: (route: Route) => void;
  readonly onSignIn: () => void;
}

const tiles: readonly {
  readonly route: Route;
  readonly title: string;
  readonly icon: LucideIcon;
}[] = [
  { route: { kind: 'newReleases' }, title: 'Нові релізи', icon: ListMusic },
  { route: { kind: 'charts' }, title: 'Чарти', icon: ChartLine },
  { route: { kind: 'moods' }, title: 'Настрої та жанри', icon: Smile },
];

function routeTitle(route: Route): string {
  switch (route.kind) {
    case 'search':
      return `Пошук: ${route.query}`;
    case 'newReleases':
      return 'Нові релізи';
    case 'charts':
      return 'Чарти';
    case 'moods':
      return 'Настрої та жанри';
  }
}

function Pending(): ReactElement {
  return <p className="pending">Цей розділ ще в роботі.</p>;
}

function GuestScreen({
  message,
  onSignIn,
}: {
  readonly message: string;
  readonly onSignIn: () => void;
}): ReactElement {
  return (
    <div className="guest">
      <h1>Насолоджуйтеся улюбленою музикою</h1>
      <p>{message}</p>
      <button type="button" className="pill" onClick={onSignIn}>
        Увійти
      </button>
    </div>
  );
}

export function Page({ section, route, signedIn, onOpen, onSignIn }: Props): ReactElement {
  if (route !== null) {
    return (
      <>
        <h1>{routeTitle(route)}</h1>
        <Pending />
      </>
    );
  }
  const { title } = sectionInfo[section];
  switch (section) {
    case 'home':
      return (
        <>
          <h1 className="hidden-title">{title}</h1>
          <Pending />
        </>
      );
    case 'explore':
      return (
        <>
          <h1 className="hidden-title">{title}</h1>
          <div className="tiles">
            {tiles.map(({ route: target, title: label, icon: Icon }) => (
              <button
                key={target.kind}
                type="button"
                className="tile"
                onClick={() => {
                  onOpen(target);
                }}
              >
                <Icon aria-hidden />
                {label}
              </button>
            ))}
          </div>
          <Pending />
        </>
      );
    case 'library':
    case 'podcasts':
      if (!signedIn) {
        return (
          <GuestScreen
            message={
              section === 'library'
                ? 'Увійдіть, щоб бачити плейлисти, пісні, альбоми та виконавців в одному місці.'
                : 'Увійдіть, щоб бачити збережені подкасти та епізоди на потім.'
            }
            onSignIn={onSignIn}
          />
        );
      }
      return (
        <>
          <h1>{title}</h1>
          <Pending />
        </>
      );
  }
}
