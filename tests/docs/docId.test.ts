import { describe, expect, it } from 'vitest';
import { exportUrl, parseDocUrl } from '../../src/lib/docs/docId';

const ID = '1AbC_defGHIjklMNOpqrSTUvwxYZ0123456789-ab';

describe('parseDocUrl', () => {
  it.each([
    [`https://docs.google.com/document/d/${ID}/edit`, ''],
    [`https://docs.google.com/document/d/${ID}/edit?tab=t.0#heading=h.abc`, ''],
    [`https://docs.google.com/document/d/${ID}`, ''],
    [`https://docs.google.com/document/d/${ID}/view`, ''],
    [`https://docs.google.com/document/u/1/d/${ID}/edit`, '/u/1'],
    [`https://docs.google.com/document/u/0/d/${ID}/edit?usp=sharing`, '/u/0'],
  ])('reads the id from %s', (url, userPath) => {
    expect(parseDocUrl(url)).toEqual({ docId: ID, userPath });
  });

  it.each([
    'https://docs.google.com/document/d/e/2PACX-1vSomePublishedId/pub',
    'https://docs.google.com/spreadsheets/d/' + ID + '/edit',
    'https://docs.google.com/document/u/0/',
    'https://example.com/document/d/' + ID,
    'not a url',
  ])('rejects %s', (url) => {
    expect(parseDocUrl(url)).toBeNull();
  });
});

describe('exportUrl', () => {
  it('keeps the account path so multi-account users fetch with the right login', () => {
    expect(exportUrl({ docId: ID, userPath: '/u/1' })).toBe(
      `https://docs.google.com/document/u/1/d/${ID}/export?format=html`,
    );
    expect(exportUrl({ docId: ID, userPath: '' })).toBe(
      `https://docs.google.com/document/d/${ID}/export?format=html`,
    );
  });
});
