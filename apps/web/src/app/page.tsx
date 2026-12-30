'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Compass,
  List,
  Map as MapIcon,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  AlertCircle,
} from 'lucide-react';
import {
  PLACE_CATEGORIES,
  PRICE_BAND_LABELS,
  type PaginatedResult,
  type PlaceCategory,
  type PlaceSummary,
  type PriceBand,
} from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PlaceCard } from '@/components/PlaceCard';

const PlacesMap = dynamic(() => import('@/components/PlacesMap'), {
  ssr: false,
  loading: () => (
    <div className="h-[480px] rounded-xl border border-stoneLine bg-surface animate-pulse flex items-center justify-center text-sm text-inkMuted">
      Loading map...
    </div>
  ),
});

interface MetaSummary {
  totalActivePlaces: number;
  placesWithVerifiedReviews: number;
  categories: Array<{ category: string; count: number }>;
}

export default function DiscoverPage() {
  const { user, dict } = useApp();
  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState<PlaceCategory | ''>('');
  const [priceBand, setPriceBand] = useState<PriceBand | ''>('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sort, setSort] = useState<'relevance' | 'distance' | 'rating' | 'recent'>('relevance');
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [page, setPage] = useState(1);

  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const [result, setResult] = useState<PaginatedResult<PlaceSummary> | null>(null);
  const [meta, setMeta] = useState<MetaSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryText);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    apiFetch<MetaSummary>('/places/meta/summary')
      .then(setMeta)
      .catch(() => {});
  }, []);

  const loadPlaces = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
      if (category) params.set('category', category);
      if (priceBand) params.set('priceBand', String(priceBand));
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      params.set('sort', sort);
      params.set('page', String(page));
      params.set('limit', viewMode === 'map' ? '100' : '12');
      if (geoCoords) {
        params.set('lat', String(geoCoords.lat));
        params.set('lng', String(geoCoords.lng));
      }
      const data = await apiFetch<PaginatedResult<PlaceSummary>>(`/places?${params.toString()}`);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load venues right now.');
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, category, priceBand, verifiedOnly, sort, page, viewMode, geoCoords]);

  useEffect(() => {
    void loadPlaces();
  }, [loadPlaces]);

  useEffect(() => {
    void apiFetch('/analytics/events', {
      method: 'POST',
      body: JSON.stringify({
        eventName: 'discovery_view',
        locality: 'Indiranagar',
        category: category || undefined,
        metadata: { viewMode, sort, hasSearch: debouncedQuery.length > 0 },
      }),
    }).catch(() => {});
  }, [viewMode, sort, category, debouncedQuery]);

  function requestForegroundLocation() {
    setGeoMessage(null);
    if (!navigator.geolocation) {
      setGeoMessage('Location is unavailable in this browser. Browsing continues normally.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setSort('distance');
        setGeoMessage('Sorted using your one-time location check. Coordinates are never stored.');
      },
      () => {
        setGeoMessage(dict.locationConsentBody);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  }

  function resetFilters() {
    setQueryText('');
    setDebouncedQuery('');
    setCategory('');
    setPriceBand('');
    setVerifiedOnly(false);
    setSort('relevance');
    setPage(1);
  }

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of meta?.categories ?? []) {
      map[c.category] = c.count;
    }
    return map;
  }, [meta]);

  return (
    <div className="space-y-8">
      {/* Editorial Hero */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 sm:p-10 space-y-6">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-medium text-terracotta tracking-wide">
            {meta ? `${meta.totalActivePlaces} seeded venues in Indiranagar` : 'Indiranagar pilot catalog'}
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-ink tracking-tight leading-tight">
            {dict.discoverTitle}
          </h1>
          <p className="text-sm sm:text-base text-inkMuted leading-relaxed">
            {dict.discoverSubtitle}
          </p>
        </div>

        {/* Search + Location + View toggle */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-inkMuted absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={dict.searchPlaceholder}
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-stoneLine bg-paper text-sm text-ink placeholder:text-inkMuted/70 focus:border-terracotta focus:outline-none"
              aria-label="Search venues"
            />
          </div>

          <button
            type="button"
            onClick={requestForegroundLocation}
            className="h-11 px-4 rounded-xl border border-stoneLine bg-paper text-sm font-medium text-ink inline-flex items-center justify-center gap-2 hover:bg-stoneLine/30 transition-colors"
          >
            <Compass className="w-4 h-4 text-terracotta" aria-hidden="true" />
            <span>Near me</span>
          </button>

          <div
            className="h-11 p-1 rounded-xl border border-stoneLine bg-paper inline-flex items-center"
            role="group"
            aria-label="Switch between list and map view"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`h-full px-3.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'list' ? 'bg-ink text-paper' : 'text-inkMuted hover:text-ink'
              }`}
              aria-pressed={viewMode === 'list'}
            >
              <List className="w-4 h-4" aria-hidden="true" />
              {dict.viewList}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`h-full px-3.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'map' ? 'bg-ink text-paper' : 'text-inkMuted hover:text-ink'
              }`}
              aria-pressed={viewMode === 'map'}
            >
              <MapIcon className="w-4 h-4" aria-hidden="true" />
              {dict.viewMap}
            </button>
          </div>
        </div>

        {geoMessage && (
          <p className="text-xs text-inkMuted bg-paper border border-stoneLine rounded-lg px-3 py-2 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sage shrink-0" aria-hidden="true" />
            {geoMessage}
          </p>
        )}

        {!user && (
          <p className="text-xs text-inkMuted">{dict.guestBrowseHint}</p>
        )}
      </section>

      {/* Filter Strip */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCategory('');
              setPage(1);
            }}
            className={`px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors ${
              category === ''
                ? 'bg-ink text-paper border-ink'
                : 'bg-surface border-stoneLine text-inkMuted hover:text-ink'
            }`}
          >
            {dict.allCategories}
          </button>
          {PLACE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                category === cat
                  ? 'bg-terracotta text-white border-terracotta'
                  : 'bg-surface border-stoneLine text-inkMuted hover:text-ink'
              }`}
            >
              {dict.categories[cat]}
              {categoryCounts[cat] !== undefined ? ` (${categoryCounts[cat]})` : ''}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <span className="inline-flex items-center gap-1 text-xs text-inkMuted">
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            {dict.sortLabel}:
          </span>
          <select
            value={priceBand}
            onChange={(e) => {
              setPriceBand(e.target.value ? (Number(e.target.value) as PriceBand) : '');
              setPage(1);
            }}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface text-xs font-medium text-ink"
            aria-label="Filter by budget"
          >
            <option value="">{dict.allPrices}</option>
            {([1, 2, 3, 4] as PriceBand[]).map((band) => (
              <option key={band} value={band}>
                {PRICE_BAND_LABELS[band]}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-stoneLine bg-surface text-xs font-medium text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => {
                setVerifiedOnly(e.target.checked);
                setPage(1);
              }}
              className="accent-sage"
            />
            {dict.verifiedOnly}
          </label>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface text-xs font-medium text-ink"
            aria-label="Sort results"
          >
            <option value="relevance">{dict.sortRelevance}</option>
            <option value="distance">{dict.sortDistance}</option>
            <option value="rating">{dict.sortRating}</option>
            <option value="recent">{dict.sortRecent}</option>
          </select>
        </div>
      </section>

      {/* Results */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-4 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-medium">Could not reach the OpenReview API</p>
            <p className="text-xs opacity-90 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 rounded-xl border border-stoneLine bg-surface animate-pulse"
            />
          ))}
        </div>
      ) : result && result.items.length === 0 ? (
        <div className="bg-surface border border-stoneLine rounded-2xl p-12 text-center space-y-3">
          <h2 className="font-serif text-xl font-semibold text-ink">{dict.noResultsTitle}</h2>
          <p className="text-sm text-inkMuted max-w-md mx-auto">{dict.noResultsBody}</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-2 px-4 py-2 rounded-full bg-ink text-paper text-sm font-medium hover:opacity-90"
          >
            {dict.resetFilters}
          </button>
        </div>
      ) : result && viewMode === 'map' ? (
        <div className="space-y-4">
          <PlacesMap places={result.items} heightClass="h-[520px]" />
          <p className="text-xs text-inkMuted">
            Showing {result.items.length} places on map. Switch to List view for accessible keyboard browsing.
          </p>
        </div>
      ) : (
        result && (
          <div className="space-y-6">
            <div className="flex items-center justify-between text-xs text-inkMuted">
              <span>
                Showing {result.items.length} of {result.total} places
              </span>
              <span>
                Page {result.page} / {result.totalPages}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {result.items.map((place) => (
                <PlaceCard key={place.id} place={place} />
              ))}
            </div>

            {result.totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-4 py-2 rounded-full border border-stoneLine bg-surface text-sm font-medium disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-xs text-inkMuted">
                  {page} of {result.totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= result.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-4 py-2 rounded-full border border-stoneLine bg-surface text-sm font-medium disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
