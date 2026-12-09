// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { LoadedDoc } from '../../src/lib/docs/docCache';
import { DocLoadError } from '../../src/lib/docs/exportFetch';
import { docModelFromText } from '../../src/lib/docs/parseExport';
import { RecallSession, type SessionDeps } from '../../src/lib/overlay/session';
import { listAttempts } from '../../src/lib/storage/history';
import { DEFAULT_SETTINGS } from '../../src/lib/storage/settings';
import { memoryStore } from '../../src/lib/storage/store';

const TEXT =
  '# Cells\nCells are the basic unit of life.\n# Energy\nMitochondria make ATP for the cell.';
const loaded = (text = TEXT, source: 'export' | 'paste' = 'export'): LoadedDoc => ({
  model: docModelFromText(text, 'Bio'),
  fetchedAt: 0,
  source,
  fromCache: false,
});

function setup(overrides: Partial<SessionDeps> = {}) {
  let t = 1_000;
  const store = memoryStore();
  const deps: SessionDeps = {
    docKey: 'doc1',
    store,
    loadDoc: vi.fn(async () => loaded()),
    savePasted: vi.fn(async (text: string) => loaded(text, 'paste')),
    getSettings: () => DEFAULT_SETTINGS,
    now: () => t,
    saveDelayMs: 0,
    ...overrides,
  };
  const session = new RecallSession(deps);
  return { session, store, deps, advance: (ms: number) => (t += ms) };
}

describe('RecallSession', () => {
  it('opens into recall with the doc loaded and sections listed', async () => {
    const { session } = setup();
    await session.open();
    expect(session.state.mode).toBe('recall');
    expect(session.state.docTitle).toBe('Bio');
    expect(session.state.sections.map((s) => s.id)).toEqual(['cells', 'energy']);
    expect(session.sourceText()).toContain('Mitochondria');
  });

  it('times only while recalling', async () => {
    const { session, advance } = setup();
    await session.open();
    advance(5_000);
    await session.close();
    advance(60_000);
    await session.open();
    advance(1_000);
    expect(session.elapsedMs).toBe(6_000);
  });

  it('keeps the draft across close/reopen and clears it after grading', async () => {
    const { session, store } = setup();
    await session.open();
    session.setDraft('Cells are the unit of life');
    await session.close();
    expect(await store.get('draft:doc1:all')).toMatchObject({ text: 'Cells are the unit of life' });

    await session.open();
    expect(session.state.draft).toBe('Cells are the unit of life');
    await session.check();
    expect(session.state.mode).toBe('review');
    expect(await store.get('draft:doc1:all')).toBeUndefined();
  });

  it('grades against the chosen scope, counts peeks and records history', async () => {
    const { session, store } = setup();
    await session.open();
    await session.setScope('energy');
    session.startPeek();
    session.startPeek(); // already peeking: not counted twice
    session.endPeek();
    session.setDraft('Mitochondria make ATP for the cell.');
    const result = await session.check();
    expect(session.state.peeks).toBe(1);
    expect(result!.peekPenalty).toBe(2);
    expect(result!.overall).toBe(98);
    const [attempt] = await listAttempts(store, 'doc1');
    expect(attempt).toMatchObject({
      scopeId: 'energy',
      scopeLabel: 'Energy',
      overall: 98,
      peeks: 1,
    });
  });

  it('does not allow peeking outside recall', async () => {
    const { session } = setup();
    session.startPeek();
    expect(session.state.peeks).toBe(0);
  });

  it('timed peek ends on its own', async () => {
    vi.useFakeTimers();
    const { session } = setup();
    await session.open();
    session.peekFor(2000);
    expect(session.state.peeking).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(session.state.peeking).toBe(false);
    vi.useRealTimers();
  });

  it('back to recall keeps the text; try again starts fresh', async () => {
    const { session } = setup();
    await session.open();
    session.setDraft('Cells are the basic unit of life.');
    await session.check();
    session.backToRecall();
    expect(session.state.mode).toBe('recall');
    expect(session.state.draft).toBe('Cells are the basic unit of life.');
    await session.check();
    await session.tryAgain();
    expect(session.state).toMatchObject({ mode: 'recall', draft: '', peeks: 0 });
    expect(session.elapsedMs).toBe(0);
  });

  it('shows a load error, then recovers with pasted text', async () => {
    const { session } = setup({
      loadDoc: vi.fn(async () => {
        throw new DocLoadError('export-blocked', 403);
      }),
    });
    await session.open();
    expect(session.state.mode).toBe('error');
    expect(session.state.error).toMatch(/Paste the text/);
    await session.usePastedText('Some pasted notes about cells.');
    expect(session.state).toMatchObject({ mode: 'recall', source: 'paste' });
    expect(session.sourceText()).toBe('Some pasted notes about cells.');
  });

  it('notifies subscribers', async () => {
    const { session } = setup();
    const modes: string[] = [];
    session.subscribe((s) => modes.push(s.mode));
    await session.open();
    expect(modes).toContain('loading');
    expect(modes.at(-1)).toBe('recall');
  });
});
