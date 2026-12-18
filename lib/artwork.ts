/**
 * Shared artwork-upload constants, validation, and the browser-side upload
 * helper used by every lead/quote form that accepts customer artwork.
 *
 * This module is intentionally free of any server-only imports (no
 * `@supabase/supabase-js`, no service key) so it is safe to bundle into
 * client components. Server-side signed-URL helpers live in
 * `lib/artwork-server.ts`.
 *
 * Flow (see also `app/api/quote/artwork/upload/route.ts`):
 *   1. Browser calls `uploadArtworkFile(file)`.
 *   2. That POSTs file metadata to our API, which returns a short-lived
 *      Supabase **signed upload URL** (the file never passes through our
 *      serverless function — important because Vercel caps request bodies
 *      at ~4.5MB while we allow up to 20MB artwork).
 *   3. The browser PUTs the file directly to Supabase Storage.
 *   4. The returned storage `path` is what we persist + email (as a
 *      time-limited signed download URL generated on the server).
 */

// Private storage bucket that holds customer artwork. Must be created in the
// Supabase dashboard (see docs/ or the setup note) — it is NOT provisioned by
// a SQL migration because buckets live outside the Postgres schema.
export const ARTWORK_BUCKET = 'quote-artwork';

// Accepted MIME types. SVG is intentionally excluded: it can carry embedded
// scripts, and these forms are public/anonymous so we keep the attack surface
// small. Vector production files (AI/EPS) are collected later by the sales
// team over email, not through the public widget.
export const ARTWORK_ACCEPTED_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;

// `accept` attribute hint for the native file picker (extensions).
export const ARTWORK_ACCEPTED_EXT = '.png,.jpg,.jpeg,.webp,.pdf';

export const ARTWORK_MAX_SIZE = 20 * 1024 * 1024; // 20MB
export const ARTWORK_MAX_SIZE_LABEL = '20MB';

// Maximum number of artwork files a customer may attach per upload widget
// (i.e. per project on the /quote form, or per lead on the simpler forms).
// The size cap above is PER FILE, so the worst-case per widget is
// ARTWORK_MAX_FILES * ARTWORK_MAX_SIZE. Enforced on the client (the widget)
// AND on the server (submit routes) — the signed-URL endpoint is stateless
// and cannot count files itself, so the array-length check must live in the
// submit handlers.
export const ARTWORK_MAX_FILES = 3;

// Signed-URL lifetimes. Admin pages mint fresh URLs on every load, so they
// use a short TTL. Email links must still work when the recipient opens the
// message hours/days later, so they get a long TTL. After a link expires the
// admin dashboard remains the permanent source of truth.
export const ARTWORK_ADMIN_URL_TTL = 60 * 60; // 1 hour
export const ARTWORK_EMAIL_URL_TTL = 14 * 24 * 60 * 60; // 14 days

// Retention policy. The weekly cleanup cron (app/api/cron/artwork-cleanup)
// purges stored artwork files older than this, EXCEPT files attached to quotes
// that converted into an order (quotes.status = 'converted'), which are kept
// indefinitely. Leads/quotes that never converted lose their attachment after
// the window — the admin dashboard labels those as an expired archive.
export const ARTWORK_RETENTION_DAYS = 200;

/**
 * True when a storage path is old enough to have been purged by the retention
 * cron. Uploads are minted as `YYYY-MM-DD/uuid.ext` (see
 * `createArtworkUploadUrl`), so the upload date is the leading folder segment.
 *
 * Fail-safe: returns `false` when the date can't be parsed, so a file is never
 * mislabeled as an "expired archive" just because its path has an odd shape.
 * This is client-safe (no storage access) — the admin UI uses it to decide
 * whether a missing signed URL means "purged by retention" vs "temporary
 * signing hiccup".
 */
export function isArtworkPathExpiredByRetention(
  path: string | null | undefined,
  retentionDays: number = ARTWORK_RETENTION_DAYS,
): boolean {
  if (!path) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})\//.exec(path);
  if (!match) return false;
  const uploadedMs = Date.parse(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  if (Number.isNaN(uploadedMs)) return false;
  const ageMs = Date.now() - uploadedMs;
  return ageMs > retentionDays * 24 * 60 * 60 * 1000;
}

export interface ArtworkFileMeta {
  name: string;
  type: string;
  size: number;
}

/**
 * Validate a candidate artwork file by its metadata. Returns an error string
 * for display, or null when the file is acceptable. Used on both the client
 * (before upload) and the server (before minting a signed URL).
 */
export function validateArtworkMeta(file: ArtworkFileMeta): string | null {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  // Block SVG explicitly with a clear message even if the browser reported a
  // generic type.
  if (type === 'image/svg+xml' || name.endsWith('.svg')) {
    return 'SVG files are not supported. Please use PNG, JPG, WEBP, or PDF.';
  }

  if (!(ARTWORK_ACCEPTED_TYPES as readonly string[]).includes(type)) {
    return 'Unsupported format. Please use PNG, JPG, WEBP, or PDF.';
  }

  if (file.size > ARTWORK_MAX_SIZE) {
    return `"${file.name}" is too large. Maximum size is ${ARTWORK_MAX_SIZE_LABEL}.`;
  }

  return null;
}

/** True when the given MIME type is a previewable image (not a PDF). */
export function isPreviewableImage(type: string | undefined | null): boolean {
  return !!type && type.toLowerCase().startsWith('image/');
}

export interface UploadArtworkResult {
  path: string;
  name: string;
}

/**
 * Browser-side: upload one artwork file to Supabase Storage via a signed
 * upload URL. Resolves with the storage `path` on success, or throws an Error
 * with a user-friendly message on failure.
 *
 * Callers should treat failure as non-fatal (submit the lead/quote anyway)
 * per the product decision: a lead is more valuable than its attachment.
 */
export async function uploadArtworkFile(file: File): Promise<UploadArtworkResult> {
  const validationError = validateArtworkMeta(file);
  if (validationError) {
    throw new Error(validationError);
  }

  // 1) Ask our API for a signed upload URL.
  const signRes = await fetch('/api/quote/artwork/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type,
      size: file.size,
    }),
  });

  if (!signRes.ok) {
    const data = await signRes.json().catch(() => null);
    throw new Error(data?.error || 'Could not prepare the file upload.');
  }

  const { signedUrl, token, path } = (await signRes.json()) as {
    signedUrl: string;
    token?: string;
    path: string;
  };

  // 2) Upload the bytes straight to storage (bypasses our function body limit).
  const uploadRes = await fetch(signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      ...(token ? { 'x-upsert': 'true' } : {}),
    },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error('The file failed to upload. Please try again.');
  }

  return { path, name: file.name };
}

/**
 * Convenience wrapper for forms: upload an optional single artwork file and
 * never throw. Returns the collected storage paths plus a `failed` flag so the
 * caller can submit the lead/quote regardless and tell the team the attachment
 * didn't make it (per the product decision: never lose a lead over a file).
 */
export async function uploadOptionalArtwork(
  file: File | null,
): Promise<{ paths: string[]; failed: boolean }> {
  if (!file) return { paths: [], failed: false };
  try {
    const { path } = await uploadArtworkFile(file);
    return { paths: [path], failed: false };
  } catch {
    return { paths: [], failed: true };
  }
}

/**
 * Convenience wrapper for forms that accept MULTIPLE artwork files (up to
 * {@link ARTWORK_MAX_FILES}). Uploads run in parallel and the function never
 * throws — it returns the storage paths that succeeded plus how many files
 * failed, so the caller can submit the lead/quote regardless (a lead is worth
 * more than its attachments) and flag to the team that some files didn't make
 * it. Extra files beyond the cap are silently ignored as a defensive measure;
 * the widget already prevents selecting more than the cap.
 */
export async function uploadOptionalArtworks(
  files: File[] | null | undefined,
): Promise<{ paths: string[]; failedCount: number }> {
  const list = (files ?? []).slice(0, ARTWORK_MAX_FILES);
  if (list.length === 0) return { paths: [], failedCount: 0 };

  const results = await Promise.all(
    list.map(async (file) => {
      try {
        const { path } = await uploadArtworkFile(file);
        return path;
      } catch {
        return null;
      }
    }),
  );

  const paths = results.filter((p): p is string => typeof p === 'string');
  return { paths, failedCount: results.length - paths.length };
}

/**
 * Normalize an item's artwork storage paths into a `string[]`, transparently
 * reading BOTH the new array shape (`artworkPaths`) and the legacy single
 * string shape (`artworkPath`) that pre-existing rows still carry. This is the
 * one place that knows how to read either shape, so the cron, admin UI, and
 * email renderers all stay backward-compatible. Client-safe (no storage
 * access).
 */
export function normalizeArtworkPaths(
  item:
    | { artworkPaths?: unknown; artworkPath?: unknown }
    | null
    | undefined,
): string[] {
  if (!item) return [];
  const out: string[] = [];
  const many = (item as { artworkPaths?: unknown }).artworkPaths;
  if (Array.isArray(many)) {
    for (const p of many) {
      if (typeof p === 'string' && p.length > 0) out.push(p);
    }
  }
  const one = (item as { artworkPath?: unknown }).artworkPath;
  if (typeof one === 'string' && one.length > 0 && !out.includes(one)) {
    out.push(one);
  }
  return out;
}
