import { describe, expect, it } from 'vitest';
import { docKeyOf, exportUrl, parseDocUrl } from '../../src/lib/docs/docId';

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
    expect(parseDocUrl(url)).toMatchObject({ docId: ID, userPath });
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

describe('doc tabs', () => {
  it('reads the tab from the URL and ignores junk', () => {
    const base = `https://docs.google.com/document/d/${ID}/edit`;
    expect(parseDocUrl(`${base}?tab=t.cxu162g7ueof`)?.tabId).toBe('t.cxu162g7ueof');
    expect(parseDocUrl(`${base}?tab=t.0#heading=h.x`)?.tabId).toBe('t.0');
    expect(parseDocUrl(base)?.tabId).toBeNull();
    expect(parseDocUrl(`${base}?tab=<script>`)?.tabId).toBeNull();
  });

  it('exports only the tab being shown (the plain export joins all tabs)', () => {
    expect(exportUrl({ docId: ID, userPath: '', tabId: 't.abc' })).toBe(
      `https://docs.google.com/document/d/${ID}/export?format=html&tab=t.abc`,
    );
  });

  it('keys data per tab, with the first tab keeping the plain doc id', () => {
    expect(docKeyOf({ docId: ID, userPath: '', tabId: 't.0' })).toBe(ID);
    expect(docKeyOf({ docId: ID, userPath: '', tabId: null })).toBe(ID);
    expect(docKeyOf({ docId: ID, userPath: '', tabId: 't.abc' })).toBe(`${ID}~t.abc`);
  });
});
