import { useEffect, useState, type ReactElement } from 'react';

import { unreachable } from './account';
import { AccountPanel } from './AccountPanel';
import logoUrl from './assets/logo.svg';
import { commands, type AppInfo } from './bindings';

type Load =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly info: AppInfo }
  | { readonly status: 'failed' };

function versionLine(load: Load): string {
  switch (load.status) {
    case 'loading':
      return 'Запуск…';
    case 'ready':
      return `Версія ${load.info.version}`;
    case 'failed':
      return unreachable;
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
      <img src={logoUrl} alt="" width={96} height={96} />
      <h1>RutaWave</h1>
      <p className="version">{versionLine(load)}</p>
      <AccountPanel />
    </main>
  );
}
