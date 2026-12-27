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

  it('keeps what can be taken back within reach after its message has gone', async () => {
    const notices = new Notices();
    const first = { ...deferred(), redo: vi.fn() };
    const second = { ...deferred(), redo: vi.fn() };
    notices.show('Перше', first);
    notices.show('Друге', second);
    notices.show('Інше повідомлення');
    await vi.advanceTimersByTimeAsync(UNDO_TIME);

    expect(notices.undo()).toBe(true);
    expect(notices.undo()).toBe(true);
    expect(notices.undo()).toBe(false);
    expect(first.undo).toHaveBeenCalledOnce();
    expect(second.undo).toHaveBeenCalledOnce();

    expect(notices.redo()).toBe(true);
    expect(first.redo).toHaveBeenCalledOnce();
    expect(notices.snapshot()).toEqual({ text: 'Перше', undoable: true });
    // Something new leaves nothing to redo.
    notices.show('Третє', deferred());
    expect(notices.redo()).toBe(false);
  });

  it('does not take back what was carried out for good', async () => {
    const notices = new Notices();
    const sent = { ...deferred(), redo: vi.fn(), final: true };
    notices.show('Видалено з історії', sent);
    await vi.advanceTimersByTimeAsync(UNDO_TIME);
    expect(sent.commit).toHaveBeenCalledOnce();
    expect(notices.undo()).toBe(false);
    expect(sent.undo).not.toHaveBeenCalled();
  });
});
