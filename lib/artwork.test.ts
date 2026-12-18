/**
 * Unit tests for the pure, dependency-free artwork helpers.
 *
 * Runner: Node's built-in test runner (`node:test`) executed through `tsx`
 * (already a devDependency), so no extra test framework needs installing.
 * Run with `npm test`.
 *
 * Scope is intentionally narrow: the validation/normalization/retention logic
 * that underpins the multi-file artwork upload feature. Anything that needs the
 * network, DOM, or Supabase (uploads, signed URLs) is deliberately not covered
 * here.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARTWORK_MAX_FILES,
  ARTWORK_MAX_SIZE,
  isArtworkPathExpiredByRetention,
  isPreviewableImage,
  normalizeArtworkPaths,
  validateArtworkMeta,
} from './artwork';

describe('validateArtworkMeta', () => {
  it('accepts each supported type under the size cap', () => {
    const base = { name: 'logo', size: 1024 };
    assert.equal(validateArtworkMeta({ ...base, name: 'logo.png', type: 'image/png' }), null);
    assert.equal(validateArtworkMeta({ ...base, name: 'logo.jpg', type: 'image/jpeg' }), null);
    assert.equal(validateArtworkMeta({ ...base, name: 'logo.webp', type: 'image/webp' }), null);
    assert.equal(validateArtworkMeta({ ...base, name: 'spec.pdf', type: 'application/pdf' }), null);
  });

  it('accepts a file exactly at the size cap but rejects one over it', () => {
    assert.equal(
      validateArtworkMeta({ name: 'big.png', type: 'image/png', size: ARTWORK_MAX_SIZE }),
      null,
    );
    const tooBig = validateArtworkMeta({
      name: 'huge.png',
      type: 'image/png',
      size: ARTWORK_MAX_SIZE + 1,
    });
    assert.match(tooBig ?? '', /too large/i);
  });

  it('rejects SVG explicitly, even when the reported MIME type is generic', () => {
    assert.match(
      validateArtworkMeta({ name: 'x.svg', type: 'image/svg+xml', size: 10 }) ?? '',
      /svg/i,
    );
    // Browser reported a blank type but the extension gives it away.
    assert.match(validateArtworkMeta({ name: 'x.svg', type: '', size: 10 }) ?? '', /svg/i);
  });

  it('rejects unsupported formats (e.g. gif)', () => {
    assert.match(
      validateArtworkMeta({ name: 'anim.gif', type: 'image/gif', size: 10 }) ?? '',
      /unsupported/i,
    );
  });

  it('is case-insensitive about the MIME type', () => {
    assert.equal(
      validateArtworkMeta({ name: 'logo.png', type: 'IMAGE/PNG', size: 10 }),
      null,
    );
  });
});

describe('normalizeArtworkPaths', () => {
  it('returns [] for null/undefined/empty inputs', () => {
    assert.deepEqual(normalizeArtworkPaths(null), []);
    assert.deepEqual(normalizeArtworkPaths(undefined), []);
    assert.deepEqual(normalizeArtworkPaths({}), []);
  });

  it('reads the new array shape (artworkPaths)', () => {
    assert.deepEqual(
      normalizeArtworkPaths({ artworkPaths: ['2026-01-01/a.png', '2026-01-01/b.pdf'] }),
      ['2026-01-01/a.png', '2026-01-01/b.pdf'],
    );
  });

  it('reads the legacy single shape (artworkPath)', () => {
    assert.deepEqual(normalizeArtworkPaths({ artworkPath: '2026-01-01/a.png' }), [
      '2026-01-01/a.png',
    ]);
  });

  it('merges both shapes without duplicating a shared path', () => {
    assert.deepEqual(
      normalizeArtworkPaths({
        artworkPaths: ['2026-01-01/a.png'],
        artworkPath: '2026-01-01/a.png',
      }),
      ['2026-01-01/a.png'],
    );
  });

  it('drops non-string and empty entries defensively', () => {
    assert.deepEqual(
      normalizeArtworkPaths({
        artworkPaths: [
          '2026-01-01/a.png',
          '',
          null as unknown as string,
          42 as unknown as string,
        ],
      }),
      ['2026-01-01/a.png'],
    );
  });

  it('returns all real paths; the per-project cap is applied by the submit route', () => {
    const many = Array.from({ length: 5 }, (_, i) => `2026-01-01/f${i}.png`);
    assert.equal(normalizeArtworkPaths({ artworkPaths: many }).length, 5);
    assert.equal(ARTWORK_MAX_FILES, 3);
  });
});

describe('isPreviewableImage', () => {
  it('is true for image mime types and false otherwise', () => {
    assert.equal(isPreviewableImage('image/png'), true);
    assert.equal(isPreviewableImage('IMAGE/JPEG'), true);
    assert.equal(isPreviewableImage('application/pdf'), false);
    assert.equal(isPreviewableImage(null), false);
    assert.equal(isPreviewableImage(undefined), false);
  });
});

describe('isArtworkPathExpiredByRetention', () => {
  const DAY = 24 * 60 * 60 * 1000;

  it('returns false for missing or unparseable paths (fail-safe)', () => {
    assert.equal(isArtworkPathExpiredByRetention(null), false);
    assert.equal(isArtworkPathExpiredByRetention(undefined), false);
    assert.equal(isArtworkPathExpiredByRetention('no-date-prefix/file.png'), false);
  });

  it('returns true for a path older than the retention window', () => {
    const old = new Date(Date.now() - 400 * DAY).toISOString().slice(0, 10);
    assert.equal(isArtworkPathExpiredByRetention(`${old}/file.png`, 200), true);
  });

  it('returns false for a recent path', () => {
    const today = new Date().toISOString().slice(0, 10);
    assert.equal(isArtworkPathExpiredByRetention(`${today}/file.png`, 200), false);
  });
});
