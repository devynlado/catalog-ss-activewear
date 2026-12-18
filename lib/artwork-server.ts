/**
 * Server-only helpers for the customer-artwork storage bucket.
 *
 * Keep all `@supabase/supabase-js` + service-key usage here so the client-safe
 * constants in `lib/artwork.ts` never pull the service key into a browser
 * bundle. Import this module only from route handlers and server components.
 */

import { createClient } from '@supabase/supabase-js';
import {
  ARTWORK_BUCKET,
  ARTWORK_ADMIN_URL_TTL,
  isPreviewableImage,
  normalizeArtworkPaths,
} from './artwork';

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Both names exist in this codebase; prefer SERVICE_KEY (used by
  // createServerSupabaseClient + the other upload routes) and fall back to
  // SERVICE_ROLE_KEY (used by the admin API routes).
  const key =
    process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Supabase service credentials are not configured.');
  }
  return createClient(url, key);
}

export interface ArtworkUploadTarget {
  signedUrl: string;
  token: string;
  path: string;
}

/**
 * Create a signed upload URL for a new artwork file. The caller (browser) then
 * PUTs the bytes directly to `signedUrl`. Returns the storage `path` that must
 * be persisted.
 */
export async function createArtworkUploadUrl(
  fileName: string,
): Promise<ArtworkUploadTarget> {
  const supabase = getServiceSupabase();

  const ext = fileName.split('.').pop()?.toLowerCase() || 'bin';
  const safeExt = ext.replace(/[^a-z0-9]/g, '') || 'bin';
  // Group by day for easy manual browsing/cleanup in the Supabase dashboard.
  const day = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const path = `${day}/${crypto.randomUUID()}.${safeExt}`;

  const { data, error } = await supabase.storage
    .from(ARTWORK_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data) {
    throw new Error(error?.message || 'Failed to create signed upload URL');
  }

  return { signedUrl: data.signedUrl, token: data.token, path };
}

/**
 * Walk the artwork bucket and return the full storage paths of every file whose
 * day-folder (`YYYY-MM-DD/...`) is strictly older than `cutoff`.
 *
 * Uploads are grouped one folder per day (see {@link createArtworkUploadUrl}),
 * so we only descend into folders older than the cutoff — we never list recent
 * files. Both the folder listing and the per-folder file listing are paginated
 * so the walk is safe for an arbitrarily large, long-lived bucket.
 */
export async function listArtworkPathsOlderThan(
  cutoff: Date,
): Promise<string[]> {
  const supabase = getServiceSupabase();
  const PAGE = 1000;
  const cutoffMs = cutoff.getTime();
  const dayFolderRe = /^(\d{4})-(\d{2})-(\d{2})$/;

  // 1) Collect day-folders older than the cutoff.
  const oldFolders: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(ARTWORK_BUCKET)
      .list('', { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;

    for (const entry of data) {
      // Folders come back with a null `id`; files have a real id.
      if ((entry as { id?: string | null }).id) continue;
      const m = dayFolderRe.exec(entry.name);
      if (!m) continue;
      const folderMs = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
      if (Number.isNaN(folderMs)) continue;
      if (folderMs < cutoffMs) oldFolders.push(entry.name);
    }

    if (data.length < PAGE) break;
  }

  // 2) List files inside each old folder.
  const paths: string[] = [];
  for (const folder of oldFolders) {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supabase.storage
        .from(ARTWORK_BUCKET)
        .list(folder, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) break;

      for (const entry of data) {
        // Skip nested folders (not expected, but be defensive).
        if (!(entry as { id?: string | null }).id) continue;
        paths.push(`${folder}/${entry.name}`);
      }

      if (data.length < PAGE) break;
    }
  }

  return paths;
}

/**
 * Delete artwork objects in batches. Returns the number successfully removed
 * plus any per-batch error messages (never throws — a single failing batch must
 * not abort the whole cleanup run).
 */
export async function removeArtworkObjects(
  paths: string[],
): Promise<{ removed: number; errors: string[] }> {
  if (paths.length === 0) return { removed: 0, errors: [] };
  const supabase = getServiceSupabase();
  const BATCH = 100;
  let removed = 0;
  const errors: string[] = [];

  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    const { data, error } = await supabase.storage
      .from(ARTWORK_BUCKET)
      .remove(batch);
    if (error) {
      errors.push(error.message);
      continue;
    }
    removed += data?.length ?? batch.length;
  }

  return { removed, errors };
}

export interface ArtworkLink {
  path: string;
  url: string | null;
  name: string;
  isImage: boolean;
}

/** Derive a friendly display name from a storage path. */
function nameFromPath(path: string): string {
  return path.split('/').pop() || path;
}

/** Guess whether a stored path points at a previewable image (by extension). */
function pathIsImage(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  return ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
}

/**
 * Generate time-limited signed download URLs for a list of artwork paths.
 * Never throws — any path that fails to sign comes back with `url: null` so a
 * single bad path can't break an admin page or an email send.
 */
export async function getArtworkLinks(
  paths: Array<string | null | undefined> | null | undefined,
  expiresIn: number = ARTWORK_ADMIN_URL_TTL,
): Promise<ArtworkLink[]> {
  const clean = (paths ?? []).filter(
    (p): p is string => typeof p === 'string' && p.length > 0,
  );
  if (clean.length === 0) return [];

  const supabase = getServiceSupabase();

  const links = await Promise.all(
    clean.map(async (path): Promise<ArtworkLink> => {
      const base: ArtworkLink = {
        path,
        url: null,
        name: nameFromPath(path),
        isImage: pathIsImage(path),
      };
      try {
        const { data, error } = await supabase.storage
          .from(ARTWORK_BUCKET)
          .createSignedUrl(path, expiresIn);
        if (error || !data) return base;
        return { ...base, url: data.signedUrl };
      } catch {
        return base;
      }
    }),
  );

  return links;
}

/** Single-path convenience wrapper around {@link getArtworkLinks}. */
export async function getArtworkLink(
  path: string | null | undefined,
  expiresIn: number = ARTWORK_ADMIN_URL_TTL,
): Promise<ArtworkLink | null> {
  const [link] = await getArtworkLinks([path], expiresIn);
  return link ?? null;
}

/**
 * Admin helper: given a list of items that each may carry artwork paths (the
 * new `artworkPaths` array and/or the legacy single `artworkPath`), return
 * copies enriched with a fresh signed URL + display metadata PER FILE in an
 * `artworkLinks` array. Used by the /admin/quotes server components so client
 * components never need the service key. Never throws.
 */
export async function enrichItemsWithArtwork<T extends object>(
  items: T[],
): Promise<Array<T & { artworkLinks: ArtworkLink[] }>> {
  // Collect every path across all items, sign them in one batch, then map the
  // results back to each item preserving order.
  const allPaths = items.flatMap((i) => normalizeArtworkPaths(i));
  const links = allPaths.length
    ? await getArtworkLinks(allPaths, ARTWORK_ADMIN_URL_TTL)
    : [];
  const byPath = new Map(links.map((l) => [l.path, l]));

  return items.map((i) => {
    const paths = normalizeArtworkPaths(i);
    const artworkLinks = paths.map(
      (path): ArtworkLink =>
        byPath.get(path) ?? {
          path,
          url: null,
          name: path.split('/').pop() || path,
          isImage: false,
        },
    );
    return { ...i, artworkLinks };
  });
}

export { isPreviewableImage };
