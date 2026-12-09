import { describe, expect, it, vi } from 'vitest';
import { routeCommand, type CommandDeps, type TabLike } from '../src/lib/commands';

const DOC = 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit';

function deps(active?: TabLike, fail = false) {
  return {
    sendToTab: vi.fn<CommandDeps['sendToTab']>(async () => {
      if (fail) throw new Error('Could not establish connection. Receiving end does not exist.');
      return { ok: true };
    }),
    getActiveTab: vi.fn<CommandDeps['getActiveTab']>(async () => active),
  };
}

describe('routeCommand', () => {
  it('sends the toggle message to the Docs tab the shortcut was pressed in', async () => {
    const d = deps();
    expect(await routeCommand('toggle-recall', { id: 7, url: DOC }, d)).toBe('sent');
    expect(d.sendToTab).toHaveBeenCalledWith(7, { type: 'recall/toggle' });
    expect(d.getActiveTab).not.toHaveBeenCalled();
  });

  it('sends peek', async () => {
    const d = deps();
    await routeCommand('peek', { id: 7, url: DOC }, d);
    expect(d.sendToTab).toHaveBeenCalledWith(7, { type: 'recall/peek' });
  });

  it('falls back to the active tab when Chrome gives none', async () => {
    const d = deps({ id: 3, url: DOC });
    expect(await routeCommand('toggle-recall', undefined, d)).toBe('sent');
    expect(d.sendToTab).toHaveBeenCalledWith(3, { type: 'recall/toggle' });
  });

  it('ignores non-Docs tabs, including ones whose URL we cannot see', async () => {
    const d = deps();
    expect(await routeCommand('toggle-recall', { id: 1, url: 'https://example.com/' }, d)).toBe(
      'not-docs',
    );
    expect(await routeCommand('toggle-recall', { id: 1 }, d)).toBe('not-docs');
    expect(
      await routeCommand(
        'toggle-recall',
        { id: 1, url: 'https://docs.google.com/spreadsheets/d/x' },
        d,
      ),
    ).toBe('not-docs');
    expect(d.sendToTab).not.toHaveBeenCalled();
  });

  it('reports no tab and unknown commands', async () => {
    expect(await routeCommand('toggle-recall', undefined, deps(undefined))).toBe('no-tab');
    expect(await routeCommand('other', { id: 1, url: DOC }, deps())).toBe('unknown-command');
  });

  it('reports when the content script is not running in the tab', async () => {
    expect(await routeCommand('toggle-recall', { id: 7, url: DOC }, deps(undefined, true))).toBe(
      'no-receiver',
    );
  });
});
