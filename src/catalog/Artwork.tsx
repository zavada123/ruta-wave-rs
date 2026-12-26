import { Music } from 'lucide-react';
import { useState, type ReactElement } from 'react';

interface Props {
  readonly src: string | null;
  readonly round: boolean;
}

/** A cover, over a note that shows while it loads or when there is none. */
export function Artwork({ src, round }: Props): ReactElement {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className="artwork" data-round={round}>
      <Music aria-hidden />
      {src !== null && src !== broken && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => {
            setBroken(src);
          }}
        />
      )}
    </span>
  );
}

export function Explicit(): ReactElement {
  return (
    <span className="explicit" role="img" aria-label="Відвертий вміст">
      E
    </span>
  );
}
