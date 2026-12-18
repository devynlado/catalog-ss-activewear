---
name: Multi-file Artwork Upload (up to 3 per project)
overview: Allow customers to upload up to 3 artwork files per project (instead of exactly 1) across every lead/quote form that uses DesignUpload, keeping the existing direct-to-storage flow, 20MB-per-file limit, accepted formats (PNG/JPG/WEBP/PDF, SVG blocked), and retention policy. Infrastructure is largely ready (array columns + array helpers); the work is mostly UI + per-project JSONB shape + cron/admin/email rendering + backward compatibility.
todos:
  - id: design-upload-multi
    content: Convert components/forms/DesignUpload.tsx to a multi-file widget (prop File[] instead of File|null, cap 3, per-file validation, list UI with per-item remove, object-URL leak-safe previews)
    status: completed
  - id: client-uploader-multi
    content: Add uploadOptionalArtworks(files File[]) to lib/artwork.ts returning { paths string[]; failedCount number }; keep single-file helper for callers not yet migrated
    status: completed
  - id: migrate-forms
    content: Migrate all DesignUpload consumers to File[] state (QuoteProjectForm, /contact, LP forms, service quote forms, portfolio modal, request-quote)
    status: completed
  - id: submit-route-arrays
    content: Update /api/quote/submit and /api/contact to accept items[].artworkPaths string[] (server-validate length <= 3), keep aggregating into the row-level artwork_paths TEXT[] column
    status: completed
  - id: backward-compat-read
    content: Add a shared reader that normalizes legacy items[].artworkPath (string) and new items[].artworkPaths (string[]) so old rows keep rendering
    status: completed
  - id: cron-read-arrays
    content: Update app/api/cron/artwork-cleanup getProtectedPaths to read items[].artworkPaths[] (and legacy artworkPath) so converted-quote files 2 and 3 are never wrongly deleted
    status: completed
  - id: email-render-multi
    content: Update lib/emails/quote-project-emails.tsx to render multiple artwork thumbnails/links per project
    status: completed
  - id: admin-render-multi
    content: Update admin rendering (QuoteCard.tsx, admin/quotes/[id]/page.tsx, enrichItemsWithArtwork) to render an array of artwork per item with fresh signed URLs
    status: completed
  - id: limits-review
    content: Review artworkUpload rate limit headroom (5 projects x 3 = 15 mints/quote) and confirm bucket config; bump limit if needed
    status: completed
  - id: docs-and-tests
    content: Update supabase/ARTWORK_BUCKET_SETUP.md copy and add/adjust tests for multi-file validation, submit payload, and cron protection
    status: completed
isProject: false
---

# Multi-file Artwork Upload (up to 3 per project)

## Decisions (confirmed with stakeholder)

- **Count:** up to **3 files per project** (with `MAX_PROJECTS_PER_QUOTE = 5`, worst case 15 files per quote).
- **Size budget:** unchanged — **20MB per file** (so up to ~60MB per project).
- **Scope:** **all** forms that use `DesignUpload` (quote, contact, LP, services, portfolio modal, request-quote).
- **Formats:** unchanged — PNG, JPG, WEBP, PDF; SVG stays blocked.
- **Retention:** unchanged — 200 days, converted quotes kept indefinitely.

---

## Current state (why this is mostly plumbing, not a rewrite)

Already multi-file ready:

- DB columns `contacts.artwork_paths` and `quotes.artwork_paths` are `TEXT[]`.
- `getArtworkLinks`, `enrichItemsWithArtwork` already operate on arrays.
- The upload flow is direct-to-storage (signed upload URL -> browser PUT), so file bytes never traverse the form page load.

Single-file bottlenecks to change:

- UI `components/forms/DesignUpload.tsx` hard-caps at 1 file.
- Per-project value is a single string: `quotes.items[].artworkPath` and `QuoteProject.designFile: File | null`.
- Email + admin per-project renderers assume one artwork.
- `artwork-cleanup` cron reads per-project `items[].artworkPath` (singular) only.

---

## Architecture

```mermaid
flowchart TD
    subgraph client [Browser / Forms]
        DU[DesignUpload: File array, max 3]
        UP[uploadOptionalArtworks -> paths array]
    end
    subgraph api [Server]
        SIGN[/api/quote/artwork/upload signed URL/]
        SUBMIT[/api/quote/submit & /api/contact/]
    end
    subgraph store [Supabase]
        BUCKET[(quote-artwork private bucket)]
        DB[(quotes.items[].artworkPaths[] + artwork_paths[])]
    end
    DU --> UP
    UP -->|per file| SIGN --> BUCKET
    UP -->|paths array| SUBMIT --> DB
    CRON[artwork-cleanup cron] -->|reads artworkPaths[]| DB
    ADMIN[admin + email] -->|signed URLs per path| BUCKET
```

---

## Detailed changes

### 1. `components/forms/DesignUpload.tsx`
- Change props: `value: File[]`, `onChange: (files: File[]) => void`.
- Accept up to 3 files (input gets `multiple`); reject the overflow with a clear message ("Up to 3 files").
- Validate each file via `validateArtworkMeta`; accept the valid ones and report the rejected ones.
- Render a list of selected files with per-item remove.
- Manage one object URL per image preview and revoke each on removal/unmount (no leaks).
- Update helper copy from `· 1 file` to `· up to 3 files`.

### 2. `lib/artwork.ts`
- Add `uploadOptionalArtworks(files: File[]): Promise<{ paths: string[]; failedCount: number }>` that uploads in parallel and never throws (lead > attachment).
- Keep `uploadOptionalArtwork` (single) for any not-yet-migrated caller.

### 3. Form consumers (migrate state `File` -> `File[]`)
- `components/quote/QuoteProjectForm.tsx` (`QuoteProject.designFile` -> `designFiles: File[]`, `makeEmptyProject`, the `DesignUpload` wiring).
- `app/quote/page.tsx` submit mapping (`uploadOptionalArtworks`, send `artworkPaths`).
- `app/contact/page.tsx`, `app/lp/_components/LPQuoteForm.tsx`, `components/services/ServiceQuoteForm.tsx`, `components/services/ProjectInquiryForm.tsx`, `app/portfolio/[slug]/PortfolioQuoteModal.tsx`, `app/orders/request-quote/RequestQuoteClient.tsx`.

### 4. Submit routes
- `/api/quote/submit`: accept `items[].artworkPaths: string[]`, **server-validate length <= 3**, aggregate all into row-level `artwork_paths`.
- `/api/contact`: same array handling into `contacts.artwork_paths`.
- Keep writing data even if an upload failed (`artwork_failed` style flag preserved).

### 5. Backward compatibility (critical)
- Add a tiny normalizer, e.g. `getItemArtworkPaths(item)` returning `string[]` from either legacy `artworkPath` (string) or new `artworkPaths` (string[]). Use it in cron, admin, and email so pre-existing rows keep working.

### 6. Cron `app/api/cron/artwork-cleanup/route.ts`
- In `getProtectedPaths`, read `items[].artworkPaths[]` (plus legacy `artworkPath`). Without this, files 2-3 of a converted quote could be deleted after 200 days — a data-loss bug.

### 7. Email `lib/emails/quote-project-emails.tsx`
- Loop per-project artwork and render a thumbnail/link for each (keep 7/14-day signed URL TTL).

### 8. Admin
- `app/admin/quotes/QuoteCard.tsx` and `app/admin/quotes/[id]/page.tsx`: render an array of artwork per item.
- `enrichItemsWithArtwork` already supports arrays at the row level; extend per-item enrichment to resolve multiple paths and preserve the retention-expired labeling per file.

### 9. Limits & config
- `RATE_LIMITS.artworkUpload` is currently 30 mints / 10 min per IP. A single 5-project x 3-file quote = 15 mints (OK); two quotes in 10 min = 30 (at the edge). Decide whether to bump (e.g. 45-60) to avoid false positives for power users.
- Bucket `file_size_limit` stays 20MB per file. No total cap enforced server-side (per decision); worst case ~300MB per quote is tolerated.

### 10. Docs & tests
- Update `supabase/ARTWORK_BUCKET_SETUP.md` wording (max files per project).
- Tests: multi-file validation (accept 3, reject 4th, reject oversize among a batch), submit payload with `artworkPaths`, legacy-row rendering, cron protection of multi-file converted quotes.

---

## Security notes

- Upload endpoint stays anonymous + rate-limited; the "max 3" is enforced in UI and in the submit route (the stateless signing endpoint cannot count per-quote). Server-side length check is mandatory.
- Untrusted-byte surface grows up to 3x per submission. SVG still blocked; AV scanning remains a future enhancement (unchanged).
- No change to RLS model (service key + signed URLs).

## Performance notes

- Public page load unaffected (bytes go direct to storage, not through page render).
- Submit: up to 3 parallel PUTs per project; add upload progress UX for slow connections (up to 60MB/project).
- Admin dashboard & emails render up to 3x thumbnails and mint 3x signed URLs per project (admin-only, low traffic); keep `Promise.all` batching.

## Rollout / risk

- Backward compatibility is the main risk: existing rows use singular `artworkPath`. The shared normalizer + cron fix must land in the same change to avoid broken admin links and retention data loss.
- No SQL migration required (array columns exist; per-project shape lives in JSONB).
