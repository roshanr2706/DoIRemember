// @vitest-environment happy-dom
import type { AiInput } from '../../src/lib/ai/prompt';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedDoc } from '../../src/lib/docs/docCache';
import { DocLoadError } from '../../src/lib/docs/exportFetch';
import { docModelFromText } from '../../src/lib/docs/parseExport';
import {
  AUTO_SCOPE,
  AUTO_SCOPE_LABEL,
  RecallSession,
  type SessionDeps,
} from '../../src/lib/overlay/session';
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

  it('shows a past attempt re-graded, without adding history or losing the current draft', async () => {
    const { session, store } = setup();
    await session.open();
    session.setDraft('work in progress');
    await session.showAttempt({
      recall: 'Mitochondria make ATP for the cell.',
      scopeId: 'energy',
      peeks: 0,
      elapsedMs: 42_000,
      strictness: 'normal',
    });
    expect(session.state).toMatchObject({ mode: 'review', scopeId: 'energy', peeks: 0 });
    expect(session.state.result!.overall).toBe(100);
    expect(session.elapsedMs).toBe(42_000);
    expect(await listAttempts(store, 'doc1')).toEqual([]);
    expect(await store.get('draft:doc1:all')).toMatchObject({ text: 'work in progress' });
  });

  it('a past attempt for a section that no longer exists falls back to the whole doc', async () => {
    const { session } = setup();
    await session.showAttempt({
      recall: 'Cells',
      scopeId: 'gone',
      peeks: 0,
      elapsedMs: 0,
      strictness: 'normal',
    });
    expect(session.state).toMatchObject({ mode: 'review', scopeId: null });
  });

  it('prepare loads title and sections without covering the doc', async () => {
    const { session } = setup();
    const modes: string[] = [];
    session.subscribe((st) => modes.push(st.mode));
    await session.prepare();
    expect(session.state.mode).toBe('off');
    expect(session.state.sections.length).toBeGreaterThan(0);
    expect(modes.every((m) => m === 'off')).toBe(true);
  });

  it('refresh while closed does not show the loading cover', async () => {
    const { session } = setup();
    const modes: string[] = [];
    session.subscribe((st) => modes.push(st.mode));
    await session.refresh();
    expect(modes.every((m) => m === 'off')).toBe(true);
  });

  describe('AI check', () => {
    const report = {
      score: 90,
      summary: 'Nice.',
      ideas: [],
      errors: [],
      extras: [],
      study_tip: 'Keep going.',
    };
    const withAi = (runAi: SessionDeps['runAi'], aiEnabled = true) =>
      setup({ runAi, getSettings: () => ({ ...DEFAULT_SETTINGS, aiEnabled }) });

    it('runs after Check when enabled, without blocking the local grade', async () => {
      let resolve!: (r: { ok: true; report: typeof report }) => void;
      const runAi = vi.fn(
        (_input: AiInput) => new Promise<{ ok: true; report: typeof report }>((r) => (resolve = r)),
      );
      const { session } = withAi(runAi);
      await session.open();
      session.setDraft('Cells are the basic unit of life.');
      await session.check();
      expect(session.state.mode).toBe('review');
      expect(session.state.ai).toEqual({ status: 'loading' });
      expect(runAi).toHaveBeenCalledWith(
        expect.objectContaining({ recall: 'Cells are the basic unit of life.', detail: 'brief' }),
      );
      expect(runAi.mock.calls[0]![0].source).toContain('Mitochondria');
      resolve({ ok: true, report });
      await vi.waitFor(() => expect(session.state.ai).toEqual({ status: 'done', report }));
    });

    it('does not run when disabled, but can be run by hand', async () => {
      const runAi = vi.fn(async () => ({ ok: true as const, report }));
      const { session } = withAi(runAi, false);
      await session.open();
      session.setDraft('Cells are the basic unit of life.');
      await session.check();
      expect(runAi).not.toHaveBeenCalled();
      expect(session.canRunAi).toBe(true);
      await session.runAi();
      expect(session.state.ai).toEqual({ status: 'done', report });
    });

    it('shows errors and drops answers for results that are gone', async () => {
      let resolve!: (r: { ok: false; error: string }) => void;
      const runAi = vi.fn(() => new Promise<{ ok: false; error: string }>((r) => (resolve = r)));
      const { session } = withAi(runAi);
      await session.open();
      session.setDraft('Cells are the basic unit of life.');
      await session.check();
      await session.tryAgain();
      resolve({ ok: false, error: 'nope' });
      await new Promise((r) => setTimeout(r, 0));
      expect(session.state.ai).toBeNull();

      session.setDraft('Cells are the basic unit of life.');
      await session.check();
      resolve({ ok: false, error: 'DeepSeek is busy' });
      await vi.waitFor(() =>
        expect(session.state.ai).toEqual({ status: 'error', error: 'DeepSeek is busy' }),
      );
    });

    it('skips empty attempts and is unavailable without a background', async () => {
      const runAi = vi.fn();
      const { session } = withAi(runAi);
      await session.open();
      await session.check();
      expect(runAi).not.toHaveBeenCalled();
      const plain = setup();
      await plain.session.open();
      plain.session.setDraft('Cells.');
      await plain.session.check();
      expect(plain.session.canRunAi).toBe(false);
    });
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

describe('RecallSession auto scope (part I wrote about)', () => {
  const LONG =
    '# Cells\nCells are the basic unit of life. Every cell has a membrane around it.\n' +
    '# Energy\nMitochondria make ATP for the cell.\nPlants also have chloroplasts that capture light.\n' +
    '# History\nRobert Hooke named cells in 1665 after looking at cork.';

  it('grades only the passage the recall is about and labels it', async () => {
    const { session, store } = setup({ loadDoc: vi.fn(async () => loaded(LONG)) });
    await session.open();
    await session.setScope(AUTO_SCOPE);
    session.setDraft('Mitochondria make ATP for the cell.');
    const result = (await session.check())!;
    expect(session.state.detected).toMatchObject({ firstLine: 1, lastLine: 1, totalLines: 4 });
    expect(session.sourceText()).toBe('Mitochondria make ATP for the cell.');
    expect(result.overall).toBeGreaterThanOrEqual(95);
    expect(session.detectedNote).toBe('Graded against paragraph 2 of 4.');
    const [attempt] = await listAttempts(store, 'doc1');
    expect(attempt).toMatchObject({ scopeId: AUTO_SCOPE, scopeLabel: AUTO_SCOPE_LABEL });

    // Re-showing that attempt finds the same passage again.
    await session.tryAgain();
    await session.showAttempt(attempt!);
    expect(session.sourceText()).toBe('Mitochondria make ATP for the cell.');
  });

  it('falls back to the whole doc when nothing matches', async () => {
    const { session } = setup({ loadDoc: vi.fn(async () => loaded(LONG)) });
    await session.open();
    await session.setScope(AUTO_SCOPE);
    session.setDraft('The French Revolution started in Paris.');
    await session.check();
    expect(session.state.detected).toBeNull();
    expect(session.sourceText()).toContain('Robert Hooke');
    expect(session.detectedNote).toMatch(/whole doc/);
  });

  it('keeps the auto scope across a doc reload', async () => {
    const { session } = setup({ loadDoc: vi.fn(async () => loaded(LONG)) });
    await session.open();
    await session.setScope(AUTO_SCOPE);
    await session.refresh();
    expect(session.state.scopeId).toBe(AUTO_SCOPE);
  });
});
