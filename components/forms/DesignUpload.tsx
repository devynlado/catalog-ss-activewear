'use client';

/**
 * DesignUpload — shared, controlled artwork upload widget.
 *
 * Used by the /quote project form, /contact, the LP forms and the /services/*
 * quote forms so the upload UX and client-side validation stay identical
 * everywhere.
 *
 * The selected Files are held in the parent's state (an array). On form submit
 * the parent uploads them via `uploadOptionalArtworks()` (lib/artwork.ts) to
 * the private `quote-artwork` Supabase bucket and sends the resulting storage
 * paths to the API. Validation constants live in lib/artwork.ts so this widget,
 * the client uploader, and the server validator never drift apart.
 *
 * Constraints (see lib/artwork.ts):
 *   - Formats: PNG, JPG, WEBP, PDF (SVG rejected)
 *   - Max size: 20MB per file
 *   - Quantity: up to ARTWORK_MAX_FILES files
 */

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileText, Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ARTWORK_ACCEPTED_EXT,
  ARTWORK_MAX_FILES,
  ARTWORK_MAX_SIZE_LABEL,
  validateArtworkMeta,
} from '@/lib/artwork';

// `accept` attribute hint for the file picker (extensions).
const DESIGN_ACCEPTED_EXT = ARTWORK_ACCEPTED_EXT;
const DESIGN_MAX_SIZE_LABEL = ARTWORK_MAX_SIZE_LABEL;

export interface DesignUploadProps {
  /** Currently selected files (controlled). */
  value: File[];
  onChange: (files: File[]) => void;
  className?: string;
  /**
   * Compact layout with reduced height — intended for tight spaces such as
   * modals/popups. Same behavior, smaller footprint.
   */
  compact?: boolean;
  /**
   * Word used in the drop-zone copy, e.g. "design" (default) or "file".
   * Lets generic forms (like /contact) read naturally without implying the
   * upload must be artwork.
   */
  fileNoun?: string;
  /**
   * Max number of files the widget accepts. Defaults to the shared
   * {@link ARTWORK_MAX_FILES} cap; callers rarely need to override it.
   */
  maxFiles?: number;
}

export function DesignUpload({
  value,
  onChange,
  className,
  compact = false,
  fileNoun = 'design',
  maxFiles = ARTWORK_MAX_FILES,
}: DesignUploadProps) {
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One preview object URL per file (null for non-image files like PDFs).
  const [previews, setPreviews] = useState<(string | null)[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // Build/tear down object URLs for image previews. Rebuilt whenever the file
  // list changes; the cleanup revokes the previous batch so we never leak.
  useEffect(() => {
    const urls = value.map((file) =>
      file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    );
    setPreviews(urls);
    return () => {
      urls.forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [value]);

  const validateFile = (file: File): string | null => {
    return validateArtworkMeta({
      name: file.name,
      type: file.type,
      size: file.size,
    });
  };

  const acceptFiles = (fileList: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = maxFiles - value.length;
    if (remainingSlots <= 0) {
      setError(`You can upload up to ${maxFiles} files.`);
      return;
    }

    const accepted: File[] = [];
    let hitLimit = false;
    for (const file of incoming) {
      if (accepted.length >= remainingSlots) {
        hitLimit = true;
        break;
      }
      const validationError = validateFile(file);
      if (validationError) {
        setError(validationError);
        continue;
      }
      accepted.push(file);
    }

    if (hitLimit) {
      setError(`You can upload up to ${maxFiles} files. Extra files were skipped.`);
    }
    if (accepted.length > 0) {
      onChange([...value, ...accepted]);
    }
    // Reset the native input so re-selecting the same file re-triggers change.
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      acceptFiles(e.dataTransfer.files);
    }
  };

  const removeFile = (index: number) => {
    setError(null);
    onChange(value.filter((_, i) => i !== index));
    if (inputRef.current) inputRef.current.value = '';
  };

  const canAddMore = value.length < maxFiles;

  return (
    <div className={className}>
      {/* Selected files */}
      {value.length > 0 && (
        <div className="space-y-2">
          {value.map((file, index) => {
            const previewUrl = previews[index] ?? null;
            return (
              <div
                key={`${file.name}-${file.size}-${index}`}
                className={cn(
                  'flex items-center gap-3 rounded-xl border border-stone-200 bg-white shadow-sm',
                  compact ? 'p-2' : 'p-3',
                )}
              >
                {previewUrl ? (
                  <div
                    className={cn(
                      'flex-shrink-0 overflow-hidden rounded-lg bg-stone-100',
                      compact ? 'h-9 w-9' : 'h-12 w-12',
                    )}
                  >
                    {/* Local object URL preview — next/image isn't suitable for
                        blob: URLs, so a plain <img> is used here. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewUrl}
                      alt={file.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : (
                  <div
                    className={cn(
                      'flex flex-shrink-0 items-center justify-center rounded-lg bg-stone-100',
                      compact ? 'h-9 w-9' : 'h-12 w-12',
                    )}
                  >
                    <FileText
                      className={cn(
                        'text-slate-400',
                        compact ? 'h-5 w-5' : 'h-6 w-6',
                      )}
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {file.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFile(index)}
                  className="flex-shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-stone-100 hover:text-slate-600"
                  aria-label={`Remove ${file.name}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Drop zone (hidden once the max is reached) */}
      {canAddMore && (
        <div
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition-all',
            value.length > 0 ? 'mt-2' : '',
            compact ? 'p-3' : 'p-6',
            dragActive
              ? 'border-brand-400 bg-brand-50'
              : 'border-stone-300 bg-stone-50 hover:border-brand-300 hover:bg-brand-50/50',
          )}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={DESIGN_ACCEPTED_EXT}
            onChange={(e) => {
              if (e.target.files) acceptFiles(e.target.files);
            }}
            className="hidden"
          />
          <div
            className={cn(
              'flex items-center justify-center rounded-xl transition-colors',
              compact ? 'mb-1 h-8 w-8' : 'mb-2 h-11 w-11',
              dragActive
                ? 'bg-brand-200 text-brand-600'
                : 'bg-stone-200 text-slate-500',
            )}
          >
            <Upload className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
          </div>
          <p
            className={cn(
              'font-medium text-slate-700',
              compact ? 'text-xs' : 'text-sm',
            )}
          >
            {dragActive
              ? `Drop your ${fileNoun} here`
              : value.length > 0
                ? `Add another ${fileNoun}, or click to browse`
                : `Drag & drop your ${fileNoun}, or click to browse`}
          </p>
          <p
            className={cn(
              'text-slate-400',
              compact ? 'mt-0.5 text-[11px]' : 'mt-2 text-xs',
            )}
          >
            PNG, JPG, WEBP, PDF · up to {DESIGN_MAX_SIZE_LABEL} each · up to{' '}
            {maxFiles} files
          </p>
        </div>
      )}

      {error && (
        <div className="mt-2 flex items-center gap-2 rounded-lg bg-red-50 p-2.5">
          <AlertCircle className="h-4 w-4 flex-shrink-0 text-red-500" />
          <p className="text-xs text-red-700">{error}</p>
        </div>
      )}
    </div>
  );
}
