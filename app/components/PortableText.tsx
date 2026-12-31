'use client';

import { PortableText as PT, type PortableTextComponents } from '@portabletext/react';
import type { PortableTextBlock } from '@portabletext/types';
import { sanityImageUrl } from '@/lib/sanity/imageUrl';

type PortableTextImageValue = {
  url?: string;
  alt?: string;
  caption?: string;
};

const components: PortableTextComponents = {
  types: {
    image: ({ value }: { value: PortableTextImageValue }) => {
      const src = sanityImageUrl(value?.url, { width: 1200, fit: 'max' });
      if (!src) return null;

      const alt = value.alt?.trim() || '';
      const caption = value.caption?.trim() || '';

      return (
        <figure className="my-8">
          {/* Native img keeps unknown CMS dimensions flexible without a layout wrapper. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            className="h-auto w-full rounded-xl"
          />
          {caption ? (
            <figcaption className="mt-2 text-center text-sm text-slate-500">
              {caption}
            </figcaption>
          ) : null}
        </figure>
      );
    },
  },
  block: {
    h2: ({ children }) => (
      <h2 className="mt-8 mb-4 text-xl font-bold text-slate-900">{children}</h2>
    ),
    h3: ({ children }) => (
      <h3 className="mt-6 mb-3 text-lg font-semibold text-slate-900">{children}</h3>
    ),
    normal: ({ children }) => <p className="mb-4 text-slate-700 leading-relaxed">{children}</p>,
  },
  list: {
    bullet: ({ children }) => <ul className="list-disc pl-6 mb-4 space-y-2 text-slate-700">{children}</ul>,
    number: ({ children }) => <ol className="list-decimal pl-6 mb-4 space-y-2 text-slate-700">{children}</ol>,
  },
  listItem: {
    bullet: ({ children }) => <li>{children}</li>,
    number: ({ children }) => <li>{children}</li>,
  },
  marks: {
    link: ({ children, value }) => {
      const href: string = value?.href ?? '#';
      const isExternal = /^https?:\/\//i.test(href) && !href.includes('garmentdecor.com');
      return (
        <a
          href={href}
          className="font-medium text-brand-600 underline underline-offset-2 transition-colors hover:text-brand-700"
          {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          {children}
        </a>
      );
    },
  },
};

interface Props {
  value: PortableTextBlock[] | null | undefined;
}

export function PortableText({ value }: Props) {
  if (!value || !Array.isArray(value) || value.length === 0) return null;
  return <PT value={value} components={components} />;
}
