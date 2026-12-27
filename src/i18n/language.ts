/** The languages the interface speaks. */
export type Language = 'uk' | 'en';

declare global {
  interface Window {
    /** Set by the Rust side before any script of the page runs. */
    readonly __rwLanguage?: unknown;
  }
}

/** The language of this run; a change of the setting takes effect at the next start. */
export const language: Language = window.__rwLanguage === 'en' ? 'en' : 'uk';
