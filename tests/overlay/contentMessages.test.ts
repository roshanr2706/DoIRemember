// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { LoadedDoc } from '../../src/lib/docs/docCache';
import { docModelFromText } from '../../src/lib/docs/parseExport';
import { handleContentMessage } from '../../src/lib/overlay/contentMessages';
import { RecallSession } from '../../src/lib/overlay/session';
import { DEFAULT_SETTINGS } from '../../src/lib/storage/settings';
import { memoryStore } from '../../src/lib/storage/store';

const TEXT = '# Cells\nCells are the basic unit of life.\n# Energy\nMitochondria make ATP.';

function setup() {
  const loaded: LoadedDoc = {
    model: docModelFromText(TEXT, 'Bio'),
    fetchedAt: 0,
    source: 'export',
    fromCache: false,
  };
  return new RecallSession({
    docKey: 'doc1',
    store: memoryStore(),
    loadDoc: async () => loaded,
    savePasted: async (text) => ({ ...loaded, model: docModelFromText(text), source: 'paste' }),
    getSettings: () => DEFAULT_SETTINGS,
    saveDelayMs: 0,
  });
}

describe('handleContentMessage', () => {
  it('toggle opens and closes, replying with the panel state', async () => {
    const session = setup();
    const a = await handleContentMessage(session, { type: 'recall/toggle' });
    expect(a).toMatchObject({
      ok: true,
      state: { docKey: 'doc1', docTitle: 'Bio', mode: 'recall', scopeLabel: 'Whole doc' },
    });
    if (a.ok) expect(a.state.sections.map((s) => s.id)).toEqual(['cells', 'energy']);
    const b = await handleContentMessage(session, { type: 'recall/toggle' });
    expect(b).toMatchObject({ ok: true, state: { mode: 'off' } });
  });

  it('peek only works while recalling and ends by itself', async () => {
    vi.useFakeTimers();
    const session = setup();
    await handleContentMessage(session, { type: 'recall/peek' });
    expect(session.state.peeks).toBe(0);
    await handleContentMessage(session, { type: 'recall/open' });
    await handleContentMessage(session, { type: 'recall/peek', ms: 1000 });
    expect(session.state.peeking).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(session.state.peeking).toBe(false);
    expect(session.state.peeks).toBe(1);
    vi.useRealTimers();
  });

  it('check grades when recalling and reports the score', async () => {
    const session = setup();
    await handleContentMessage(session, { type: 'recall/setScope', scopeId: 'cells' });
    await handleContentMessage(session, { type: 'recall/open' });
    session.setDraft('Cells are the basic unit of life.');
    const r = await handleContentMessage(session, { type: 'recall/check' });
    expect(r).toMatchObject({
      ok: true,
      state: { mode: 'review', scopeId: 'cells', lastScore: { overall: 100, band: 'strong' } },
    });
  });

  it('check opens the cover when it is closed instead of grading nothing', async () => {
    const session = setup();
    const r = await handleContentMessage(session, { type: 'recall/check' });
    expect(r).toMatchObject({ ok: true, state: { mode: 'recall', lastScore: null } });
  });

  it('reset clears the draft and starts over', async () => {
    const session = setup();
    await handleContentMessage(session, { type: 'recall/open' });
    session.setDraft('some words here');
    const r = await handleContentMessage(session, { type: 'recall/reset' });
    expect(r).toMatchObject({ ok: true, state: { mode: 'recall', draftWords: 0, peeks: 0 } });
  });

  it('paste switches the source', async () => {
    const session = setup();
    const r = await handleContentMessage(session, { type: 'recall/paste', text: 'Pasted line.' });
    expect(r).toMatchObject({ ok: true, state: { source: 'paste', mode: 'recall' } });
  });

  it('reports failures instead of throwing', async () => {
    const session = setup();
    vi.spyOn(session, 'refresh').mockRejectedValue(new Error('nope'));
    expect(await handleContentMessage(session, { type: 'recall/refresh' })).toEqual({
      ok: false,
      error: 'nope',
    });
  });
});
