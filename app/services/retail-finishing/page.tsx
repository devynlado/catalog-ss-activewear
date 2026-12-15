'use client';

import Image from 'next/image';
import { useState } from 'react';
import { Package, Tag, Check, ArrowRight, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import {
  ServiceHero,
  BenefitsBadges,
  ServiceCTA,
  ServiceQuoteForm,
  ShopBlanksSection,
  ServiceFAQ,
} from '@/components/services';
import type { ServiceFaqItem } from '@/components/services';
import { getServiceImages } from '@/lib/service-images';

// Get images for this service
const serviceImages = getServiceImages('retail-finishing');

// Sanity CDN base for the finishing service card thumbnails. Images are served
// as square 1:1 crops (?w=512&h=512&fit=crop) to replace the old lucide icons.
const SANITY_CDN = 'https://cdn.sanity.io/images/sgko7666/production';
const squareCrop = (file: string) => `${SANITY_CDN}/${file}?w=512&h=512&fit=crop&auto=format`;

const finishingServices = [
  {
    image: squareCrop('58299968ca5984472ff931eeffad35d9aa2ba187-2049x1538.jpg'),
    title: 'Fold & Poly Bag',
    description: 'Professional folding and individual poly bagging for retail presentation. Perfect for e-commerce fulfillment, retail distribution, or organized inventory.',
    features: [
      'Consistent, professional folding',
      'Clear poly bags',
      'Size stickers available',
      'Tissue paper wrapping optional',
    ],
    pricing: 'Contact for pricing',
  },
  {
    image: squareCrop('40dd1240e8209bc9c4236a51375593b5df8b2c3b-1538x2049.jpg'),
    title: 'Screen Printed Neck Tags',
    description: 'Replace the manufacturer tag with your own branded neck label. Screen printed directly inside the collar for a clean, tagless finish.',
    features: [
      'Remove existing tag or print over',
      'Your logo, size, care instructions',
      'Soft, comfortable finish',
      'Works with tear-away tags',
    ],
    pricing: 'Contact for pricing',
  },
  {
    image: squareCrop('d0503aab12acf94055e7b466868ce830e36906a1-1440x1440.jpg'),
    title: 'Woven Labels',
    description: 'Custom woven labels sewn into your garments for a premium, professional appearance. Perfect for fashion brands and retail products.',
    features: [
      'Custom woven with your branding',
      'Sewn in by our seamstresses',
      'Multiple placement options',
      'Durable and long-lasting',
    ],
    pricing: 'Contact for pricing',
  },
  {
    image: squareCrop('78466a3c482675f9acbc4d16f61254f60bf31118-1538x2049.jpg'),
    title: 'Hang Tags',
    description: 'Custom hang tags attached to your garments for retail display. Include pricing, brand story, care instructions, or promotional messaging.',
    features: [
      'Custom printed hang tags',
      'Various attachment methods',
      'String or plastic fasteners',
      'Perfect for retail display',
    ],
    pricing: 'Contact for pricing',
  },
  {
    image: squareCrop('e4174c95b474bf1ab3f905933c3f807782165244-1538x2049.jpg'),
    title: 'Barcoding & UPC',
    description: 'Add scannable barcodes and UPC codes for retail distribution. Essential for selling through retailers or managing inventory.',
    features: [
      'UPC/EAN barcode generation',
      'Integrated on hang tags or labels',
      'SKU management support',
      'Retail compliance ready',
    ],
    pricing: 'Contact for pricing',
  },
  {
    image: squareCrop('a8e28f8c56fd3f57b8b9052905f186206b026ca8-1536x2304.jpg'),
    title: 'Relabeling Services',
    description: 'Complete removal of manufacturer labels and replacement with your custom branding. Our seamstress team handles cut-away and sewn labels.',
    features: [
      'Tear-away tag removal included',
      'Cut-away tag removal available',
      'Custom labels sewn in',
      'Clean, professional finish',
    ],
    pricing: 'Additional charges for cut-away',
  },
];

const whyRetailFinishing = [
  {
    title: 'Brand Consistency',
    description: 'Every piece that leaves our facility represents your brand exactly how you want it.',
  },
  {
    title: 'Retail Ready',
    description: 'Products arrive ready for store shelves or e-commerce fulfillment—no additional work needed.',
  },
  {
    title: 'Professional Presentation',
    description: 'First impressions matter. Retail finishing elevates the perceived value of your merchandise.',
  },
  {
    title: 'Time Savings',
    description: 'Let us handle the finishing details so you can focus on selling and growing your brand.',
  },
];

const retailFinishingFaqItems: ServiceFaqItem[] = [
  {
    q: 'Are you able to re-label a blank product?',
    a: 'Yes, we can re-label a blank product, but it\'s important to understand the type of label currently on the garment to determine the best approach for custom garment re-labeling.\n\nTear-Away Labels\nIf your shirts come with tear-away tags, we will remove them free of charge and print your custom neck label in its place.\n\nCut-Away Labels\nSome garments may come with cut-away labels, which are designed to be removed by cutting. While we can remove these as well, it requires additional labor and may incur extra charges.',
  },
  {
    q: 'What are the downsides of a tear-away label when doing a re-label?',
    a: 'While we remove tear-away labels free of charge, there may be some minor downsides to this process. Small pieces of the label may remain in the garment\'s seam, or the stitching on the backside of the neck may experience slight damage. We are not responsible for removing all remnants of the tear-away label unless seamstress services are requested as part of your order.',
  },
  {
    q: 'What issues arise if the garment has a cut-away label?',
    a: 'Garments with cut-away labels require additional labor to remove the existing label. A seamstress will need to unstitch the label and resew the area, which involves more time and effort. Due to the extra labor involved, an additional surcharge will be applied if this cut-away label removal service is required.',
  },
  {
    q: 'What issues arise with screen printed neck tags?',
    a: 'Screen printed neck tags can sometimes cause ink to bleed through to the opposite side of the garment, especially if the artwork has heavy ink coverage or if the fabric is thin. This may result in a visible print on the outside of the garment.',
  },
  {
    q: 'How do you prevent ink from bleeding through on screen printed neck tags?',
    a: 'To minimize the risk of ink bleeding through to the backside during neck tag printing, we default to using light grey ink for neck label production. This color is effective at reducing bleed-through and works well with most garment colors, ensuring a clean and professional finish.',
  },
  {
    q: 'How do you package your orders?',
    a: 'All orders are bulk packaged — generally folded by the dozen for shirts and half dozens for fleece — unless the order includes retail finishing. Retail finishing options are available for orders that require individual folding, poly-bagging, hangtags, or other presentation upgrades. Based on the garment variation and other factors, we might deviate from our typical packaging procedures if we find it professionally reasonable to do so.',
  },
];

const shopCategories = [
  { name: 'T-Shirts', href: '/catalog?category=21' },
  { name: 'Hoodies', href: '/catalog?category=9' },
  { name: 'Polos', href: '/catalog?category=52' },
  { name: 'All Products', href: '/catalog' },
];

export default function RetailFinishingPage() {
  // Mobile/tablet only: track which finishing-service cards are expanded via the
  // "See more" button. On desktop (lg+) the details reveal on hover instead.
  const [expandedCards, setExpandedCards] = useState<Set<number>>(new Set());
  const toggleCard = (index: number) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-stone-50">
      {/* Hero */}
      <ServiceHero
        title="Retail Finishing"
        tagline="Retail-Ready Merchandise"
        description="Transform decorated garments into retail-ready products. From fold and bag to custom woven labels, our finishing services add the professional touches that elevate your brand. Perfect for e-commerce, retail distribution, or premium merchandise drops."
        icon={Package}
        gradient="from-amber-500 to-orange-600"
        serviceSlug="retail-finishing"
        samplePrice="Starts at $1.00 at 100+ pieces"
      />

      {/* Benefits Badges */}
      <BenefitsBadges />

      {/* Services Grid */}
      <section className="py-16 lg:py-20 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-navy-800">Our Finishing Services</h2>
            <p className="mt-4 text-lg text-slate-600 max-w-2xl mx-auto">
              Add any of these services to your screen printing or embroidery order
            </p>
          </div>
          
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {finishingServices.map((service, index) => {
              const isExpanded = expandedCards.has(index);
              return (
                <div
                  key={index}
                  className="group bg-stone-50 rounded-2xl p-6 hover:shadow-md transition-shadow"
                >
                  <div className="relative mb-4 aspect-square w-full max-w-[512px] overflow-hidden rounded-xl">
                    <Image
                      src={service.image}
                      alt={service.title}
                      fill
                      className="object-cover"
                      sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 400px"
                    />
                  </div>
                  <h3 className="text-xl font-bold text-navy-800 mb-2">{service.title}</h3>
                  <p className="text-slate-600 text-sm">{service.description}</p>
                  {/* Features + pricing. Desktop (lg+): reveal on hover. Mobile/tablet: toggled by the "See more" button below. */}
                  <div
                    className={cn(
                      'grid grid-rows-[0fr] opacity-0 transition-all duration-300 ease-out',
                      'lg:group-hover:mt-4 lg:group-hover:grid-rows-[1fr] lg:group-hover:opacity-100',
                      isExpanded && 'mt-4 grid-rows-[1fr] opacity-100'
                    )}
                  >
                    <div className="overflow-hidden">
                      <ul className="space-y-2 mb-4">
                        {service.features.map((feature, featureIndex) => (
                          <li key={featureIndex} className="flex items-center gap-2 text-sm text-slate-700">
                            <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
                            {feature}
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-slate-500 font-medium">{service.pricing}</p>
                    </div>
                  </div>

                  {/* See more toggle — mobile/tablet only (desktop reveals on hover) */}
                  <button
                    type="button"
                    onClick={() => toggleCard(index)}
                    aria-expanded={isExpanded}
                    className="mt-4 flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700 lg:hidden"
                  >
                    {isExpanded ? 'See less' : 'See more'}
                    <ChevronDown className={cn('h-4 w-4 transition-transform', isExpanded && 'rotate-180')} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Quote Form */}
      <ServiceQuoteForm
        service="retail-finishing"
        serviceName="Retail Finishing"
        headline="Make It Retail-Ready"
        description="Folding, bagging, tagging, and labeling. Connect with a dedicated rep for pricing."
      />

      {/* Relabeling Deep Dive */}
      <section className="py-16 lg:py-20 bg-stone-50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-2 items-center">
            <div>
              <h2 className="text-3xl font-bold text-navy-800 sm:text-4xl">
                Understanding Relabeling
              </h2>
              <p className="mt-4 text-lg text-slate-600 leading-relaxed">
                Relabeling replaces the manufacturer's tag with your custom branding. The process depends on the existing tag type:
              </p>
              
              <div className="mt-8 space-y-6">
                <div className="bg-white rounded-xl p-6">
                  <h3 className="font-bold text-navy-800 mb-2">Tear-Away Labels</h3>
                  <p className="text-slate-600 text-sm">
                    We remove tear-away labels free of charge. Note: small pieces may remain in the seam, and minor stitching damage on the backside is possible. This is normal and accepted.
                  </p>
                </div>
                
                <div className="bg-white rounded-xl p-6">
                  <h3 className="font-bold text-navy-800 mb-2">Cut-Away Labels</h3>
                  <p className="text-slate-600 text-sm">
                    Cut-away labels require our seamstress to unstitch and resew. An additional surcharge applies due to the extra labor involved.
                  </p>
                </div>
                
                <div className="bg-white rounded-xl p-6">
                  <h3 className="font-bold text-navy-800 mb-2">Screen Printed Neck Tags</h3>
                  <p className="text-slate-600 text-sm">
                    Screen printed directly over or in place of existing tags. Note: Heavy ink coverage on thin fabrics may show slight bleed-through. We default to light grey ink to minimize this.
                  </p>
                </div>
              </div>
            </div>
            
            {/* Relabeling image */}
            <div className="relative">
              <div className="aspect-square rounded-2xl overflow-hidden border border-amber-200">
                {serviceImages?.gallery[1] || serviceImages?.hero ? (
                  <Image
                    src={(serviceImages?.gallery[1] || serviceImages?.hero)!.src}
                    alt={(serviceImages?.gallery[1] || serviceImages?.hero)!.alt}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-amber-100 to-orange-100 flex items-center justify-center">
                    <div className="text-center p-8">
                      <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-amber-500/10 flex items-center justify-center">
                        <Tag className="w-10 h-10 text-amber-500" />
                      </div>
                      <p className="text-sm text-amber-600 font-medium">Relabeling Example</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Why Retail Finishing */}
      <section className="py-16 lg:py-20 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-navy-800">Why Add Retail Finishing?</h2>
            <p className="mt-4 text-lg text-slate-600">The professional details that set your brand apart</p>
          </div>
          
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {whyRetailFinishing.map((reason, index) => (
              <div key={index} className="text-center p-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600 mx-auto mb-4">
                  <span className="text-xl font-bold">{index + 1}</span>
                </div>
                <h3 className="font-bold text-navy-800 mb-2">{reason.title}</h3>
                <p className="text-sm text-slate-600">{reason.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <ServiceFAQ
        title="Retail Finishing FAQ"
        subtitle="Common questions about our retail finishing services"
        items={retailFinishingFaqItems}
      />

      {/* Combine With Services */}
      <section className="py-16 lg:py-20 bg-navy-800">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <p className="text-sm font-medium text-brand-400 uppercase tracking-wider mb-2">
              Complete Solution
            </p>
            <h2 className="text-3xl font-bold text-white">Combine With Our Decoration Services</h2>
            <p className="mt-4 text-lg text-slate-300">
              Add retail finishing to any of our printing or embroidery services
            </p>
          </div>
          
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: 'Screen Printing', href: '/services/screen-printing', description: 'Bold, durable prints' },
              { title: 'Embroidery', href: '/services/embroidery', description: 'Premium stitched logos' },
              { title: 'Digital Screen', href: '/services/digital-screen-printing', description: 'Full color prints' },
              { title: 'Simulated Process', href: '/services/simulated-process', description: 'Photorealistic prints' },
            ].map((service, index) => (
              <Link
                key={index}
                href={service.href}
                className="group bg-white/5 hover:bg-white/10 rounded-xl p-6 transition-colors"
              >
                <h3 className="font-semibold text-white mb-1">{service.title}</h3>
                <p className="text-sm text-slate-400 mb-4">{service.description}</p>
                <span className="inline-flex items-center gap-1 text-sm text-brand-400 font-medium">
                  Learn More
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Shop Blanks */}
      <ShopBlanksSection
        title="Ready to Get Started?"
        subtitle="Browse our catalog and add finishing services to your quote"
        categories={shopCategories}
      />

      {/* CTA */}
      <ServiceCTA
        title="Ready for Retail-Ready Merchandise?"
        subtitle="Get a quote within 24 hours. Ask about finishing add-ons."
        showRushBanner={true}
        serviceSlug="retail-finishing"
      />
    </div>
  );
}
