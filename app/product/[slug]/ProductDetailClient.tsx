'use client';

import { useState, useMemo, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ShoppingBag, ShoppingCart, Check, Info, Truck, Package, Palette, ArrowRight, Lock, ShieldCheck, Star, AlertCircle } from 'lucide-react';
import { Product, ProductColor, ProductSize, Category } from '@/lib/types';
import { formatPrice, cn, formatNumber } from '@/lib/utils';
import { useQuoteStore } from '@/lib/quote-store';
import { useCartStore } from '@/lib/cart-store';
import { useDiscountStore } from '@/lib/discount-store';
import { getItemWarehouse } from '@/lib/shipping';
import { GoogleDiscount } from '@/lib/google-discount';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ColorSwatches } from '@/components/builder/ColorSwatches';
import { SizeDistributionRow } from '@/components/builder/SizeDistributionRow';
import { SpecsContent } from '@/components/builder/SpecsAccordion';
import { DecorationMethodModal } from '@/components/builder/DecorationMethodModal';
import { trackViewItem, trackAddToCart, CartItem as GA4CartItem } from '@/lib/analytics';
import { ProductDescription } from './ProductDescription';
import { AdminNoteBanner } from './AdminNoteBanner';
import { resolveMinOrderQuantity } from '@/lib/product-rules';
import { hasTieredPricing, getTierTable, getTieredPrice, getBaseTierPrice, getNextTierSavings, getTierProgress, getCurrentTierSavings } from '@/lib/tiered-pricing';
import {
  isLa1801gdSamplePriceProduct,
  LA_1801GD_SAMPLE_PRICE_USD,
} from '@/lib/la-1801gd-sample-price';
import { ValuePropsStrip, SocialProofBanner, UseCaseCallouts, CuratedDescription, WhyThe1801GD, DecorationUpsell, BottomCTA } from '@/components/product/LA1801GDSections';
import { WishlistHeartButton } from '@/components/wishlist/WishlistHeartButton';

/**
 * Proxy Google Drive URLs through our image proxy to bypass CORS restrictions.
 * S3 and other URLs pass through unchanged.
 */
function proxyImageUrl(url: string): string {
  if (!url) return '';
  if (url.includes('drive.usercontent.google.com') || url.includes('drive.google.com')) {
    return `/api/image-proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

// Initial variant from URL params (resolved server-side)
interface InitialVariant {
  colorCode: string;
  colorName: string;
  sizeName: string; // empty string if only color was in URL
}

interface ProductDetailClientProps {
  product: Product;
  googleDiscount?: GoogleDiscount | null;
  initialVariant?: InitialVariant | null;
}

// Type for tracking quantities per color per size
type ColorQuantities = Record<string, Record<string, number>>;

// Helper to get "Popular for" tags based on product categories
function getPopularForTags(categories: Category[]): string[] {
  const categoryNames = categories.map(c => c.name.toLowerCase());
  
  if (categoryNames.some(n => n.includes('polo'))) 
    return ['Corporate', 'Uniforms', 'Golf Events'];
  if (categoryNames.some(n => n.includes('cap') || n.includes('hat') || n.includes('headwear'))) 
    return ['Promo', 'Teams', 'Retail', 'Events'];
  if (categoryNames.some(n => n.includes('hoodie') || n.includes('sweat') || n.includes('fleece'))) 
    return ['Streetwear', 'Merch', 'Teams', 'Events'];
  if (categoryNames.some(n => n.includes('jacket') || n.includes('outerwear'))) 
    return ['Corporate', 'Teams', 'Uniforms'];
  if (categoryNames.some(n => n.includes('tank'))) 
    return ['Events', 'Fitness', 'Promo'];
  if (categoryNames.some(n => n.includes('t-shirt') || n.includes('tee'))) 
    return ['Merch Drops', 'Events', 'Promo', 'Uniforms'];
  
  return ['Custom Apparel', 'Bulk Orders', 'Events'];
}

// Check if product is from LA Apparel (synthetic style IDs start with 9001xxx)
const isLAApparel = (styleId: number) => styleId >= 9001000 && styleId < 9010000;

export function ProductDetailClient({ product, googleDiscount: initialDiscount, initialVariant }: ProductDetailClientProps) {
  // Check if this is an LA Apparel product (needs special handling)
  const isLAApparelProduct = isLAApparel(product.styleId);

  const isLa1801gdSamplePricePage = isLa1801gdSamplePriceProduct(product);

  // Check if this product uses tiered (volume-discount) pricing
  const isTieredProduct = hasTieredPricing(product.styleId);
  const tierTable = isTieredProduct ? getTierTable(product.styleId) : null;
  
  // Check if this is an Otto Cap product (needs image proxy and different display)
  const isOttoCap = product.supplier === 'otto_cap';
  
  // Resolve initial color/size from URL params (PMax / Google Shopping landing)
  const resolvedInitialColor = initialVariant
    ? product.colors?.find(c => c.colorCode === initialVariant.colorCode) ?? null
    : null;
  
  // Track restored variant from persisted discount (return visits without URL params)
  const [restoredVariant, setRestoredVariant] = useState<InitialVariant | null>(null);
  const [restoredColor, setRestoredColor] = useState<ProductColor | null>(null);
  const [hasAttemptedRestore, setHasAttemptedRestore] = useState(!!initialVariant);
  
  // Unified variant: URL params take priority, then restored from store
  const effectiveVariant = initialVariant || restoredVariant;
  const effectiveResolvedColor = resolvedInitialColor || restoredColor;
  const isDiscountLanding = !!effectiveVariant && !!effectiveResolvedColor;
  const isReturnVisit = !initialVariant && !!restoredVariant;
  
  // Track selected colors (array for multi-color support)
  // Pre-select the initial variant color when landing from Google
  const [selectedColors, setSelectedColors] = useState<ProductColor[]>(
    resolvedInitialColor ? [resolvedInitialColor] : []
  );
  
  // Track quantities per color: { colorCode: { sizeName: quantity } }
  // Pre-fill qty 1 for the initial variant size when landing from Google
  const [colorQuantities, setColorQuantities] = useState<ColorQuantities>(() => {
    if (resolvedInitialColor && initialVariant?.sizeName) {
      return { [resolvedInitialColor.colorCode]: { [initialVariant.sizeName]: 1 } };
    }
    return {};
  });
  
  const [addedToQuote, setAddedToQuote] = useState(false);
  const [addedToCart, setAddedToCart] = useState(false);
  
  // Track which image view is active (flat and model views)
  const [activeView, setActiveView] = useState<'front' | 'back' | 'side' | 'modelFront' | 'modelBack' | 'modelSide'>('front');
  
  // Track if main image failed to load
  const [imageError, setImageError] = useState(false);
  
  // Track if specs section has been opened (for lazy loading)
  const [specsOpened, setSpecsOpened] = useState(false);
  
  // Custom image URL for additional images (Otto Cap)
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);

  const { addItem } = useQuoteStore();
  const { addItem: addToCart } = useCartStore();
  
  // Google automated discounts
  const { addDiscount, getDiscountByStyleId, getDiscountBySlug } = useDiscountStore();
  
  // Store the discount from URL param in the store for persistence, enriched with variant context
  useEffect(() => {
    if (initialDiscount) {
      addDiscount({
        ...initialDiscount,
        styleId: product.styleId,
        productSlug: product.slug,
        colorCode: initialVariant?.colorCode,
        colorName: initialVariant?.colorName,
        sizeName: initialVariant?.sizeName,
      });
    }
  }, [initialDiscount, addDiscount, product.styleId, product.slug, initialVariant]);
  
  // Restore variant from persisted discount on return visits (no URL params)
  useEffect(() => {
    if (initialVariant || hasAttemptedRestore) return;
    setHasAttemptedRestore(true);
    
    const stored = getDiscountByStyleId(product.styleId) || getDiscountBySlug(product.slug);
    if (!stored?.colorCode || !stored?.sizeName) return;
    
    const color = product.colors?.find(c => c.colorCode === stored.colorCode);
    if (!color) return;
    
    const size = color.sizes.find(s => s.name === stored.sizeName);
    if (!size) return;
    
    const variant: InitialVariant = {
      colorCode: stored.colorCode,
      colorName: stored.colorName || color.colorName,
      sizeName: stored.sizeName,
    };
    
    setRestoredVariant(variant);
    setRestoredColor(color);
    setSelectedColors([color]);
    setColorQuantities({ [color.colorCode]: { [stored.sizeName]: 1 } });
  }, [initialVariant, hasAttemptedRestore, getDiscountByStyleId, getDiscountBySlug, product.styleId, product.slug, product.colors]);
  
  // Get active discount (from store, which persists across navigation)
  const activeDiscount = getDiscountByStyleId(product.styleId) || getDiscountBySlug(product.slug) || initialDiscount;
  
  // Track view_item event on page load
  useEffect(() => {
    trackViewItem({
      itemId: product.styleId.toString(),
      itemName: product.title,
      itemBrand: product.brandName,
      itemCategory: product.categories?.[0]?.name,
      price: product.salePrice || product.price,
    });
  }, [product.styleId, product.title, product.brandName, product.categories, product.salePrice, product.price]);

  // Get the currently displayed color (for order summary purposes)
  const displayColor = selectedColors[0] || null;
  
  // For image display and thumbnails, use first selected color OR first available color
  // This allows users to interact with thumbnails before explicitly selecting a color
  const activeColor = selectedColors[0] || product.colors?.[0] || null;
  
  // Get the image URL based on active view
  // Uses activeColor so thumbnails work immediately on page load
  // Otto Cap images are proxied through /api/image-proxy to bypass CORS
  const getActiveImageUrl = () => {
    // If custom image is set (from clicking additional images), use it
    if (customImageUrl) return customImageUrl;
    
    if (!activeColor) return proxyImageUrl(product.imageUrl);
    
    // Otto Cap doesn't have on-model images
    if (isOttoCap) {
      switch (activeView) {
        case 'back':
          return proxyImageUrl(activeColor.backImage || product.imageUrl);
        case 'side':
          return proxyImageUrl(activeColor.sideImage || product.imageUrl);
        default:
          return proxyImageUrl(activeColor.frontImage || product.imageUrl);
      }
    }
    
    switch (activeView) {
      case 'back':
        return activeColor.backImage || product.imageUrl;
      case 'side':
        return activeColor.sideImage || product.imageUrl;
      case 'modelFront':
        return activeColor.onModelFrontImage || activeColor.frontImage || product.imageUrl;
      case 'modelBack':
        return activeColor.onModelBackImage || activeColor.backImage || product.imageUrl;
      case 'modelSide':
        return activeColor.onModelSideImage || activeColor.sideImage || product.imageUrl;
      default:
        // Front view: try colorFrontImage, then model, then styleImage
        return activeColor.frontImage || activeColor.onModelFrontImage || product.imageUrl;
    }
  };
  const imageUrl = getActiveImageUrl();
  
  // Price logic
  const basePrice = product.salePrice || product.price;
  const hasDiscount = product.salePrice && product.salePrice < product.price;

  // Find the site-displayed price for the matched size from the URL.
  // This enables an apples-to-apples comparison with Google's SKU-level discount price.
  // e.g., Google discounts 3XL from $9.88 → $8.97, and our site shows 3XL at $9.45.
  // Without this, we'd compare $8.97 against the product-level $4.93 and see no discount.
  const { matchedSizePrice, matchedSizeRetailPrice } = useMemo(() => {
    if (!effectiveResolvedColor || !effectiveVariant?.sizeName) {
      return { matchedSizePrice: null as number | null, matchedSizeRetailPrice: null as number | null };
    }
    const matchedSize = effectiveResolvedColor.sizes.find(
      s => s.name === effectiveVariant.sizeName
    );
    if (!matchedSize) {
      return { matchedSizePrice: null as number | null, matchedSizeRetailPrice: null as number | null };
    }
    return {
      matchedSizePrice: matchedSize.salePrice || matchedSize.price,
      matchedSizeRetailPrice: matchedSize.price,
    };
  }, [effectiveResolvedColor, effectiveVariant]);

  // Calculate proportional discount percentage for Google automated discounts.
  // On initial landing (URL has pv2 + color + size): compute from the matched size's site price.
  // On return visits (no URL params): use the stored discountPercent from the persisted discount.
  const googleDiscountPercent = useMemo(() => {
    if (!activeDiscount) return 0;
    // Prefer stored percent from a previous visit (avoids fallback to wrong base price)
    if (activeDiscount.discountPercent && activeDiscount.discountPercent > 0) {
      return activeDiscount.discountPercent;
    }
    // Fresh computation for initial landing: use matched size price for accuracy
    const referencePrice = matchedSizePrice || basePrice;
    if (activeDiscount.price >= referencePrice) return 0;
    return (referencePrice - activeDiscount.price) / referencePrice;
  }, [activeDiscount, matchedSizePrice, basePrice]);

  // Store the discount from the initial landing (pv2 JWT) with styleId + discountPercent
  // so it can be retrieved and applied correctly on return visits without URL params.
  useEffect(() => {
    if (initialDiscount) {
      const percent = matchedSizePrice && initialDiscount.price < matchedSizePrice
        ? (matchedSizePrice - initialDiscount.price) / matchedSizePrice
        : undefined;
      addDiscount({
        ...initialDiscount,
        styleId: product.styleId,
        discountPercent: percent && percent > 0 ? percent : undefined,
      });
    }
  }, [initialDiscount, addDiscount, product.styleId, matchedSizePrice]);

  // Google discount is active when we successfully calculated a positive discount percentage
  const hasGoogleDiscount = !!activeDiscount && googleDiscountPercent > 0;

  // Hero variant-specific prices (for "Your Selection" block)
  // Shows the Google-discounted price for the exact size the user clicked on
  const heroDisplayPrice = hasGoogleDiscount && matchedSizePrice
    ? activeDiscount!.price
    : (matchedSizePrice || basePrice);
  // Hero strikethrough: must be HIGHER than display price, otherwise hide it
  const heroOriginalPrice = (() => {
    if (hasGoogleDiscount && matchedSizePrice) {
      // Google discount active: strikethrough is the regular site price for this size
      return matchedSizePrice;
    }
    // No Google discount: use the matched size's retail price only if it's higher
    const retailRef = matchedSizeRetailPrice || null;
    if (retailRef && retailRef > heroDisplayPrice) return retailRef;
    return null;
  })();

  // Calculate base price (lowest S-XL price, excluding plus size upcharges)
  // When landing from Google, scope to the initial color so the "From" price
  // matches the hero and size table — no conflicting numbers on the page.
  const basePriceDisplay = useMemo(() => {
    if (isLa1801gdSamplePricePage) {
      return {
        hasPrice: true,
        price: LA_1801GD_SAMPLE_PRICE_USD,
        originalMinPrice: null as number | null,
        originalMinRetail: null as number | null,
      };
    }
    // For tiered products, use the tier-1 base price from config (authoritative)
    if (isTieredProduct) {
      const tierBase = getBaseTierPrice(product.styleId, 'M') ?? 0;
      if (tierBase > 0) {
        const effectivePrice = googleDiscountPercent > 0
          ? Math.round(tierBase * (1 - googleDiscountPercent) * 100) / 100
          : tierBase;
        return {
          hasPrice: true,
          price: effectivePrice,
          originalMinPrice: googleDiscountPercent > 0 ? tierBase : null,
          originalMinRetail: null as number | null,
        };
      }
    }

    // Choose which colors to consider: initial color only (discount landing) or all colors
    const colorsToConsider = isDiscountLanding && effectiveResolvedColor
      ? [effectiveResolvedColor]
      : (product.colors || []);

    // Standard size filter (exclude plus-size upcharges)
    const isStandardSize = (sizeName: string) => {
      const upper = sizeName.toUpperCase();
      return !upper.includes('2X') && !upper.includes('3X') && 
             !upper.includes('4X') && !upper.includes('5X');
    };

    // Effective per-size price the site shows (salePrice when it's a real,
    // positive sale, otherwise retail). Mirrors handleAddToCart's precedence.
    const priceOf = (size: ProductSize) =>
      size.salePrice && size.salePrice > 0 ? size.salePrice : size.price;

    // IMPORTANT: exclude non-positive prices. SS returns some variants with no
    // price (retail_price = 0 / cogs = 0 for discontinued/unavailable SKUs). A
    // raw Math.min over those would render "From $0" even when the product has
    // plenty of priced sizes — this is the bug. We filter `> 0` here so the PDP
    // behaves like the catalog card (transformProductWithSkus) and the cart,
    // which already ignore unpriced variants.
    const allBasePrices = colorsToConsider.flatMap(color =>
      color.sizes
        .filter(size => isStandardSize(size.name))
        .map(priceOf)
        .filter(p => p > 0)
    );

    // Min retail price (price only, ignoring salePrice) — for sale strikethrough
    const allRetailPrices = colorsToConsider.flatMap(color =>
      color.sizes
        .filter(size => isStandardSize(size.name))
        .map(size => size.price)
        .filter(p => p > 0)
    );
    
    // If no standard sizes are priced, fall back to all sizes for the considered colors
    const pricesToConsider = allBasePrices.length > 0 
      ? allBasePrices 
      : colorsToConsider.flatMap(color => color.sizes.map(priceOf).filter(p => p > 0));

    const retailToConsider = allRetailPrices.length > 0
      ? allRetailPrices
      : colorsToConsider.flatMap(color => color.sizes.map(size => size.price).filter(p => p > 0));
    
    if (pricesToConsider.length === 0) {
      // Every considered variant is unpriced. Fall back to the product-level
      // price (min of priced SKUs, computed in transformProductWithSkus) so we
      // never show $0; only show "Request Quote" when even that is unavailable.
      if (basePrice > 0) {
        const effective = googleDiscountPercent > 0
          ? Math.round(basePrice * (1 - googleDiscountPercent) * 100) / 100
          : basePrice;
        return {
          hasPrice: true,
          price: effective,
          originalMinPrice: googleDiscountPercent > 0 ? basePrice : null,
          originalMinRetail: null as number | null,
        };
      }
      return { hasPrice: false, price: 0, originalMinPrice: null as number | null, originalMinRetail: null as number | null };
    }

    const minPrice = Math.min(...pricesToConsider);
    const minRetailPrice = retailToConsider.length > 0 ? Math.min(...retailToConsider) : null;
    
    // Apply Google discount proportionally if active
    const effectiveMinPrice = googleDiscountPercent > 0
      ? Math.round(minPrice * (1 - googleDiscountPercent) * 100) / 100
      : minPrice;

    return { 
      hasPrice: true, 
      price: effectiveMinPrice,
      originalMinPrice: googleDiscountPercent > 0 ? minPrice : null,
      originalMinRetail: minRetailPrice, // color-scoped retail for sale strikethrough
    };
  }, [product.colors, product.styleId, googleDiscountPercent, isDiscountLanding, effectiveResolvedColor, isTieredProduct, isLa1801gdSamplePricePage, basePrice]);
  
  // Helper to validate image URLs (must be http/https)
  const isValidImageUrl = (url: string | undefined | null): url is string => {
    if (!url) return false;
    return url.startsWith('http://') || url.startsWith('https://');
  };
  
  // Reset image error state when URL changes
  useEffect(() => {
    setImageError(false);
  }, [imageUrl]);

  // Calculate total pieces across all colors and sizes
  const totalPieces = useMemo(() => {
    let total = 0;
    Object.values(colorQuantities).forEach((sizeQtys) => {
      Object.values(sizeQtys).forEach((qty) => {
        total += qty;
      });
    });
    return total;
  }, [colorQuantities]);

  // Calculate number of unique color/size combinations
  const totalLineItems = useMemo(() => {
    let count = 0;
    Object.values(colorQuantities).forEach((sizeQtys) => {
      count += Object.keys(sizeQtys).length;
    });
    return count;
  }, [colorQuantities]);

  // Calculate per-color subtotals and grand total using tiered pricing when applicable
  const { colorSubtotals, grandTotal } = useMemo(() => {
    const subtotals: Array<{ colorCode: string; colorName: string; pieces: number; total: number }> = [];
    let grand = 0;

    selectedColors.forEach((color) => {
      const sizeQtys = colorQuantities[color.colorCode] || {};
      let colorPieces = 0;
      let colorTotal = 0;

      Object.entries(sizeQtys).forEach(([sizeName, qty]) => {
        if (qty > 0) {
          const size = color.sizes.find((s) => s.name === sizeName);
          if (size) {
            // Fall back to the product-level price when this variant is
            // unpriced (salePrice/price = 0), matching handleAddToCart so the
            // summary never charges $0 for an added line.
            const fallback = size.salePrice || size.price || basePrice;
            let unitPrice: number;
            if (isLa1801gdSamplePricePage) {
              unitPrice = LA_1801GD_SAMPLE_PRICE_USD;
            } else if (isTieredProduct) {
              unitPrice = getTieredPrice(product.styleId, sizeName, Math.max(totalPieces, 1), fallback);
            } else {
              unitPrice = fallback;
            }
            if (!isLa1801gdSamplePricePage && googleDiscountPercent > 0) {
              unitPrice = Math.round(unitPrice * (1 - googleDiscountPercent) * 100) / 100;
            }
            colorPieces += qty;
            colorTotal += unitPrice * qty;
          }
        }
      });

      if (colorPieces > 0) {
        subtotals.push({
          colorCode: color.colorCode,
          colorName: color.colorName,
          pieces: colorPieces,
          total: colorTotal,
        });
        grand += colorTotal;
      }
    });

    return { colorSubtotals: subtotals, grandTotal: grand };
  }, [selectedColors, colorQuantities, googleDiscountPercent, totalPieces, isTieredProduct, product.styleId, isLa1801gdSamplePricePage, basePrice]);

  // Effective min-order-quantity per (color, size) for the currently-selected
  // colors. Resolved once and reused for both the per-row inline error display
  // and the summary banner above the Add to Cart button.
  const minQtyByColor = useMemo(() => {
    const out: Record<string, Record<string, number | null>> = {};
    for (const color of selectedColors) {
      const map: Record<string, number | null> = {};
      for (const size of color.sizes) {
        map[size.name] = resolveMinOrderQuantity(
          product.minOrderQuantity,
          size.minOrderQuantity,
        );
      }
      out[color.colorCode] = map;
    }
    return out;
  }, [selectedColors, product.minOrderQuantity]);

  // Lines whose entered quantity is below the applicable minimum. Empty array
  // means "Add to Cart" is allowed to proceed (subject to totalPieces > 0).
  const minQuantityViolations = useMemo(() => {
    const violations: Array<{
      colorCode: string;
      colorName: string;
      sizeName: string;
      qty: number;
      min: number;
    }> = [];
    for (const color of selectedColors) {
      const sizeQtys = colorQuantities[color.colorCode] || {};
      for (const size of color.sizes) {
        const qty = sizeQtys[size.name] || 0;
        if (qty <= 0) continue;
        const min = minQtyByColor[color.colorCode]?.[size.name] ?? null;
        if (min == null) continue;
        if (qty < min) {
          violations.push({
            colorCode: color.colorCode,
            colorName: color.colorName,
            sizeName: size.name,
            qty,
            min,
          });
        }
      }
    }
    return violations;
  }, [selectedColors, colorQuantities, minQtyByColor]);

  const hasMinViolations = minQuantityViolations.length > 0;

  // Handle color swatch click - toggle selection
  const handleColorClick = (color: ProductColor | null) => {
    if (!color) return;

    const isSelected = selectedColors.some((c) => c.colorCode === color.colorCode);
    
    if (isSelected) {
      // Remove from selection
      setSelectedColors(selectedColors.filter((c) => c.colorCode !== color.colorCode));
      // Also remove quantities for this color
      const newQuantities = { ...colorQuantities };
      delete newQuantities[color.colorCode];
      setColorQuantities(newQuantities);
    } else {
      // Add to selection at the FRONT so it becomes the active preview color
      // and its size row appears at the top
      setSelectedColors([color, ...selectedColors]);
      // Reset to front view when adding a new color
      setActiveView('front');
      // Clear custom image URL when changing colors
      setCustomImageUrl(null);
    }
  };

  // Handle quantity changes for a specific color
  const handleQuantitiesChange = (colorCode: string, quantities: Record<string, number>) => {
    setColorQuantities({
      ...colorQuantities,
      [colorCode]: quantities,
    });
  };

  // Remove a color row
  const handleRemoveColor = (colorCode: string) => {
    setSelectedColors(selectedColors.filter((c) => c.colorCode !== colorCode));
    const newQuantities = { ...colorQuantities };
    delete newQuantities[colorCode];
    setColorQuantities(newQuantities);
  };

  // Add all items to quote
  const handleAddToQuote = () => {
    if (totalPieces === 0) return;

    // Loop through all colors and sizes with quantities
    Object.entries(colorQuantities).forEach(([colorCode, sizeQtys]) => {
      const color = selectedColors.find((c) => c.colorCode === colorCode);
      if (!color) return;

      // Build available sizes array for this color
      const availableSizes = color.sizes.map(s => ({
        name: s.name,
        code: s.code,
        price: s.price,
        inStock: s.qty > 0,
      }));

      Object.entries(sizeQtys).forEach(([sizeName, quantity]) => {
        if (quantity <= 0) return;

        const sizeInfo = color.sizes.find((s) => s.name === sizeName);

        addItem({
          productId: product.id,
          styleId: product.styleId,
          styleName: product.styleName,
          brandName: product.brandName,
          colorName: color.colorName,
          colorCode: color.colorCode,
          sizeName,
          quantity,
          unitPrice: isLa1801gdSamplePricePage
            ? LA_1801GD_SAMPLE_PRICE_USD
            : (sizeInfo?.salePrice || sizeInfo?.price || basePrice),
          imageUrl: color.frontImage || product.imageUrl,
        });
      });
    });

    setAddedToQuote(true);
    
    // Reset selections after adding
    setTimeout(() => {
      setAddedToQuote(false);
      setSelectedColors([]);
      setColorQuantities({});
    }, 2000);
  };

  // Add all items to cart (for direct checkout)
  const handleAddToCart = () => {
    if (totalPieces === 0) return;
    // Defensive guard: the button is disabled when this is true, but a
    // misclick race or a future caller shouldn't push below-minimum lines.
    if (hasMinViolations) return;

    // Build items for GA4 tracking
    const ga4Items: GA4CartItem[] = [];

    // Loop through all colors and sizes with quantities
    Object.entries(colorQuantities).forEach(([colorCode, sizeQtys]) => {
      const color = selectedColors.find((c) => c.colorCode === colorCode);
      if (!color) return;

      // Build available sizes array for this color
      const availableSizes = color.sizes.map(s => ({
        name: s.name,
        code: s.code,
        price: s.price,
        inStock: s.qty > 0,
      }));

      Object.entries(sizeQtys).forEach(([sizeName, quantity]) => {
        if (quantity <= 0) return;

        const sizeInfo = color.sizes.find((s) => s.name === sizeName);
        const sku = sizeInfo?.sku || `${product.styleId}-${colorCode}-${sizeName}`;

        // For tiered products, store the tier-1 base price; the cart computes
        // the actual volume-discounted price dynamically.
        const regularPrice = isLa1801gdSamplePricePage
          ? LA_1801GD_SAMPLE_PRICE_USD
          : isTieredProduct
            ? (getBaseTierPrice(product.styleId, sizeName) ?? (sizeInfo?.salePrice || sizeInfo?.price || basePrice))
            : (sizeInfo?.salePrice || sizeInfo?.price || basePrice);
        const finalPrice =
          !isLa1801gdSamplePricePage && googleDiscountPercent > 0
            ? Math.round(regularPrice * (1 - googleDiscountPercent) * 100) / 100
            : regularPrice;
        const hasActiveDiscount =
          !isLa1801gdSamplePricePage && googleDiscountPercent > 0 && finalPrice < regularPrice;

        addToCart({
          sku,
          styleId: product.styleId,
          styleName: product.styleName,
          productTitle: product.title || `${product.brandName} ${product.styleName}`,
          brandName: product.brandName,
          colorName: color.colorName,
          colorCode: color.colorCode,
          sizeName,
          quantity,
          unitPrice: regularPrice,
          overrideUnitPrice: isLa1801gdSamplePricePage ? LA_1801GD_SAMPLE_PRICE_USD : undefined,
          googleDiscountPercent: hasActiveDiscount ? googleDiscountPercent : undefined,
          discountedPrice: hasActiveDiscount ? finalPrice : undefined,
          discountSource: hasActiveDiscount ? 'google' : undefined,
          imageUrl: color.frontImage || product.imageUrl,
          availableSizes,
          minOrderQuantity: resolveMinOrderQuantity(
            product.minOrderQuantity,
            sizeInfo?.minOrderQuantity,
          ),
        });

        // Add to GA4 items array
        ga4Items.push({
          sku,
          styleId: product.styleId,
          styleName: product.styleName,
          productTitle: product.title,
          brandName: product.brandName,
          colorName: color.colorName,
          colorCode: colorCode,
          sizeName,
          quantity,
          unitPrice: regularPrice,
          discountedPrice: hasActiveDiscount ? finalPrice : undefined,
        });
      });
    });

    // Track add_to_cart event
    if (ga4Items.length > 0) {
      const totalValue = ga4Items.reduce((sum, item) => 
        sum + (item.discountedPrice ?? item.unitPrice) * item.quantity, 0
      );
      trackAddToCart({ items: ga4Items, value: totalValue });
    }

    setAddedToCart(true);
    
    // Reset selections after adding
    setTimeout(() => {
      setAddedToCart(false);
      setSelectedColors([]);
      setColorQuantities({});
    }, 2000);
  };

  // Quote is an inquiry, so a below-minimum quote is OK — the customer may
  // be asking sales whether the minimum can be waived.
  const canAddToQuote = totalPieces > 0;
  // Cart → checkout is the order path; the rule says we reject below-minimum
  // orders, so block here. The summary banner explains why.
  const canAddToCart = totalPieces > 0 && !hasMinViolations;

  return (
    <div className="grid gap-6 lg:gap-8 lg:grid-cols-[40fr_60fr]">
      {/* Left: Images (45%) */}
      <div className="space-y-3 lg:space-y-4">
        {/* Main Image - constrained height on mobile to show product info above fold - Enhanced depth */}
        <div className="relative w-full overflow-hidden rounded-xl lg:rounded-2xl border border-stone-200 max-h-[50vh] lg:max-h-none flex items-center justify-center bg-white shadow-xl shadow-stone-300/40 min-h-[300px] lg:min-h-[400px]">
          {hasDiscount && (
            <Badge variant="error" className="absolute left-3 top-3 lg:left-4 lg:top-4 z-10">
              Sale
            </Badge>
          )}
          {imageUrl && !imageError ? (
            <Image
              src={imageUrl}
              alt={product.title}
              width={800}
              height={800}
              className="w-full h-auto max-h-[50vh] lg:max-h-none object-contain"
              priority
              onError={() => setImageError(true)}
            />
          ) : (
            <div className="flex aspect-square w-full items-center justify-center bg-stone-50 text-slate-300">
              <ShoppingBag className="h-24 w-24 lg:h-32 lg:w-32" />
            </div>
          )}
        </div>

        {/* Thumbnail Images - horizontal scroll on mobile, wrap on desktop */}
        {activeColor && (
          isValidImageUrl(activeColor.backImage) || 
          isValidImageUrl(activeColor.sideImage) || 
          (!isOttoCap && (isValidImageUrl(activeColor.onModelFrontImage) || 
          isValidImageUrl(activeColor.onModelBackImage) || 
          isValidImageUrl(activeColor.onModelSideImage))) ||
          (isOttoCap && activeColor.additionalImages && activeColor.additionalImages.length > 0)
        ) && (
          <div className="flex gap-2 lg:gap-3 overflow-x-auto pb-2 lg:pb-0 lg:flex-wrap -mx-4 px-4 lg:mx-0 lg:px-0">
            {/* Flat product images */}
            {isValidImageUrl(activeColor.frontImage) && (
              <button 
                onClick={() => { setActiveView('front'); setCustomImageUrl(null); }}
                className={cn(
                  "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                  activeView === 'front' && !customImageUrl
                    ? "border-brand-500 ring-2 ring-brand-200" 
                    : "border-stone-200 hover:border-stone-400"
                )}
                title="Front view"
              >
                <Image
                  src={isOttoCap ? proxyImageUrl(activeColor.frontImage) : activeColor.frontImage}
                  alt="Front"
                  width={80}
                  height={80}
                  className="h-14 lg:h-20 w-auto"
                />
              </button>
            )}
            {isValidImageUrl(activeColor.backImage) && (
              <button 
                onClick={() => { setActiveView('back'); setCustomImageUrl(null); }}
                className={cn(
                  "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                  activeView === 'back' && !customImageUrl
                    ? "border-brand-500 ring-2 ring-brand-200" 
                    : "border-stone-200 hover:border-stone-400"
                )}
                title="Back view"
              >
                <Image
                  src={isOttoCap ? proxyImageUrl(activeColor.backImage) : activeColor.backImage}
                  alt="Back"
                  width={80}
                  height={80}
                  className="h-14 lg:h-20 w-auto"
                />
              </button>
            )}
            {isValidImageUrl(activeColor.sideImage) && (
              <button 
                onClick={() => { setActiveView('side'); setCustomImageUrl(null); }}
                className={cn(
                  "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                  activeView === 'side' && !customImageUrl
                    ? "border-brand-500 ring-2 ring-brand-200" 
                    : "border-stone-200 hover:border-stone-400"
                )}
                title="Side view"
              >
                <Image
                  src={isOttoCap ? proxyImageUrl(activeColor.sideImage) : activeColor.sideImage}
                  alt="Side"
                  width={80}
                  height={80}
                  className="h-14 lg:h-20 w-auto"
                />
              </button>
            )}
            
            {/* Model images (on-model photography) - S&S only, not for Otto Cap */}
            {!isOttoCap && isValidImageUrl(activeColor.onModelFrontImage) && (
              <button 
                onClick={() => setActiveView('modelFront')}
                className={cn(
                  "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                  activeView === 'modelFront' 
                    ? "border-brand-500 ring-2 ring-brand-200" 
                    : "border-stone-200 hover:border-stone-400"
                )}
                title="Model front view"
              >
                <Image
                  src={activeColor.onModelFrontImage}
                  alt="Model Front"
                  width={80}
                  height={80}
                  className="h-14 lg:h-20 w-auto"
                />
              </button>
            )}
            {!isOttoCap && isValidImageUrl(activeColor.onModelBackImage) && (
              <button 
                onClick={() => setActiveView('modelBack')}
                className={cn(
                  "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                  activeView === 'modelBack' 
                    ? "border-brand-500 ring-2 ring-brand-200" 
                    : "border-stone-200 hover:border-stone-400"
                )}
                title="Model back view"
              >
                <Image
                  src={activeColor.onModelBackImage}
                  alt="Model Back"
                  width={80}
                  height={80}
                  className="h-14 lg:h-20 w-auto"
                />
              </button>
            )}
            {!isOttoCap && isValidImageUrl(activeColor.onModelSideImage) && (
              <button 
                onClick={() => setActiveView('modelSide')}
                className={cn(
                  "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                  activeView === 'modelSide' 
                    ? "border-brand-500 ring-2 ring-brand-200" 
                    : "border-stone-200 hover:border-stone-400"
                )}
                title="Model side view"
              >
                <Image
                  src={activeColor.onModelSideImage}
                  alt="Model Side"
                  width={80}
                  height={80}
                  className="h-14 lg:h-20 w-auto"
                />
              </button>
            )}
            
            {/* Additional images gallery - Otto Cap only (image_4 through image_10) */}
            {isOttoCap && activeColor.additionalImages && activeColor.additionalImages.map((img, index) => (
              isValidImageUrl(img) && (
                <button 
                  key={`additional-${index}`}
                  onClick={() => setCustomImageUrl(proxyImageUrl(img))}
                  className={cn(
                    "flex-shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                    customImageUrl === proxyImageUrl(img)
                      ? "border-brand-500 ring-2 ring-brand-200" 
                      : "border-stone-200 hover:border-stone-400"
                  )}
                  title={`Additional view ${index + 1}`}
                >
                  <Image
                    src={proxyImageUrl(img)}
                    alt={`Additional view ${index + 1}`}
                    width={80}
                    height={80}
                    className="h-14 lg:h-20 w-auto"
                  />
                </button>
              )
            ))}
          </div>
        )}
      </div>

      {/* Right: Product Details */}
      <div className="space-y-4 lg:space-y-5">
        {/* Product Info Card - Enhanced depth */}
        <div className="rounded-2xl border border-stone-200 bg-white p-4 lg:p-6 shadow-xl shadow-stone-300/40">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-xs lg:text-sm font-semibold uppercase tracking-wide text-brand-600">
                  {product.brandName}
                </p>
                {isLAApparelProduct && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-50 border border-green-200 px-2 py-0.5 text-[10px] font-semibold text-green-700 uppercase tracking-wide">
                    <ShieldCheck className="h-3 w-3" />
                    Authorized Reseller
                  </span>
                )}
              </div>
              <h1 className="mt-1 lg:mt-2 text-xl lg:text-3xl font-bold text-slate-900">
                {product.title || `${product.brandName} ${product.styleName}`}
              </h1>
              <p className="text-xs lg:text-sm text-slate-500 font-medium">
                Style #{product.styleName}
              </p>
              {/* Review summary (clickable, scrolls to reviews) */}
              {product.reviewCount != null && product.reviewCount > 0 && product.avgRating != null && (
                <button
                  onClick={() => document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' })}
                  className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600 hover:text-brand-600 transition-colors"
                >
                  <div className="flex items-center gap-0.5">
                    {Array.from({ length: 5 }, (_, i) => (
                      <Star
                        key={i}
                        className={cn(
                          'h-3.5 w-3.5',
                          i < Math.round(product.avgRating!)
                            ? 'fill-amber-400 text-amber-400'
                            : 'fill-stone-200 text-stone-300'
                        )}
                      />
                    ))}
                  </div>
                  <span className="font-medium">{product.avgRating.toFixed(1)}</span>
                  <span className="text-slate-400">({product.reviewCount} review{product.reviewCount !== 1 ? 's' : ''})</span>
                </button>
              )}
            </div>
            <WishlistHeartButton
              styleId={product.styleId}
              variant="pdp"
              showLabel
              className="shrink-0 mt-1"
            />
          </div>

          {/* Price Display - Clean and minimal */}
          <div className="mt-4 lg:mt-5">
            {!basePriceDisplay.hasPrice ? (
              <span className="text-lg lg:text-xl font-semibold text-brand-600">
                Request Quote for Pricing
              </span>
            ) : (
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-base text-slate-500 font-medium">
                  {isLa1801gdSamplePricePage ? 'Sample price' : 'From'}
                </span>
                
                {/* Main price - bold and prominent */}
                <span className="text-3xl lg:text-4xl font-bold text-slate-900">
                  {formatPrice(basePriceDisplay.price)}
                </span>
                
                {/* Per piece label + volume floor hint for tiered products */}
                <span className="text-base text-slate-500 font-medium">each</span>
                {isTieredProduct && tierTable && !isLa1801gdSamplePricePage && (
                  <span className="text-xs text-brand-600 font-semibold">
                    · As low as {formatPrice(tierTable.tiers[tierTable.tiers.length - 1].prices[0])} at {tierTable.tiers[tierTable.tiers.length - 1].label}
                  </span>
                )}
                
                {/* Original price strikethrough — must be HIGHER than displayed price */}
                {basePriceDisplay.originalMinPrice && basePriceDisplay.originalMinPrice > basePriceDisplay.price ? (
                  <span className="text-lg text-slate-400 line-through ml-1">
                    {formatPrice(basePriceDisplay.originalMinPrice)}
                  </span>
                ) : basePriceDisplay.originalMinRetail && basePriceDisplay.originalMinRetail > basePriceDisplay.price ? (
                  <span className="text-lg text-slate-400 line-through ml-1">
                    {formatPrice(basePriceDisplay.originalMinRetail)}
                  </span>
                ) : null}
                
                {/* Sale / Extra X% Off badge — only when strikethrough is visible */}
                {basePriceDisplay.originalMinPrice && basePriceDisplay.originalMinPrice > basePriceDisplay.price ? (
                  <span className="ml-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-sm font-semibold">
                    Extra {Math.round(googleDiscountPercent * 100)}% Off
                  </span>
                ) : basePriceDisplay.originalMinRetail && basePriceDisplay.originalMinRetail > basePriceDisplay.price ? (
                  <span className="ml-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-sm font-semibold">
                    Sale
                  </span>
                ) : null}
              </div>
            )}
          </div>

          {/* Admin note — customer-visible notice from /admin/products */}
          <AdminNoteBanner note={product.adminNote} />

          {/* Tiered Pricing Table */}
          {tierTable && !isLa1801gdSamplePricePage && (
            <div className="mt-4 rounded-xl border border-brand-100 bg-gradient-to-br from-brand-50/40 to-white p-3 lg:p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-brand-700 mb-2">Volume Pricing</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th className="text-left pb-1.5 font-medium">Qty</th>
                    {tierTable.sizeGroups.map((sg, i) => (
                      <th key={sg} className={cn("text-right pb-1.5 font-medium", i === 3 && "hidden sm:table-cell")}>{sg}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tierTable.tiers.map((tier, idx) => {
                    const isActive = totalPieces >= tier.minQty && totalPieces <= tier.maxQty;
                    return (
                      <tr
                        key={idx}
                        className={cn(
                          'transition-colors',
                          isActive
                            ? 'bg-brand-100/60 font-semibold text-brand-800'
                            : 'text-slate-700',
                        )}
                      >
                        <td className="py-1 pr-2 text-left text-xs">{tier.label}</td>
                        {tier.prices.map((p, i) => (
                          <td key={i} className={cn("py-1 text-right text-xs tabular-nums", i === 3 && "hidden sm:table-cell")}>
                            {formatPrice(p)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {/* Savings callout when user is in tier 2+ */}
              {(() => {
                const savings = getCurrentTierSavings(product.styleId, totalPieces);
                if (!savings) return null;
                return (
                  <div className="mt-2 flex items-center gap-2 rounded-xl bg-green-50 border border-green-200 px-3 py-2">
                    <span className="text-xs font-bold text-green-700">
                      Saving {formatPrice(savings.savingsPerUnit)}/pc with volume pricing — {formatPrice(savings.totalSavings)} total savings!
                    </span>
                  </div>
                );
              })()}

              {/* Enhanced upsell nudge with total dollar savings */}
              {(() => {
                const upsell = getNextTierSavings(product.styleId, totalPieces);
                if (!upsell) return null;
                return (
                  <p className="mt-2 text-xs text-brand-600 font-medium">
                    Add {upsell.unitsNeeded} more {upsell.unitsNeeded === 1 ? 'piece' : 'pieces'} to unlock {formatPrice(upsell.savingsPerUnit)}/pc savings — save {formatPrice(upsell.totalSavings)} on your order!
                  </p>
                );
              })()}

              {/* Tier progress bar */}
              {(() => {
                const progress = getTierProgress(product.styleId, totalPieces);
                if (!progress || progress.atMaxTier || totalPieces === 0) return null;
                return (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span>{totalPieces} of {progress.nextMin} pcs</span>
                      <span className="font-semibold text-brand-600">{progress.nextLabel}</span>
                    </div>
                    <div className="h-2 rounded-full bg-brand-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-600 shadow-sm shadow-brand-500/25 transition-all duration-500"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Popular For Tags */}
          {product.categories && product.categories.length > 0 && !isTieredProduct && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 font-medium">Popular for:</span>
              {getPopularForTags(product.categories).map(tag => (
                <span 
                  key={tag} 
                  className="px-2 py-0.5 text-xs bg-stone-100 text-slate-600 rounded-full"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* 1801GD: Value props + social proof (replaces generic "Popular For" tags) */}
          {product.styleName === '1801GD' && (
            <>
              <ValuePropsStrip />
              <SocialProofBanner />
              <UseCaseCallouts />
            </>
          )}
        </div>

        {/* Google/PMax Landing or Return Visit: discount hero block */}
        {isDiscountLanding && effectiveResolvedColor && (() => {
          const remainingMs = (activeDiscount?.expiresAt ?? 0) - Date.now();
          const remainingHours = Math.max(0, Math.floor(remainingMs / (1000 * 60 * 60)));
          const remainingMinutes = Math.max(0, Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60)));
          const timeLabel = remainingHours > 0
            ? `Price valid for ${remainingHours}h remaining`
            : `Price valid for ${remainingMinutes}m remaining`;

          return (
          <div className="rounded-2xl border-2 border-brand-200 bg-gradient-to-br from-brand-50 via-white to-brand-50/30 p-4 lg:p-6 shadow-xl shadow-brand-300/20">
            {/* Header */}
            <div className="flex items-center gap-2 mb-4">
              {isReturnVisit ? (
                <Lock className="h-4 w-4 text-brand-500" />
              ) : (
                <div className="h-2 w-2 rounded-full bg-brand-500 animate-pulse" />
              )}
              <h3 className="text-sm font-bold text-brand-700 uppercase tracking-wide">
                {isReturnVisit ? 'Your Saved Price' : 'Your Selection'}
              </h3>
              {hasGoogleDiscount && (
                <span className="ml-auto px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-semibold">
                  Extra {Math.round(googleDiscountPercent * 100)}% Off
                </span>
              )}
            </div>
            
            {/* Variant details row */}
            <div className="flex items-center gap-4">
              {/* Variant image */}
              <div className="flex-shrink-0 w-20 h-20 lg:w-24 lg:h-24 rounded-xl overflow-hidden border border-stone-200 bg-white">
                <Image
                  src={isOttoCap ? proxyImageUrl(effectiveResolvedColor.frontImage || product.imageUrl) : (effectiveResolvedColor.frontImage || product.imageUrl)}
                  alt={`${effectiveResolvedColor.colorName}`}
                  width={96}
                  height={96}
                  className="w-full h-full object-contain"
                />
              </div>
              
              {/* Variant info */}
              <div className="flex-1 min-w-0">
                <p className="text-base lg:text-lg font-bold text-slate-900 truncate">
                  {effectiveResolvedColor.colorName}
                  {effectiveVariant?.sizeName && (
                    <span className="text-slate-500 font-medium"> · {effectiveVariant.sizeName}</span>
                  )}
                </p>
                
                {/* Price — shows size-specific Google discount vs. site price */}
                <div className="mt-1 flex items-baseline gap-2">
                  <span className={cn("text-2xl font-bold", hasGoogleDiscount ? "text-red-600" : "text-slate-900")}>
                    {formatPrice(heroDisplayPrice)}
                  </span>
                  <span className="text-sm text-slate-500">per piece</span>
                  {heroOriginalPrice && (
                    <span className="text-sm text-slate-400 line-through">
                      {formatPrice(heroOriginalPrice)}
                    </span>
                  )}
                </div>
                
                {/* Time-based lock text */}
                {hasGoogleDiscount && (
                  <p className="mt-1 text-xs text-brand-600 font-medium">
                    {isReturnVisit ? timeLabel : 'Price locked for 48 hours'}
                  </p>
                )}
                
                {/* Google Shopping attribution */}
                {hasGoogleDiscount && (
                  <p className="mt-0.5 text-xs text-slate-400">
                    Exclusive price via Google Shopping
                  </p>
                )}
              </div>
            </div>
            
            {/* Quick Add to Cart for this variant */}
            {effectiveVariant?.sizeName && (
              <div className="mt-4 flex items-center gap-3">
                <Button
                  onClick={handleAddToCart}
                  disabled={!canAddToCart}
                  size="lg"
                  className={cn(
                    'flex-1 text-base font-semibold py-3.5 rounded-xl transition-all duration-200',
                    addedToCart 
                      ? 'bg-green-600 hover:bg-green-700 shadow-lg shadow-green-500/25' 
                      : 'bg-gradient-to-r from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-lg shadow-brand-500/25 hover:shadow-xl hover:shadow-brand-500/30'
                  )}
                >
                  {addedToCart ? (
                    <>
                      <Check className="mr-2 h-5 w-5" />
                      Added to Cart
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="mr-2 h-5 w-5" />
                      Add to Cart
                    </>
                  )}
                </Button>
              </div>
            )}
            
            {/* Secondary: Add more */}
            <p className="mt-3 text-center text-xs text-slate-500">
              Need other sizes or colors?{' '}
              <button
                onClick={() => {
                  document.getElementById('color-selection')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-brand-600 font-medium hover:text-brand-700 underline underline-offset-2"
              >
                Add them below
              </button>
            </p>
          </div>
          );
        })()}

        {/* Color Selection Card - Enhanced depth */}
        {product.colors && product.colors.length > 0 && (
          <div id="color-selection" className="rounded-2xl border border-stone-200 bg-white p-4 lg:p-6 shadow-xl shadow-stone-300/40">
            <h2 className="text-sm lg:text-base font-bold text-slate-800">
              {isDiscountLanding ? 'Add More Colors' : 'Available Colors'} <span className="font-normal text-slate-500">({product.colors.length} available)</span>
            </h2>
            <p className="mt-0.5 lg:mt-1 text-xs text-slate-500 hidden lg:block">
              {isDiscountLanding ? 'Click colors to add more size rows. Click again to remove.' : 'Click colors to add size rows below. Click again to remove.'}
            </p>
            <div className="mt-3">
              <ColorSwatches
                colors={product.colors}
                selectedColor={null}
                selectedColors={selectedColors}
                onColorSelect={handleColorClick}
                swatchSize="lg"
                maxVisible={20}
                multiSelect={true}
                showSearch={true}
                useProductImages={isLAApparelProduct || isOttoCap}
              />
            </div>
          </div>
        )}

        {/* Size Distribution Rows Card - Enhanced depth */}
        {selectedColors.length > 0 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 lg:p-6 shadow-xl shadow-stone-300/40">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm lg:text-base font-bold text-slate-800">
                Enter Quantities by Size
              </h3>
              <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-500 bg-stone-100 px-2.5 py-1 rounded-full">
                <Info className="h-3.5 w-3.5" />
                <span>Stock shown below each size</span>
              </div>
            </div>

            <div className="space-y-3 lg:space-y-4">
              {selectedColors.map((color) => (
                <SizeDistributionRow
                  key={color.colorCode}
                  color={color}
                  quantities={colorQuantities[color.colorCode] || {}}
                  onQuantitiesChange={(qtys) => handleQuantitiesChange(color.colorCode, qtys)}
                  onRemove={() => handleRemoveColor(color.colorCode)}
                  showRemoveButton={selectedColors.length > 1}
                  hideInventory={isLAApparelProduct}
                  discountPercent={googleDiscountPercent}
                  styleId={product.styleId}
                  totalStylePieces={totalPieces}
                  sampleUnitPrice={
                    isLa1801gdSamplePricePage ? LA_1801GD_SAMPLE_PRICE_USD : undefined
                  }
                  minOrderQuantities={minQtyByColor[color.colorCode]}
                />
              ))}
            </div>
          </div>
        )}

        {/* No colors selected prompt */}
        {selectedColors.length === 0 && product.colors && product.colors.length > 0 && (
          <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-gradient-to-br from-stone-50 to-stone-100/50 p-4 lg:p-8 text-center">
            <div className="mx-auto h-12 w-12 lg:h-14 lg:w-14 rounded-full bg-white shadow-sm flex items-center justify-center">
              <ShoppingBag className="h-6 w-6 lg:h-7 lg:w-7 text-slate-400" />
            </div>
            <p className="mt-3 lg:mt-4 text-sm font-medium text-slate-700">
              Select a color above to enter quantities
            </p>
            <p className="mt-1 text-xs text-slate-500 hidden lg:block">
              You can select multiple colors for a multi-color order
            </p>
          </div>
        )}

        {/* Order Summary & Add to Quote */}
        {selectedColors.length > 0 && (
          <div className="rounded-2xl bg-gradient-to-br from-brand-50 to-brand-100/50 border border-brand-200/50 p-4 lg:p-5 shadow-lg shadow-brand-500/10">
            {/* Per-color breakdown - only show when 2+ colors */}
            {colorSubtotals.length > 1 && (
              <div className="space-y-2 mb-3">
                {colorSubtotals.map((item) => (
                  <div key={item.colorCode} className="flex items-center justify-between text-sm">
                    <span className="text-slate-700">
                      {item.colorName}{' '}
                      <span className="text-slate-500">
                        ({item.pieces} {item.pieces === 1 ? 'pc' : 'pcs'})
                      </span>
                    </span>
                    <span className="font-semibold text-slate-700">
                      {formatPrice(item.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Divider (only when 2+ colors) and Grand Total */}
            {grandTotal > 0 && (
              <div className={colorSubtotals.length > 1 ? 'border-t border-brand-200 pt-3' : ''}>
                <div className="flex items-center justify-between">
                  <span className="text-slate-700 font-medium">
                    Total:{' '}
                    <span className="font-bold text-brand-700">
                      {formatNumber(totalPieces)} {totalPieces === 1 ? 'piece' : 'pieces'}
                    </span>
                  </span>
                  <span className="text-xl font-bold text-brand-700">
                    {formatPrice(grandTotal)}
                  </span>
                </div>
              </div>
            )}

            {/* Upsell nudge at point of decision */}
            {isTieredProduct && !isLa1801gdSamplePricePage && totalPieces > 0 && (() => {
              const upsell = getNextTierSavings(product.styleId, totalPieces);
              if (!upsell) return null;
              return (
                <p className="mt-3 text-center text-xs font-medium text-brand-600">
                  Add {upsell.unitsNeeded} more for {formatPrice(upsell.nextPrice)}/pc — save {formatPrice(upsell.totalSavings)} on your order
                </p>
              );
            })()}

            {/* Minimum order quantity violation summary — explains why the
                Add to Cart button is disabled and lists exactly which lines
                need to be adjusted. */}
            {hasMinViolations && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50/80 p-3 text-sm"
              >
                <div className="flex gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
                  <div className="min-w-0">
                    <ul className="space-y-0.5 text-red-700">
                      {minQuantityViolations.map((v) => (
                        <li key={`${v.colorCode}-${v.sizeName}`}>
                          <span className="font-medium">
                            {v.colorName} / {v.sizeName}
                          </span>
                          : minimum {v.min} pieces (you entered {v.qty}).
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 text-xs text-red-700/80">
                      Increase the quantity to at least the minimum.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Primary CTA - Add to Cart */}
            <div className="mt-5 space-y-4">
              <Button
                onClick={handleAddToCart}
                disabled={!canAddToCart}
                size="lg"
                className={cn(
                  'w-full text-base font-semibold py-4 rounded-xl transition-all duration-200',
                  addedToCart 
                    ? 'bg-green-600 hover:bg-green-700 shadow-lg shadow-green-500/25' 
                    : 'bg-gradient-to-r from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-lg shadow-brand-500/25 hover:shadow-xl hover:shadow-brand-500/30 hover:scale-[1.02]'
                )}
              >
                {addedToCart ? (
                  <>
                    <Check className="mr-2 h-5 w-5" />
                    Added to Cart
                  </>
                ) : (
                  <>
                    <ShoppingCart className="mr-2 h-5 w-5" />
                    Add to Cart
                  </>
                )}
              </Button>

              {/* Trust Signals - Enhanced Badges */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 text-green-700 text-xs font-medium">
                  <Check className="h-3 w-3" />
                  In Stock
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                  <Truck className="h-3 w-3" />
                  Ships in 24hrs
                </span>
                {grandTotal >= 500 ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-100 text-green-800 text-xs font-semibold">
                    <Package className="h-3 w-3" />
                    Free Shipping!
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100 text-stone-600 text-xs font-medium">
                    <Package className="h-3 w-3" />
                    Free over $500
                  </span>
                )}
              </div>

            </div>

            {!canAddToCart && !hasMinViolations && (
              <p className="mt-3 text-xs text-center text-slate-500">
                Select colors and enter quantities to continue
              </p>
            )}
          </div>
        )}

        {/* Product Details */}
        <div className="space-y-2">
          {/* Description - Curated for 1801GD, ProductDescription for others */}
          {product.styleName === '1801GD' ? (
            <details open className="rounded-xl border border-stone-200 bg-white overflow-hidden group">
              <summary className="flex items-center justify-between px-4 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-stone-50 transition-colors">
                <span className="font-medium text-slate-700 text-sm">Description</span>
                <svg className="h-4 w-4 text-slate-400 transition-transform duration-200 group-open:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </summary>
              <div className="px-4 pb-4 border-t border-stone-100">
                <CuratedDescription />
              </div>
            </details>
          ) : product.description ? (
            <details className="rounded-xl border border-stone-200 bg-white overflow-hidden group">
              <summary className="flex items-center justify-between px-4 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-stone-50 transition-colors">
                <span className="font-medium text-slate-700 text-sm">Product Description</span>
                <svg className="h-4 w-4 text-slate-400 transition-transform duration-200 group-open:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </summary>
              <div className="px-4 pb-4 border-t border-stone-100 pt-3">
                <ProductDescription
                  description={product.description}
                  productName={product.title || product.styleName}
                />
              </div>
            </details>
          ) : null}

          {/* Specifications (lazy loads on open) */}
          <details 
            className="rounded-xl border border-stone-200 bg-white overflow-hidden group"
            onToggle={(e) => {
              if ((e.target as HTMLDetailsElement).open && !specsOpened) {
                setSpecsOpened(true);
              }
            }}
          >
            <summary className="flex items-center justify-between px-4 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-stone-50 transition-colors">
              <span className="font-medium text-slate-700 text-sm">Specifications</span>
              <svg className="h-4 w-4 text-slate-400 transition-transform duration-200 group-open:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </summary>
            <div className="border-t border-stone-100">
              <SpecsContent styleId={product.styleId} isActive={specsOpened} />
            </div>
          </details>

          {/* 1801GD: Grouped comparison + FAQ, decoration upsell, bottom CTA */}
          {product.styleName === '1801GD' ? (
            <div className="space-y-3 mt-2">
              <WhyThe1801GD />
              <DecorationUpsell />
              <BottomCTA />
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-brand-100 bg-gradient-to-r from-brand-50 to-white p-4">
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-100">
                  <Palette className="h-4 w-4 text-brand-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-700">
                    Need these decorated?
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Add screen printing or embroidery at checkout.
                  </p>
                  <Link 
                    href="/services" 
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 transition-colors"
                  >
                    Learn about decoration
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
