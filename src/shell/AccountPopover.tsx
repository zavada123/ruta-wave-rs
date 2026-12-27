import { Check, CircleUserRound, History, LoaderCircle, LogOut, Settings } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

import { commands, type AccountMenu, type Identity } from '../bindings';
import { t } from '../i18n';

const unread: AccountMenu = { identities: [], failure: 'unexpected' };

/** The pages that were open belong to whoever was in use; everything is read again. */
function startOver(): void {
  window.localStorage.removeItem('navigation');
  window.location.reload();
}

/** A picture of an account, or a figure where it has none. */
function Photo({ src }: { readonly src: string | null | undefined }): ReactElement {
  if (src === null || src === undefined) return <CircleUserRound aria-hidden />;
  return <img src={src} alt="" referrerPolicy="no-referrer" />;
}

/** Says that the chosen channel is gone, before anything is done as someone else. */
function ChannelLost({ name }: { readonly name: string }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      className="dialog"
      ref={dialog}
      aria-labelledby="lost-heading"
      aria-describedby="lost-message"
      onCancel={(event) => {
        event.preventDefault();
        startOver();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
      }}
    >
      <h2 id="lost-heading">{t('Канал недоступний')}</h2>
      <p id="lost-message">
        {t(
          '«{name}» більше не входить до вашого облікового запису. RutaWave тепер використовує ваш особистий профіль.',
          { name },
        )}
      </p>
      <div className="dialog-actions">
        <button type="button" className="pill prominent" onClick={startOver}>
          {t('Гаразд')}
        </button>
      </div>
    </dialog>
  );
}

/** The account's button in the top bar, and what it opens. */
export function AccountPopover({
  signingOut,
  onHistory,
  onSettings,
  onSignOut,
}: {
  readonly signingOut: boolean;
  readonly onHistory: () => void;
  readonly onSettings: () => void;
  readonly onSignOut: () => void;
}): ReactElement {
  // `null` while it is being read.
  const [menu, setMenu] = useState<AccountMenu | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [switchFailed, setSwitchFailed] = useState(false);

  useEffect(() => {
    let wanted = true;
    commands.accountMenu().then(
      (answer) => {
        if (wanted) setMenu(answer);
      },
      () => {
        if (wanted) setMenu(unread);
      },
    );
    return () => {
      wanted = false;
    };
  }, [attempt]);

  const active = menu?.active ?? null;
  const listed = menu?.identities ?? [];
  // A way back to the personal profile even when the list failed or left it out.
  const rows: readonly Identity[] =
    active !== null && !listed.some((identity) => (identity.pageId ?? null) === null)
      ? [{ name: t('Особистий профіль') }, ...listed]
      : listed;

  function choose(identity: Identity): void {
    const pageId = identity.pageId ?? null;
    if (pageId === active) return;
    setSwitchFailed(false);
    commands.accountSwitch(pageId === null ? null : { pageId, name: identity.name }).then(
      (done) => {
        if (done) startOver();
        else setSwitchFailed(true);
      },
      () => {
        setSwitchFailed(true);
      },
    );
  }

  return (
    <>
      <button
        type="button"
        className="icon avatar"
        aria-label={t('Обліковий запис')}
        popoverTarget="account-menu"
      >
        <Photo src={menu?.account?.avatar} />
      </button>
      <div id="account-menu" className="menu menu-account" popover="auto">
        {menu === null && (
          <p className="account-head" role="status">
            <LoaderCircle className="spin" aria-hidden />
            {t('Завантаження…')}
          </p>
        )}
        {menu !== null && (menu.account ?? null) === null && (
          <div className="account-head">
            <p>{t('Не вдалося завантажити ваш обліковий запис')}</p>
            <button
              type="button"
              className="pill"
              onClick={() => {
                setMenu(null);
                setAttempt(attempt + 1);
              }}
            >
              {t('Повторити')}
            </button>
          </div>
        )}
        {menu?.account && (
          <div className="account-head">
            <Photo src={menu.account.avatar} />
            <h2>{menu.account.name}</h2>
            {typeof menu.account.handle === 'string' && <p>{menu.account.handle}</p>}
          </div>
        )}
        {(rows.length > 1 || active !== null) && (
          <div className="account-identities" role="group" aria-label={t('Профілі')}>
            {rows.map((identity) => {
              const chosen = (identity.pageId ?? null) === active;
              return (
                <button
                  key={identity.pageId ?? 'personal'}
                  type="button"
                  className="row"
                  aria-pressed={chosen}
                  popoverTarget="account-menu"
                  popoverTargetAction="hide"
                  onClick={() => {
                    choose(identity);
                  }}
                >
                  <Photo src={identity.avatar} />
                  <span>{identity.name}</span>
                  {chosen && <Check aria-hidden />}
                </button>
              );
            })}
          </div>
        )}
        {switchFailed && <p role="alert">{t('Не вдалося перемкнути профіль')}</p>}
        <button
          type="button"
          className="row"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onHistory}
        >
          <History aria-hidden />
          {t('Історія')}
        </button>
        <button
          type="button"
          className="row"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onSettings}
        >
          <Settings aria-hidden />
          {t('Налаштування…')}
        </button>
        <button
          type="button"
          className="row"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          disabled={signingOut}
          onClick={onSignOut}
        >
          <LogOut aria-hidden />
          {t('Вийти з облікового запису')}
        </button>
      </div>
      {typeof menu?.lost === 'string' && <ChannelLost name={menu.lost} />}
    </>
  );
}
