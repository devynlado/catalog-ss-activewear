'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import { Brand, Category } from '@/lib/types';
import { MAIN_CATEGORIES, parseCategoryParam, buildCategoryParam } from '@/lib/category-taxonomy';

interface ActiveFiltersProps {
  search?: string;
  category?: string;
  brand?: string;
  colorFamily?: string;
  attr?: string; // Comma-separated attribute category IDs
}

export function ActiveFilters({ search, category, brand, colorFamily, attr }: ActiveFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [brandName, setBrandName] = useState<string | null>(null);
  const [attributeNames, setAttributeNames] = useState<Map<string, string>>(new Map());
  
  // Parse attribute IDs (legacy `attr` param)
  const attributeIds = attr?.split(',').filter(Boolean) || [];

  // The `category` prop may bundle a main category plus one or more attribute
  // IDs (e.g. "21,406" = T-Shirts + Cotton). Split them so each attribute —
  // including dynamic ones like Material that have no static slug — shows as its
  // own removable chip instead of being hidden inside a single combined chip.
  const categoryIdList = category
    ? category.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n))
    : [];
  const mainCategoryId = categoryIdList.find(id => MAIN_CATEGORIES[id]) ?? null;
  const mainCategoryName = mainCategoryId ? MAIN_CATEGORIES[mainCategoryId].name : null;
  const categoryAttrIds = categoryIdList
    .filter(id => id !== mainCategoryId)
    .map(id => id.toString());

  // Fetch brand name if we have a brand filter
  useEffect(() => {
    if (!brand) {
      setBrandName(null);
      return;
    }

    const fetchBrandName = async () => {
      try {
        const res = await fetch('/api/brands');
        if (res.ok) {
          const data = await res.json();
          const foundBrand = (data.data as Brand[])?.find(
            (b) => b.id.toString() === brand
          );
          setBrandName(foundBrand?.name || null);
        }
      } catch (e) {
        console.error('Error fetching brand:', e);
      }
    };

    fetchBrandName();
  }, [brand]);

  // Fetch display names for every selected attribute ID — both the ones folded
  // into the category param (categoryAttrIds) and the legacy `attr` param.
  useEffect(() => {
    const ids = Array.from(new Set([...categoryAttrIds, ...attributeIds]));
    if (ids.length === 0) {
      setAttributeNames(new Map());
      return;
    }

    const fetchAttributeNames = async () => {
      try {
        const res = await fetch('/api/categories');
        if (res.ok) {
          const data = await res.json();
          const newNames = new Map<string, string>();
          for (const id of ids) {
            const found = (data.data as Category[])?.find(
              (c) => c.id.toString() === id
            );
            if (found) {
              newNames.set(id, found.name);
            }
          }
          setAttributeNames(newNames);
        }
      } catch (e) {
        console.error('Error fetching attribute names:', e);
      }
    };

    fetchAttributeNames();
  }, [category, attr]); // eslint-disable-line react-hooks/exhaustive-deps

  const removeFilter = (key: string) => {
    // For category, always navigate to /catalog since we use slug-based routing
    if (key === 'category') {
      const params = new URLSearchParams(searchParams.toString());
      // Keep other filters if any
      params.delete('category');
      params.delete('page');
      const queryString = params.toString();
      router.push(queryString ? `/catalog?${queryString}` : '/catalog', { scroll: false });
      return;
    }
    
    const params = new URLSearchParams(searchParams.toString());
    params.delete(key);
    params.delete('page');
    const queryString = params.toString();
    router.push(queryString ? `/catalog?${queryString}` : '/catalog', { scroll: false });
  };

  const clearAllFilters = () => {
    router.push('/catalog');
  };

  // Parse color families (can be comma-separated for multi-select)
  const colorFamilies = colorFamily?.split(',').filter(Boolean) || [];
  
  // Remove a single attribute that is folded into the category param (e.g. a
  // Material). Rebuild the slug-based category param without that ID so the main
  // category and any other attributes are preserved.
  const removeCategoryAttribute = (idToRemove: string) => {
    const remaining = parseCategoryParam(searchParams.get('category')).filter(
      id => id.toString() !== idToRemove
    );
    const params = new URLSearchParams(searchParams.toString());
    const newParam = buildCategoryParam(remaining);
    if (newParam) {
      params.set('category', newParam);
    } else {
      params.delete('category');
    }
    params.delete('page');
    const queryString = params.toString();
    router.push(queryString ? `/catalog?${queryString}` : '/catalog', { scroll: false });
  };

  // Remove a single attribute from the list
  const removeAttribute = (idToRemove: string) => {
    const remaining = attributeIds.filter(id => id !== idToRemove);
    const params = new URLSearchParams(searchParams.toString());
    if (remaining.length > 0) {
      params.set('attr', remaining.join(','));
    } else {
      params.delete('attr');
    }
    params.delete('page');
    const queryString = params.toString();
    router.push(queryString ? `/catalog?${queryString}` : '/catalog', { scroll: false });
  };
  
  const hasFilters = search || category || brand || colorFamilies.length > 0 || attributeIds.length > 0;

  if (!hasFilters) return null;

  return (
    <div className="mb-6 rounded-lg bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-500">Showing results for:</span>
        
        {search && (
          <FilterTag
            label={`"${search}"`}
            onRemove={() => removeFilter('search')}
            variant="primary"
          />
        )}
        
        {mainCategoryId && (
          <FilterTag
            label={mainCategoryName || `Category ${mainCategoryId}`}
            onRemove={() => removeFilter('category')}
          />
        )}

        {/* Attribute filters folded into the category param (Material, etc.) */}
        {categoryAttrIds.map((id) => (
          <FilterTag
            key={`cat-${id}`}
            label={attributeNames.get(id) || `Attribute ${id}`}
            onRemove={() => removeCategoryAttribute(id)}
          />
        ))}
        
        {brand && (
          <FilterTag
            label={brandName || `Brand ${brand}`}
            onRemove={() => removeFilter('brand')}
          />
        )}
        
        {colorFamilies.map((cf) => (
          <FilterTag
            key={cf}
            label={cf}
            onRemove={() => {
              // Remove this specific color from the list
              const remaining = colorFamilies.filter(c => c !== cf);
              const params = new URLSearchParams(searchParams.toString());
              if (remaining.length > 0) {
                params.set('colorFamily', remaining.join(','));
              } else {
                params.delete('colorFamily');
              }
              params.delete('page');
              router.push(`/catalog?${params.toString()}`, { scroll: false });
            }}
            variant="primary"
          />
        ))}
        
        {/* Attribute filters (Sleeve, Fit, Material, etc.) */}
        {attributeIds.map((id) => (
          <FilterTag
            key={id}
            label={attributeNames.get(id) || `Attribute ${id}`}
            onRemove={() => removeAttribute(id)}
          />
        ))}

        <button
          onClick={clearAllFilters}
          className="ml-2 text-sm text-slate-500 hover:text-slate-700 underline"
        >
          Clear all
        </button>
      </div>
    </div>
  );
}

function FilterTag({
  label,
  onRemove,
  variant = 'default',
}: {
  label: string;
  onRemove: () => void;
  variant?: 'default' | 'primary';
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${
        variant === 'primary'
          ? 'bg-brand-50 text-brand-700'
          : 'bg-stone-100 text-slate-700'
      }`}
    >
      {label}
      <button
        onClick={(e) => {
          e.preventDefault();
          onRemove();
        }}
        className="rounded-full p-0.5 hover:bg-black/10"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
