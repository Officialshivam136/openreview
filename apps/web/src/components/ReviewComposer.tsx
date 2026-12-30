'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Compass,
  Save,
  ShieldCheck,
  Star,
  AlertCircle,
} from 'lucide-react';
import {
  DISCLOSURE_TYPES,
  type DisclosureType,
  type MyReviewSummary,
  type ReviewDraft,
  type ReviewMediaPublic,
  type VisitChallengeResponse,
  type VisitSummary,
} from '@openreview/shared';
import { API_BASE_URL, apiFetch, getStoredTokens } from '@/lib/api';
import { useApp } from '@/lib/app-context';

interface ReviewComposerProps {
  placeId: string;
  verificationRadiusMeters: number;
  onSubmitted: (review: MyReviewSummary) => void;
}

const DISCLOSURE_LABELS: Record<DisclosureType, string> = {
  none: 'No conflict — regular paying visit',
  staff_or_owner: 'Staff, owner, or affiliated (ineligible for points)',
  free_item: 'Received a free item or discount (disclosed)',
  invited_tasting: 'Invited tasting / sponsored visit (disclosed)',
  other_conflict: 'Other conflict of interest (disclosed)',
};

export function ReviewComposer({
  placeId,
  verificationRadiusMeters,
  onSubmitted,
}: ReviewComposerProps) {
  const { user, dict } = useApp();

  const [stars, setStars] = useState<number>(0);
  const [food, setFood] = useState<number | undefined>();
  const [ambience, setAmbience] = useState<number | undefined>();
  const [valueRating, setValueRating] = useState<number | undefined>();
  const [hygiene, setHygiene] = useState<number | undefined>();
  const [text, setText] = useState('');
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [disclosureType, setDisclosureType] = useState<DisclosureType>('none');
  const [disclosureNote, setDisclosureNote] = useState('');

  const [visits, setVisits] = useState<VisitSummary[]>([]);
  const [selectedVisitId, setSelectedVisitId] = useState<string>('');
  const [verifying, setVerifying] = useState(false);
  const [visitFeedback, setVisitFeedback] = useState<string | null>(null);

  const [uploadedMedia, setUploadedMedia] = useState<ReviewMediaPublic[]>([]);
  const [mediaConsent, setMediaConsent] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [draftStatus, setDraftStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    apiFetch<VisitSummary[]>('/visits/mine', { auth: true })
      .then((list) => {
        const forPlace = list.filter((v) => v.placeId === placeId);
        setVisits(forPlace);
        const activeVerified = forPlace.find(
          (v) =>
            (v.status === 'verified' && (!v.expiresAt || new Date(v.expiresAt) > new Date())) ||
            v.status === 'pending_manual_review',
        );
        if (activeVerified) {
          setSelectedVisitId(activeVerified.id);
        }
      })
      .catch(() => {});

    apiFetch<ReviewDraft[]>('/reviews/drafts', { auth: true })
      .then((drafts) => {
        const d = drafts.find((x) => x.placeId === placeId);
        if (!d) return;
        if (d.stars) setStars(d.stars);
        if (d.text) setText(d.text);
        if (d.visitDate) setVisitDate(d.visitDate);
        if (d.visitId) setSelectedVisitId(d.visitId);
        if (d.disclosureType) setDisclosureType(d.disclosureType);
        if (d.disclosureNote) setDisclosureNote(d.disclosureNote);
        if (d.categoryRatings) {
          setFood(d.categoryRatings.food);
          setAmbience(d.categoryRatings.ambience);
          setValueRating(d.categoryRatings.value);
          setHygiene(d.categoryRatings.hygiene);
        }
        setDraftStatus('Resumed your saved draft.');
      })
      .catch(() => {});
  }, [user, placeId]);

  if (!user) {
    return (
      <div className="bg-paper border border-stoneLine rounded-2xl p-6 text-center space-y-3">
        <h3 className="font-serif text-lg font-semibold text-ink">{dict.writeReview}</h3>
        <p className="text-xs text-inkMuted max-w-md mx-auto">
          Sign in to verify an on-site visit (optional), save drafts, attach EXIF-stripped photos,
          and publish your honest experience.
        </p>
        <Link
          href="/auth"
          className="inline-block px-5 py-2 rounded-full bg-terracotta text-white text-xs font-medium"
        >
          Sign in to review
        </Link>
      </div>
    );
  }

  async function runVisitVerification() {
    setVerifying(true);
    setVisitFeedback(null);
    setError(null);
    try {
      // Check/grant location consent lazily only when user actively taps verify.
      const consentInfo = await apiFetch<{ current: Record<string, { granted: boolean }> }>(
        '/privacy/consents',
        { auth: true },
      );
      if (!consentInfo.current.location_verification?.granted) {
        await apiFetch('/privacy/consents', {
          method: 'POST',
          auth: true,
          body: JSON.stringify({ consentType: 'location_verification', granted: true }),
        });
      }

      const challenge = await apiFetch<VisitChallengeResponse>('/visits/challenge', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ placeId }),
      });

      if (!navigator.geolocation) {
        const res = await apiFetch<VisitSummary>('/visits/check', {
          method: 'POST',
          auth: true,
          body: JSON.stringify({ placeId, permissionStatus: 'denied' }),
        });
        setVisits((prev) => [res, ...prev]);
        setVisitFeedback('Location is unavailable in this browser. You can still post an unverified review.');
        return;
      }

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            const res = await apiFetch<VisitSummary>('/visits/check', {
              method: 'POST',
              auth: true,
              body: JSON.stringify({
                placeId,
                challengeId: challenge.challengeId,
                nonce: challenge.nonce,
                permissionStatus: 'granted',
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracyMeters: pos.coords.accuracy,
                fixCapturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
              }),
            });
            setVisits((prev) => [res, ...prev]);
            if (res.status === 'verified' || res.status === 'pending_manual_review') {
              setSelectedVisitId(res.id);
              setVisitFeedback(
                res.status === 'verified'
                  ? `Visit verified (${res.distanceMeters ?? '?'} m away, accuracy ${res.accuracyMeters ?? '?'} m). Raw proof auto-purges in 24h.`
                  : `Visit routed for manual review (${res.failureReason ?? 'risk check'}). You can still submit your review now.`,
              );
            } else {
              setVisitFeedback(
                `Not verified (${res.failureReason ?? 'signal check failed'}). You can still post an unverified review.`,
              );
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Visit check failed.');
          } finally {
            setVerifying(false);
          }
        },
        async () => {
          try {
            const res = await apiFetch<VisitSummary>('/visits/check', {
              method: 'POST',
              auth: true,
              body: JSON.stringify({ placeId, permissionStatus: 'denied' }),
            });
            setVisits((prev) => [res, ...prev]);
            setVisitFeedback('Location permission declined. You can still post an unverified review.');
          } finally {
            setVerifying(false);
          }
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start verification.');
      setVerifying(false);
    }
  }

  async function saveDraft() {
    setError(null);
    setDraftStatus(null);
    try {
      await apiFetch(`/reviews/drafts/${placeId}`, {
        method: 'PUT',
        auth: true,
        body: JSON.stringify({
          stars: stars || null,
          categoryRatings:
            food || ambience || valueRating || hygiene
              ? { food, ambience, value: valueRating, hygiene }
              : null,
          text,
          visitDate: visitDate || null,
          visitId: selectedVisitId || null,
          disclosureType,
          disclosureNote: disclosureNote.trim() || null,
        }),
      });
      setDraftStatus('Draft saved. You can finish anytime.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save draft.');
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!mediaConsent) {
      setError('Please confirm the photo privacy checkbox before uploading.');
      e.target.value = '';
      return;
    }
    setUploadingPhoto(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('placeId', placeId);
      formData.append('consentNoPeopleOrPii', 'true');
      formData.append('file', file);

      const { accessToken } = getStoredTokens();
      const res = await fetch(`${API_BASE_URL}/media/upload`, {
        method: 'POST',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        body: formData,
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message ?? 'Photo upload failed.');
      }
      const media = (await res.json()) as ReviewMediaPublic;
      setUploadedMedia((prev) => [...prev, media]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (stars < 1 || stars > 5) {
      setError('Please select a star rating from 1 to 5.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const categoryRatings =
        food || ambience || valueRating || hygiene
          ? { food, ambience, value: valueRating, hygiene }
          : undefined;
      const review = await apiFetch<MyReviewSummary>('/reviews', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          placeId,
          visitId: selectedVisitId || undefined,
          stars,
          categoryRatings,
          text,
          visitDate: visitDate || undefined,
          disclosureType,
          disclosureNote: disclosureNote.trim() || undefined,
          mediaIds: uploadedMedia.map((m) => m.id),
        }),
      });
      setStars(0);
      setText('');
      setDisclosureNote('');
      setUploadedMedia([]);
      setDraftStatus(null);
      onSubmitted(review);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish review.');
    } finally {
      setSubmitting(false);
    }
  }

  const verifiedOptions = visits.filter(
    (v) =>
      (v.status === 'verified' && (!v.expiresAt || new Date(v.expiresAt) > new Date())) ||
      v.status === 'pending_manual_review',
  );

  return (
    <div className="bg-paper border border-stoneLine rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-xl font-semibold text-ink">{dict.writeReview}</h3>
          <p className="text-xs text-inkMuted mt-0.5">
            Equal points eligibility for 1★ to 5★. Honest critical feedback is welcomed.
          </p>
        </div>
        <button
          type="button"
          onClick={runVisitVerification}
          disabled={verifying}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-sageSoft border border-sage/30 text-sage text-xs font-medium hover:bg-sage/10 disabled:opacity-50"
        >
          <Compass className="w-3.5 h-3.5" />
          {verifying ? 'Checking location...' : `${dict.verifyVisit} (≤${verificationRadiusMeters} m)`}
        </button>
      </div>

      {visitFeedback && (
        <p className="text-xs bg-surface border border-stoneLine rounded-lg px-3 py-2 flex items-start gap-2 text-ink">
          <ShieldCheck className="w-4 h-4 text-sage shrink-0 mt-0.5" />
          {visitFeedback}
        </p>
      )}
      {draftStatus && (
        <p className="text-xs bg-sageSoft border border-sage/20 text-sage rounded-lg px-3 py-2 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {draftStatus}
        </p>
      )}
      {error && (
        <p className="text-xs bg-red-50 border border-red-200 text-red-900 rounded-lg px-3 py-2 flex items-start gap-1.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Visit verification selector */}
        {verifiedOptions.length > 0 && (
          <div className="space-y-1 text-xs">
            <label htmlFor="visit-select" className="font-medium text-ink">
              Attach visit signal
            </label>
            <select
              id="visit-select"
              value={selectedVisitId}
              onChange={(e) => setSelectedVisitId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-surface"
            >
              <option value="">Post without verification label</option>
              {verifiedOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.status === 'verified' ? 'Verified visit' : 'Pending manual review'} ·{' '}
                  {v.createdAt.slice(0, 10)}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Star rating */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-ink">Overall rating *</span>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Star rating">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setStars(value)}
                aria-label={`${value} star${value > 1 ? 's' : ''}`}
                className={`p-1.5 rounded-lg border transition-colors ${
                  stars >= value
                    ? 'bg-ochreSoft border-ochre text-ochre'
                    : 'bg-surface border-stoneLine text-inkMuted/50'
                }`}
              >
                <Star className="w-5 h-5" fill={stars >= value ? 'currentColor' : 'none'} />
              </button>
            ))}
            {stars > 0 && <span className="ml-2 text-xs text-inkMuted">{stars} / 5</span>}
          </div>
        </div>

        {/* Optional category ratings */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {[
            { label: 'Food', val: food, set: setFood },
            { label: 'Ambience', val: ambience, set: setAmbience },
            { label: 'Value', val: valueRating, set: setValueRating },
            { label: 'Hygiene', val: hygiene, set: setHygiene },
          ].map((item) => (
            <label key={item.label} className="space-y-1">
              <span className="text-inkMuted">{item.label} (opt.)</span>
              <select
                value={item.val ?? ''}
                onChange={(e) => item.set(e.target.value ? Number(e.target.value) : undefined)}
                className="w-full h-8 px-2 rounded-lg border border-stoneLine bg-surface"
              >
                <option value="">—</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}★
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        {/* Review text */}
        <div className="space-y-1">
          <label htmlFor="review-text" className="text-xs font-medium text-ink">
            Describe your actual experience *
          </label>
          <textarea
            id="review-text"
            required
            minLength={15}
            maxLength={2000}
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What did you order or experience? What stood out — good or bad?"
            className="w-full p-3 rounded-xl border border-stoneLine bg-surface text-sm"
          />
          <p className="text-[11px] text-inkMuted text-right">{text.length} / 2000</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-medium text-ink">Approximate visit date</span>
            <input
              type="date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              max={new Date().toISOString().slice(0, 10)}
              className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-surface"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-ink">Conflict / free item disclosure</span>
            <select
              value={disclosureType}
              onChange={(e) => setDisclosureType(e.target.value as DisclosureType)}
              className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-surface"
            >
              {DISCLOSURE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DISCLOSURE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {disclosureType !== 'none' && (
          <input
            type="text"
            maxLength={300}
            value={disclosureNote}
            onChange={(e) => setDisclosureNote(e.target.value)}
            placeholder="Brief disclosure note (shown publicly with your review)"
            className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-surface text-xs"
          />
        )}

        {/* Photo upload with EXIF stripping & privacy confirmation */}
        <div className="p-3.5 rounded-xl bg-surface border border-stoneLine space-y-2.5 text-xs">
          <label className="flex items-start gap-2 cursor-pointer text-inkMuted">
            <input
              type="checkbox"
              checked={mediaConsent}
              onChange={(e) => setMediaConsent(e.target.checked)}
              className="mt-0.5 accent-sage"
            />
            <span>
              I confirm any uploaded photo avoids identifiable bystanders and personal/payment
              receipt details. GPS & EXIF metadata are stripped automatically.
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-stoneLine cursor-pointer font-medium ${
                uploadedMedia.length >= 3 || uploadingPhoto ? 'opacity-50 pointer-events-none' : 'hover:bg-paper'
              }`}
            >
              <Camera className="w-3.5 h-3.5 text-terracotta" />
              {uploadingPhoto ? 'Stripping EXIF & uploading...' : `Add photo (${uploadedMedia.length}/3)`}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoUpload}
                className="sr-only"
              />
            </label>
            {uploadedMedia.map((m) => (
              <span
                key={m.id}
                className="px-2.5 py-1 rounded-full bg-sageSoft text-sage text-[11px] font-medium"
              >
                EXIF stripped · {m.moderationStatus}
                {m.duplicateWarning ? ' (dup flagged)' : ''}
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={saveDraft}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-stoneLine bg-surface text-xs font-medium text-ink hover:bg-stoneLine/20"
          >
            <Save className="w-3.5 h-3.5" />
            Save draft
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 rounded-full bg-terracotta text-white text-xs font-medium hover:bg-terracottaDark disabled:opacity-50"
          >
            {submitting ? 'Publishing...' : 'Publish review'}
          </button>
        </div>
      </form>
    </div>
  );
}
