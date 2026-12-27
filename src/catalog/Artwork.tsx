import { Music } from 'lucide-react';
import { useState, type ReactElement, type ReactNode } from 'react';
import { t } from '../i18n';

interface Props {
  readonly src: string | null;
  readonly round: boolean;
  /** Drawn over the picture. */
  readonly children?: ReactNode;
}

/** A cover, over a note that shows while it loads or when there is none. */
export function Artwork({ src, round, children }: Props): ReactElement {
  const [broken, setBroken] = useState<string | null>(null);
  // A video's picture is wider than a cover, and is shown so where there is room.
  const [wide, setWide] = useState<string | null>(null);
  return (
    <span
      className="artwork"
      data-round={round}
      data-wide={(src !== null && src === wide) || undefined}
    >
      <Music aria-hidden />
      {src !== null && src !== broken && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth > naturalHeight * 1.2) setWide(src);
          }}
          onError={() => {
            setBroken(src);
          }}
        />
      )}
      {children}
    </span>
  );
}

export function Explicit(): ReactElement {
  return (
    <span className="explicit" role="img" aria-label={t('Відвертий вміст')}>
      E
    </span>
  );
}
