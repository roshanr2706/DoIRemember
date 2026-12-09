// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoadedDoc } from '../../src/lib/docs/docCache';
import { docModelFromText } from '../../src/lib/docs/parseExport';
import { renderMarked } from '../../src/lib/overlay/dom';
import { Overlay } from '../../src/lib/overlay/overlay';
import { RecallSession, type SessionDeps } from '../../src/lib/overlay/session';
import { DEFAULT_SETTINGS, type Settings } from '../../src/lib/storage/settings';
import { memoryStore } from '../../src/lib/storage/store';

const TEXT = 'Cells are the basic unit of life. Mitochondria make ATP for the cell.';

function setup(settings: Partial<Settings> = {}, runAi?: SessionDeps['runAi']) {
  const s: Settings = { ...DEFAULT_SETTINGS, ...settings };
  const loaded: LoadedDoc = {
    model: docModelFromText(TEXT, 'Bio'),
    fetchedAt: 0,
    source: 'export',
    fromCache: false,
  };
  const session = new RecallSession({
    docKey: 'doc1',
    store: memoryStore(),
    loadDoc: async () => loaded,
    savePasted: async () => loaded,
    getSettings: () => s,
    saveDelayMs: 0,
    runAi,
  });
  const overlay = new Overlay(session, { getSettings: () => s });
  overlay.mount(document.body);
  const root = overlay.root!;
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
  return { session, overlay, root, q };
}

function key(target: Element, k: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    }),
  );
}

function type(ta: HTMLTextAreaElement, text: string) {
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('Overlay', () => {
  it('starts hidden with the Recall pill showing', () => {
    const { q } = setup();
    expect(q('.dir-cover')!.hidden).toBe(true);
    expect(q('.dir-pill')!.hidden).toBe(false);
  });

  it('opens from the pill into the recall view with the box focused', async () => {
    const { q, session, root } = setup();
    q<HTMLButtonElement>('.dir-pill')!.click();
    await vi.waitFor(() => expect(session.state.mode).toBe('recall'));
    expect(q('.dir-cover')!.hidden).toBe(false);
    expect(q('.dir-pill')!.hidden).toBe(true);
    expect(root.activeElement).toBe(q('.dir-recall'));
    expect(q('.dir-title')!.textContent).toBe('Bio');
  });

  it('Tab grades, Shift+Tab goes back with the text kept, Esc closes', async () => {
    const { q, session } = setup();
    await session.open();
    const ta = q<HTMLTextAreaElement>('.dir-recall')!;
    type(ta, 'Cells are the basic unit of life.');
    key(ta, 'Tab');
    await vi.waitFor(() => expect(session.state.mode).toBe('review'));
    expect(q('.dir-score')!.textContent).toMatch(/^\d+$/);
    expect(q('.dir-unit-recalled')).not.toBeNull();
    expect(q('.dir-unit-missed')).not.toBeNull();

    key(q('.dir-review-view')!, 'Tab', { shiftKey: true });
    expect(session.state.mode).toBe('recall');
    expect(q<HTMLTextAreaElement>('.dir-recall')!.value).toBe('Cells are the basic unit of life.');

    key(q('.dir-recall')!, 'Escape');
    await vi.waitFor(() => expect(session.state.mode).toBe('off'));
    expect(q('.dir-cover')!.hidden).toBe(true);
  });

  it('with tabBehavior "insert", Tab inserts a tab and Ctrl+Enter grades', async () => {
    const { q, session } = setup({ tabBehavior: 'insert' });
    await session.open();
    const ta = q<HTMLTextAreaElement>('.dir-recall')!;
    type(ta, 'ab');
    ta.setSelectionRange(1, 1);
    key(ta, 'Tab');
    expect(ta.value).toBe('a\tb');
    expect(session.state.mode).toBe('recall');
    key(ta, 'Enter', { ctrlKey: true });
    await vi.waitFor(() => expect(session.state.mode).toBe('review'));
  });

  it('keeps key events from reaching the page', async () => {
    const { q, session } = setup();
    await session.open();
    const pageListener = vi.fn();
    document.addEventListener('keydown', pageListener);
    key(q('.dir-recall')!, 'a');
    expect(pageListener).not.toHaveBeenCalled();
    document.removeEventListener('keydown', pageListener);
  });

  it('hold-to-peek shows the doc until the pointer is released', async () => {
    const { q, session } = setup();
    await session.open();
    const btn = q('[data-action="peek"]')!;
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(session.state.peeking).toBe(true);
    expect(q('.dir-cover')!.classList.contains('dir-see-through')).toBe(true);
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(session.state.peeking).toBe(false);
    expect(session.state.peeks).toBe(1);
  });

  it('keeps keyboard focus in the overlay while the doc is shown, and after a peek', async () => {
    const { q, session, root } = setup();
    await session.open();
    const ta = q<HTMLTextAreaElement>('.dir-recall')!;
    type(ta, 'Cells are the basic unit of life.');
    key(ta, 'Tab');
    await vi.waitFor(() => expect(session.state.mode).toBe('review'));

    session.toggleShowDoc();
    expect(root.activeElement?.textContent).toBe('Back to results');
    key(root.activeElement!, 'Escape');
    expect(session.state.showingDoc).toBe(false);
    expect(root.activeElement).toBe(q('.dir-review-view'));

    session.backToRecall();
    session.startPeek();
    session.endPeek();
    expect(root.activeElement).toBe(q('.dir-recall'));
  });

  it('uses the blur style when set, and falls back to the full viewport without the Docs editor', async () => {
    const { q, session } = setup({ coverStyle: 'blur' });
    await session.open();
    const cover = q('.dir-cover')!;
    expect(cover.classList.contains('dir-blur')).toBe(true);
    expect(cover.style.width).toBe('100vw');
    // Results get a solid background so they stay readable.
    session.setDraft('Cells are the basic unit of life.');
    await session.check();
    expect(cover.classList.contains('dir-blur')).toBe(false);
  });

  it('fills in the AI check without rebuilding the results', async () => {
    let resolve!: (r: Awaited<ReturnType<NonNullable<SessionDeps['runAi']>>>) => void;
    const { q, session } = setup({ aiEnabled: true }, () => new Promise((r) => (resolve = r)));
    await session.open();
    session.setDraft('Cells are the basic unit of life.');
    await session.check();
    const view = q('.dir-review-view');
    expect(q('.dir-ai-slot')!.textContent).toMatch(/Asking DeepSeek/);
    resolve({
      ok: true,
      report: {
        score: 77,
        summary: 'Solid.',
        ideas: [
          { idea: 'Cells are units of life', status: 'recalled', importance: 'high', note: '' },
        ],
        errors: [],
        extras: [],
        study_tip: 'Add the energy part.',
      },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(q('.dir-review-view')).toBe(view);
    expect(q('.dir-ai-score')!.textContent).toBe('77');
    expect(q('.dir-ai-tip')!.textContent).toContain('Add the energy part.');
  });

  it('offers a manual AI check only when the AI check is turned on', async () => {
    const off = setup({ aiEnabled: false }, async () => ({ ok: false, error: 'x' }));
    await off.session.open();
    off.session.setDraft('Cells.');
    await off.session.check();
    expect(off.q('.dir-ai-run')).toBeNull();
  });

  it('gives focus back to where it was when the cover closes', async () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    const { session } = setup();
    await session.open();
    expect(document.activeElement).not.toBe(outside);
    await session.close();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('Shift+Tab on a results button moves focus instead of going back to editing', async () => {
    const { q, session } = setup();
    await session.open();
    session.setDraft('Cells are the basic unit of life.');
    await session.check();
    const btn = q('.dir-review-view button')!;
    btn.focus();
    key(btn, 'Tab', { shiftKey: true });
    expect(session.state.mode).toBe('review');
    key(q('.dir-review-view')!, 'Tab', { shiftKey: true });
    expect(session.state.mode).toBe('recall');
  });

  it('labels the results for screen readers', async () => {
    const { q, session } = setup();
    await session.open();
    session.setDraft('Cells are the basic unit of life.');
    await session.check();
    expect(q('.dir-review-view')!.getAttribute('aria-label')).toMatch(/^Results: \d+ out of 100/);
  });

  it('hides the pill when showPill is off', () => {
    const { q } = setup({ showPill: false });
    expect(q('.dir-pill')!.hidden).toBe(true);
  });

  it('shows the paste fallback when the doc cannot be read', async () => {
    const s = { ...DEFAULT_SETTINGS };
    const session = new RecallSession({
      docKey: 'd',
      store: memoryStore(),
      loadDoc: async () => {
        throw new Error('boom');
      },
      savePasted: async (text) => ({
        model: docModelFromText(text),
        fetchedAt: 0,
        source: 'paste',
        fromCache: false,
      }),
      getSettings: () => s,
    });
    const overlay = new Overlay(session, { getSettings: () => s });
    overlay.mount(document.body);
    await session.open();
    const root = overlay.root!;
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    const paste = root.querySelector<HTMLTextAreaElement>('.dir-paste')!;
    paste.value = 'Pasted facts.';
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Use this text')!.click();
    await vi.waitFor(() => expect(session.state.mode).toBe('recall'));
    expect(root.querySelector('.dir-tag')!.textContent).toBe('Pasted text');
  });
});

describe('renderMarked', () => {
  it('wraps marked words and keeps the text between them', () => {
    const full = 'xx Hello big world yy';
    const frag = renderMarked(full, 3, 18, [
      { start: 9, end: 12, status: 'missing' },
      { start: 3, end: 8, status: 'found' },
    ]);
    const div = document.createElement('div');
    div.append(frag);
    expect(div.innerHTML).toBe(
      '<span class="m-found">Hello</span> <span class="m-missing">big</span> world',
    );
  });
});
