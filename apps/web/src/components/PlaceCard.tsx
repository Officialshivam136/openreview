'use client';

import Link from 'next/link';
import { Clock, MapPin, ShieldCheck, Star } from 'lucide-react';
import { PRICE_BAND_LABELS, type PlaceSummary } from '@openreview/shared';
import { useApp } from '@/lib/app-context';

export function PlaceCard({ place }: { place: PlaceSummary }) {
  const { dict } = useApp();

  return (
    <Link
      href={`/places/${place.slug}`}
      className="group bg-surface border border-stoneLine rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-terracotta/50 hover:shadow-sm transition-all"
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-paper border border-stoneLine text-inkMuted">
            {dict.categories[place.category]}
          </span>
          <span className="text-xs font-medium text-inkMuted tabular-nums">
            {PRICE_BAND_LABELS[place.priceBand]}
          </span>
        </div>

        <div>
          <h3 className="font-serif text-lg font-semibold text-ink group-hover:text-terracotta transition-colors leading-snug">
            {place.name}
          </h3>
          <p className="mt-1 text-xs text-inkMuted flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{place.address}</span>
          </p>
        </div>

        {place.openingHoursSummary && (
          <p className="text-xs text-inkMuted flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 shrink-0 text-inkMuted/70" aria-hidden="true" />
            <span className="truncate">{place.openingHoursSummary}</span>
          </p>
        )}

        {place.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {place.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="text-[11px] px-2 py-0.5 rounded bg-paper text-inkMuted"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-stoneLine/80 flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 font-medium text-ink">
            <Star className="w-3.5 h-3.5 text-ochre" aria-hidden="true" />
            {place.avgRating !== null ? place.avgRating.toFixed(1) : 'New'}
          </span>
          <span className="text-inkMuted">
            {place.reviewCount} {dict.reviewsLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {place.verifiedReviewCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sageSoft text-sage font-medium">
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              {place.verifiedReviewCount}
            </span>
          )}
          {place.distanceMeters !== null && (
            <span className="text-inkMuted tabular-nums">
              {place.distanceMeters >= 1000
                ? `${(place.distanceMeters / 1000).toFixed(1)} km`
                : `${place.distanceMeters} m`}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
