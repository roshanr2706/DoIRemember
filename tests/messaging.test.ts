import { describe, expect, it } from 'vitest';
import { isContentMessage, isStateBroadcast, messageForCommand } from '../src/lib/messaging';

describe('isContentMessage', () => {
  it.each([
    { type: 'recall/toggle' },
    { type: 'recall/peek' },
    { type: 'recall/peek', ms: 2000 },
    { type: 'recall/setScope', scopeId: null },
    { type: 'recall/setScope', scopeId: 'intro' },
    { type: 'recall/paste', text: 'hello' },
    {
      type: 'recall/showAttempt',
      attempt: { recall: 'x', scopeId: null, peeks: 0, elapsedMs: 5, strictness: 'strict' },
    },
    { type: 'recall/getState' },
  ])('accepts %j', (m) => {
    expect(isContentMessage(m)).toBe(true);
  });

  it.each([
    null,
    'recall/toggle',
    {},
    { type: 'recall/nope' },
    { type: 'recall/setScope' },
    { type: 'recall/setScope', scopeId: 3 },
    { type: 'recall/paste' },
    { type: 'recall/showAttempt' },
    {
      type: 'recall/showAttempt',
      attempt: { recall: 'x', scopeId: null, peeks: 0, elapsedMs: 5, strictness: 'harsh' },
    },
    { type: 'recall/peek', ms: -1 },
    { type: 'recall/peek', ms: 60_000 },
    { type: 'ai/run' },
  ])('rejects %j', (m) => {
    expect(isContentMessage(m)).toBe(false);
  });
});

describe('isStateBroadcast', () => {
  it('needs the type and a state object', () => {
    expect(isStateBroadcast({ type: 'recall/state', state: {} })).toBe(true);
    expect(isStateBroadcast({ type: 'recall/state' })).toBe(false);
    expect(isStateBroadcast({ type: 'recall/toggle', state: {} })).toBe(false);
  });
});

describe('messageForCommand', () => {
  it('maps the manifest commands', () => {
    expect(messageForCommand('toggle-recall')).toEqual({ type: 'recall/toggle' });
    expect(messageForCommand('peek')).toEqual({ type: 'recall/peek' });
    expect(messageForCommand('_execute_action')).toBeNull();
  });
});
