import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Notices, NOTICE_TIME, UNDO_TIME } from './notices';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function deferred() {
  return { undo: vi.fn(), commit: vi.fn() };
}

describe('the message over the bar', () => {
  it('leaves by itself, sooner when there is nothing to take back', async () => {
    const notices = new Notices();
    notices.show('Посилання скопійовано');
    await vi.advanceTimersByTimeAsync(NOTICE_TIME);
    expect(notices.snapshot()).toBeNull();

    const later = deferred();
    notices.show('Прибрано', later);
    await vi.advanceTimersByTimeAsync(UNDO_TIME - 1);
    expect(later.commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(later.commit).toHaveBeenCalledOnce();
    expect(notices.snapshot()).toBeNull();
  });

  it('does not carry out what was taken back', async () => {
    const notices = new Notices();
    const later = deferred();
    notices.show('Прибрано', later);
    notices.undo();
    notices.undo();
    await vi.advanceTimersByTimeAsync(UNDO_TIME);
    expect(later.undo).toHaveBeenCalledOnce();
    expect(later.commit).not.toHaveBeenCalled();
  });

  it('carries out what waited when another message takes its place', () => {
    const notices = new Notices();
    const first = deferred();
    notices.show('Прибрано', first);
    notices.show('Інше повідомлення');
    expect(first.commit).toHaveBeenCalledOnce();
    expect(notices.snapshot()?.undoable).toBe(false);
  });

  it('waits while it is held, for as long as was left', async () => {
    const notices = new Notices();
    const later = deferred();
    notices.show('Прибрано', later);
    await vi.advanceTimersByTimeAsync(UNDO_TIME - 1000);
    notices.pause();
    await vi.advanceTimersByTimeAsync(UNDO_TIME);
    expect(later.commit).not.toHaveBeenCalled();
    notices.resume();
    await vi.advanceTimersByTimeAsync(1000);
    expect(later.commit).toHaveBeenCalledOnce();
  });

  it('forgets what waited when told to drop it', async () => {
    const notices = new Notices();
    const later = deferred();
    notices.show('Прибрано', later);
    notices.drop();
    await vi.advanceTimersByTimeAsync(UNDO_TIME);
    expect(later.commit).not.toHaveBeenCalled();
    expect(later.undo).not.toHaveBeenCalled();
  });
});
