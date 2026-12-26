import { useEffect, useState, type ReactElement } from 'react';

import { commands, type AppInfo } from './bindings';

type Load =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly info: AppInfo }
  | { readonly status: 'failed' };

function statusLine(load: Load): string {
  switch (load.status) {
    case 'loading':
      return 'Запуск…';
    case 'ready':
      return `Версія ${load.info.version}`;
    case 'failed':
      return 'Інтерфейс не може зв’язатися з програмою.';
  }
}

export function App(): ReactElement {
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    commands.appInfo().then(
      (info) => {
        if (active) setLoad({ status: 'ready', info });
      },
      () => {
        if (active) setLoad({ status: 'failed' });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <main>
      <h1>RutaWave</h1>
      <p role="status">{statusLine(load)}</p>
    </main>
  );
}
