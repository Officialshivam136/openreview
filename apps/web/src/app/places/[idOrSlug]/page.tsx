'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Clock,
  Flag,
  History,
  MapPin,
  QrCode,
  Scale,
  ShieldCheck,
  Star,
  ThumbsUp,
} from 'lucide-react';
import {
  PRICE_BAND_LABELS,
  type PaginatedResult,
  type PlaceDetail,
  type PublicReview,
} from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { ReviewComposer } from '@/components/ReviewComposer';
import { ReportModal } from '@/components/ReportModal';

const PlacesMap = dynamic(() => import('@/components/PlacesMap'), {
  ssr: false,
  loading: () => <div className="h-[260px] rounded-xl bg-stoneLine/30 animate-pulse" />,
});

interface HistoryRevision {
  version: number;
  stars: number;
  text: string;
  disclosure_type: string;
  edited_date: string;
}

export default function PlaceDetailPage() {
  const params = useParams<{ idOrSlug: string }>();
  const { user, dict } = useApp();
  const [place, setPlace] = useState<PlaceDetail | null>(null);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<{
    type: 'review' | 'place';
    id: string;
    label: string;
  } | null>(null);

  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimBusinessName, setClaimBusinessName] = useState('');
  const [claimEvidence, setClaimEvidence] = useState('');

  const [isSaved, setIsSaved] = useState(false);
  const [qrInput, setQrInput] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [receiptConsent, setReceiptConsent] = useState(false);

  const [openHistory, setOpenHistory] = useState<Record<string, HistoryRevision[]>>({});

  const loadPlaceAndReviews = useCallback(async () => {
    if (!params.idOrSlug) return;
    setLoading(true);
    try {
      const [placeData, reviewData] = await Promise.all([
        apiFetch<PlaceDetail>(`/places/${encodeURIComponent(params.idOrSlug)}`),
        apiFetch<PaginatedResult<PublicReview>>(
          `/places/${encodeURIComponent(params.idOrSlug)}/reviews?limit=30`,
          { auth: Boolean(user) },
        ),
      ]);
      setPlace(placeData);
      setReviews(reviewData.items);
      if (user) {
        apiFetch<Array<{ id: string }>>('/saved-places', { auth: true })
          .then((list) => setIsSaved(list.some((item) => item.id === placeData.id)))
          .catch(() => {});
      }
      void apiFetch('/analytics/events', {
        method: 'POST',
        body: JSON.stringify({
          eventName: 'place_open',
          placeId: placeData.id,
          locality: placeData.locality,
          category: placeData.category,
          metadata: {},
        }),
      }).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Place not found.');
    } finally {
      setLoading(false);
    }
  }, [params.idOrSlug, user]);

  async function toggleSaved() {
    if (!place || !user) return;
    if (isSaved) {
      await apiFetch(`/saved-places/${place.id}`, { method: 'DELETE', auth: true });
      setIsSaved(false);
      setNotice('Removed from saved places.');
    } else {
      await apiFetch(`/saved-places/${place.id}`, { method: 'POST', auth: true });
      setIsSaved(true);
      setNotice('Saved to your places list.');
    }
  }

  async function toggleHelpful(review: PublicReview) {
    if (!user || review.isOwnReview) return;
    try {
      const res = await apiFetch<{ helpfulCount: number; viewerVotedHelpful: boolean }>(
        `/reviews/${review.id}/helpful`,
        { method: review.viewerVotedHelpful ? 'DELETE' : 'POST', auth: true },
      );
      setReviews((prev) =>
        prev.map((item) =>
          item.id === review.id
            ? { ...item, helpfulCount: res.helpfulCount, viewerVotedHelpful: res.viewerVotedHelpful }
            : item,
        ),
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update vote.');
    }
  }

  useEffect(() => {
    void loadPlaceAndReviews();
  }, [loadPlaceAndReviews]);

  async function toggleHistory(reviewId: string) {
    if (openHistory[reviewId]) {
      const copy = { ...openHistory };
      delete copy[reviewId];
      setOpenHistory(copy);
      return;
    }
    const res = await apiFetch<{ revisions: HistoryRevision[] }>(`/reviews/${reviewId}/history`);
    setOpenHistory((prev) => ({ ...prev, [reviewId]: res.revisions }));
  }

  function renderVerificationBadge(label: PublicReview['verificationLabel']) {
    if (label === 'verified_recent') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sageSoft text-sage text-[11px] font-medium">
          <ShieldCheck className="w-3 h-3" />
          {dict.verifiedRecentBadge}
        </span>
      );
    }
    if (label === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sageSoft text-sage text-[11px] font-medium">
          <ShieldCheck className="w-3 h-3" />
          {dict.verifiedBadge}
        </span>
      );
    }
    if (label === 'pending_verification') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-ochreSoft text-ochre text-[11px] font-medium">
          {dict.pendingVerificationBadge}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-paper border border-stoneLine text-inkMuted text-[11px]">
        {dict.unverifiedBadge}
      </span>
    );
  }

  if (loading) {
    return <div className="h-64 rounded-2xl bg-surface border border-stoneLine animate-pulse" />;
  }

  if (error || !place) {
    return (
      <div className="bg-surface border border-stoneLine rounded-2xl p-10 text-center space-y-4">
        <h1 className="font-serif text-2xl font-semibold">Place not found</h1>
        <p className="text-sm text-inkMuted">{error}</p>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-ink text-paper text-sm font-medium"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Discover
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-inkMuted hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to Discover
        </Link>
        {user && (
          <button
            type="button"
            onClick={() => setReportTarget({ type: 'place', id: place.id, label: 'venue details' })}
            className="inline-flex items-center gap-1 text-xs text-inkMuted hover:text-terracotta"
          >
            <Flag className="w-3.5 h-3.5" />
            {dict.reportLabel} place
          </button>
        )}
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-sageSoft border border-sage/30 text-sage text-xs">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-surface border border-stoneLine rounded-2xl p-6 sm:p-8 space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-0.5 rounded-full text-xs font-medium bg-paper border border-stoneLine text-inkMuted">
                {dict.categories[place.category]}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-paper border border-stoneLine text-ink">
                {PRICE_BAND_LABELS[place.priceBand]}
              </span>
              <span className="text-xs text-inkMuted">
                {place.locality}, {place.city}
              </span>
              {place.hasActiveOffer && (
                <Link
                  href="/rewards"
                  className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-sageSoft text-sage border border-sage/20"
                >
                  Partner voucher available
                </Link>
              )}
            </div>

            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="font-serif text-3xl font-semibold text-ink">{place.name}</h1>
              <div className="flex items-center gap-2">
                {user && (
                  <button
                    type="button"
                    onClick={() => void toggleSaved()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                      isSaved
                        ? 'bg-terracotta text-white border-terracotta'
                        : 'bg-paper border-stoneLine text-ink hover:border-terracotta/50'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} />
                    {isSaved ? 'Saved' : 'Save'}
                  </button>
                )}
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-paper border border-stoneLine text-sm font-medium">
                  <Star className="w-4 h-4 text-ochre" fill="currentColor" />
                  <span>{place.avgRating !== null ? place.avgRating.toFixed(1) : 'New'}</span>
                  <span className="text-xs text-inkMuted">
                    ({place.reviewCount} {dict.reviewsLabel})
                  </span>
                </div>
              </div>
            </div>

            {place.description && (
              <p className="text-sm sm:text-base text-inkMuted leading-relaxed">
                {place.description}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-stoneLine text-sm">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-terracotta mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-xs text-inkMuted">Address</p>
                  <p className="font-medium text-ink">{place.address}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-ochre mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-xs text-inkMuted">Hours</p>
                  <p className="font-medium text-ink">
                    {place.openingHoursSummary ?? 'Hours not yet confirmed'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <ReviewComposer
            placeId={place.id}
            verificationRadiusMeters={place.verificationRadiusMeters}
            onSubmitted={(review) => {
              setNotice(
                review.status === 'pending_review'
                  ? 'Review submitted and routed to moderation before publishing.'
                  : 'Thank you — your review is now live.',
              );
              void loadPlaceAndReviews();
            }}
          />

          {/* Published Reviews */}
          <div className="pt-4 border-t border-stoneLine space-y-4">
            <h2 className="font-serif text-xl font-semibold text-ink">
              Recent experiences ({reviews.length})
            </h2>

            {reviews.length === 0 ? (
              <p className="text-sm text-inkMuted bg-paper border border-dashed border-stoneLine rounded-xl p-6 text-center">
                No published reviews yet. Be the first to share an honest experience.
              </p>
            ) : (
              <div className="space-y-4">
                {reviews.map((r) => (
                  <article
                    key={r.id}
                    className="border border-stoneLine rounded-2xl p-5 bg-paper/40 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-ink">
                          {r.authorDisplayName}
                        </span>
                        {renderVerificationBadge(r.verificationLabel)}
                        {r.disclosureType !== 'none' && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                            Disclosed: {r.disclosureType.replace('_', ' ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-sm font-semibold text-ink">
                        <Star className="w-4 h-4 text-ochre" fill="currentColor" />
                        {r.stars}
                      </div>
                    </div>

                    <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">{r.text}</p>

                    {r.media.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {r.media.map(
                          (m) =>
                            m.url && (
                              <img
                                key={m.id}
                                src={m.url}
                                alt="Review photo uploaded by contributor"
                                className="w-28 h-28 object-cover rounded-xl border border-stoneLine"
                              />
                            ),
                        )}
                      </div>
                    )}

                    {r.merchantReply && (
                      <div className="p-3 rounded-xl bg-sageSoft/70 border border-sage/20 text-xs space-y-1">
                        <p className="font-semibold text-sage">
                          Owner reply · {r.merchantReply.updatedDate}
                        </p>
                        <p className="text-ink leading-relaxed">{r.merchantReply.body}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stoneLine/60 text-[11px] text-inkMuted">
                      <div className="flex flex-wrap items-center gap-3">
                        <span>Posted {r.publishedDate}</span>
                        {r.visitDate && <span>Visited ~{r.visitDate}</span>}
                        {r.isEdited && (
                          <button
                            type="button"
                            onClick={() => void toggleHistory(r.id)}
                            className="inline-flex items-center gap-1 text-terracotta hover:underline"
                          >
                            <History className="w-3 h-3" />
                            Edited ({r.editCount})
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        {user && !r.isOwnReview && (
                          <button
                            type="button"
                            onClick={() => void toggleHelpful(r)}
                            className={`inline-flex items-center gap-1 ${
                              r.viewerVotedHelpful ? 'text-sage font-semibold' : 'hover:text-ink'
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                            Helpful ({r.helpfulCount ?? 0})
                          </button>
                        )}
                        {(!user || r.isOwnReview) && (r.helpfulCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <ThumbsUp className="w-3 h-3" />
                            {r.helpfulCount}
                          </span>
                        )}
                        {user && (
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({ type: 'review', id: r.id, label: 'review' })
                            }
                            className="inline-flex items-center gap-1 hover:text-terracotta"
                          >
                            <Flag className="w-3 h-3" />
                            {dict.reportLabel}
                          </button>
                        )}
                      </div>
                    </div>

                    {openHistory[r.id] && (
                      <div className="bg-surface border border-stoneLine rounded-xl p-3 space-y-2 text-xs">
                        <p className="font-medium text-ink">Prior revisions</p>
                        {openHistory[r.id].map((rev) => (
                          <div key={rev.version} className="pt-2 border-t border-stoneLine/60">
                            <p className="text-[11px] text-inkMuted">
                              Revision #{rev.version} · {rev.stars}★ · {rev.edited_date}
                            </p>
                            <p className="text-inkMuted mt-0.5">{rev.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        <aside className="space-y-4">
          <div className="bg-surface border border-stoneLine rounded-2xl p-4 space-y-3">
            <PlacesMap places={[place]} heightClass="h-[260px]" selectedId={place.id} />
            <p className="text-[11px] text-inkMuted">
              Data source: <span className="font-medium text-ink">{place.source}</span> · Venue check
              radius: {place.verificationRadiusMeters} m
            </p>
          </div>

          <div className="bg-sageSoft border border-sage/20 rounded-2xl p-5 space-y-2 text-xs text-ink">
            <p className="font-semibold text-sage flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              Verification & privacy disclosure
            </p>
            <p className="leading-relaxed text-inkMuted">
              A verified visit indicates evidence of presence, not proof that every claim is true.
              Raw location proof is encrypted and scheduled for deletion after 24 hours. Exact
              timestamps and coordinates are never published.
            </p>
          </div>

          <div className="bg-ochreSoft border border-ochre/20 rounded-2xl p-5 space-y-2 text-xs text-ink">
            <p className="font-semibold text-ochre flex items-center gap-1.5">
              <Scale className="w-4 h-4" aria-hidden="true" />
              Reward transparency
            </p>
            <p className="leading-relaxed text-inkMuted">{dict.rewardDisclosure}</p>
          </div>

          {user && (
            <div className="bg-surface border border-stoneLine rounded-2xl p-4 space-y-3 text-xs">
              <p className="font-semibold text-ink flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-sage" />
                Alternative proof (P1)
              </p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/visits/qr-verify', {
                      method: 'POST',
                      auth: true,
                      body: JSON.stringify({ placeId: place.id, qrToken: qrInput }),
                    });
                    setQrInput('');
                    setNotice('Visit verified via Partner QR token (valid 7 days).');
                  } catch (err) {
                    setNotice(err instanceof Error ? err.message : 'QR verification failed.');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  required
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="ORQR-XXXX code"
                  className="flex-1 h-8 px-2.5 rounded-lg border border-stoneLine bg-paper font-mono"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-full bg-sage text-white font-medium shrink-0"
                >
                  Verify
                </button>
              </form>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/visits/receipt-proof', {
                      method: 'POST',
                      auth: true,
                      body: JSON.stringify({
                        placeId: place.id,
                        receiptReference: receiptRef,
                        receiptDate,
                        consentRedactedPii: receiptConsent,
                      }),
                    });
                    setReceiptRef('');
                    setReceiptConsent(false);
                    setNotice('Redacted receipt proof submitted for private manual review.');
                  } catch (err) {
                    setNotice(err instanceof Error ? err.message : 'Receipt submission failed.');
                  }
                }}
                className="space-y-2 pt-2 border-t border-stoneLine"
              >
                <input
                  required
                  minLength={4}
                  value={receiptRef}
                  onChange={(e) => setReceiptRef(e.target.value)}
                  placeholder="Bill/receipt reference #"
                  className="w-full h-8 px-2.5 rounded-lg border border-stoneLine bg-paper"
                />
                <input
                  required
                  type="date"
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg border border-stoneLine bg-paper"
                />
                <label className="flex items-start gap-1.5 text-[11px] text-inkMuted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptConsent}
                    onChange={(e) => setReceiptConsent(e.target.checked)}
                    required
                    className="mt-0.5 accent-sage"
                  />
                  <span>Personal/payment/UPI details are redacted.</span>
                </label>
                <button
                  type="submit"
                  className="w-full h-8 rounded-full border border-stoneLine font-medium hover:bg-paper"
                >
                  Submit receipt for review
                </button>
              </form>
            </div>
          )}

          {user && (
            <button
              type="button"
              onClick={() => setShowClaimModal(true)}
              className="w-full py-2.5 px-4 rounded-2xl border border-stoneLine bg-surface text-xs font-medium text-inkMuted hover:text-ink hover:border-terracotta/40 transition-colors"
            >
              Manage this business? Submit owner claim
            </button>
          )}
        </aside>
      </div>

      {reportTarget && (
        <ReportModal
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          label={reportTarget.label}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => setNotice('Report submitted to moderators (48h standard SLA).')}
        />
      )}

      {showClaimModal && place && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch(`/places/${place.id}/claim`, {
                  method: 'POST',
                  auth: true,
                  body: JSON.stringify({
                    businessName: claimBusinessName,
                    evidenceNote: claimEvidence,
                  }),
                });
                setShowClaimModal(false);
                setClaimBusinessName('');
                setClaimEvidence('');
                setNotice('Venue ownership claim submitted for admin review.');
              } catch (err) {
                setNotice(err instanceof Error ? err.message : 'Claim submission failed.');
              }
            }}
            className="w-full max-w-md bg-surface border border-stoneLine rounded-2xl p-6 space-y-4 text-xs"
          >
            <h3 className="font-serif text-lg font-semibold">Claim {place.name}</h3>
            <p className="text-inkMuted">
              Approved owners can post public replies, offer non-discriminatory perks, and view
              aggregate insights. Owners cannot edit or hide reviews.
            </p>
            <input
              required
              minLength={2}
              value={claimBusinessName}
              onChange={(e) => setClaimBusinessName(e.target.value)}
              placeholder="Registered business / outlet name"
              className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-paper"
            />
            <textarea
              required
              minLength={10}
              rows={3}
              value={claimEvidence}
              onChange={(e) => setClaimEvidence(e.target.value)}
              placeholder="How can admins verify ownership (FSSAI, GST, official domain, etc.)?"
              className="w-full p-2.5 rounded-lg border border-stoneLine bg-paper"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClaimModal(false)}
                className="px-4 py-2 rounded-full border border-stoneLine"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-terracotta text-white font-medium"
              >
                Submit claim
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
