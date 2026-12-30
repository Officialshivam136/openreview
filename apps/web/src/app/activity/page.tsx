'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Edit3, FileText, Flag, Scale, ShieldCheck, Star, Trash2 } from 'lucide-react';
import type {
  AppealSummary,
  MyReviewSummary,
  PlaceSummary,
  ReportSummary,
  ReviewDraft,
  VisitSummary,
} from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';

export default function ActivityPage() {
  const { user, authLoading } = useApp();
  const [reviews, setReviews] = useState<MyReviewSummary[]>([]);
  const [drafts, setDrafts] = useState<ReviewDraft[]>([]);
  const [visits, setVisits] = useState<VisitSummary[]>([]);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [appeals, setAppeals] = useState<AppealSummary[]>([]);
  const [savedPlaces, setSavedPlaces] = useState<PlaceSummary[]>([]);
  const [recommendations, setRecommendations] = useState<{
    personalized: boolean;
    basis: string;
    items: PlaceSummary[];
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStars, setEditStars] = useState(5);
  const [editText, setEditText] = useState('');

  const [appealTarget, setAppealTarget] = useState<{
    type: 'review' | 'visit';
    id: string;
  } | null>(null);
  const [appealText, setAppealText] = useState('');

  const loadAll = useCallback(async () => {
    if (!user) return;
    try {
      const [rev, dr, vis, rep, app, saved, recs] = await Promise.all([
        apiFetch<MyReviewSummary[]>('/reviews/mine', { auth: true }),
        apiFetch<ReviewDraft[]>('/reviews/drafts', { auth: true }),
        apiFetch<VisitSummary[]>('/visits/mine', { auth: true }),
        apiFetch<ReportSummary[]>('/reports/mine', { auth: true }),
        apiFetch<AppealSummary[]>('/appeals/mine', { auth: true }),
        apiFetch<PlaceSummary[]>('/saved-places', { auth: true }),
        apiFetch<{ personalized: boolean; basis: string; items: PlaceSummary[] }>(
          '/recommendations',
          { auth: true },
        ),
      ]);
      setReviews(rev);
      setDrafts(dr);
      setVisits(vis);
      setReports(rep);
      setAppeals(app);
      setSavedPlaces(saved);
      setRecommendations(recs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activity.');
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (authLoading) {
    return <div className="h-48 rounded-2xl bg-surface border border-stoneLine animate-pulse" />;
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto bg-surface border border-stoneLine rounded-2xl p-8 text-center space-y-4">
        <FileText className="w-8 h-8 text-terracotta mx-auto" />
        <h1 className="font-serif text-2xl font-semibold">Your activity</h1>
        <p className="text-sm text-inkMuted">
          Sign in to track your reviews, drafts, visit verification signals, reports, and appeals.
        </p>
        <Link
          href="/auth"
          className="inline-block px-5 py-2.5 rounded-full bg-terracotta text-white text-sm font-medium"
        >
          Sign in
        </Link>
      </div>
    );
  }

  async function saveEdit(reviewId: string) {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/reviews/${reviewId}`, {
        method: 'PATCH',
        auth: true,
        body: JSON.stringify({ stars: editStars, text: editText }),
      });
      setEditingId(null);
      setMessage('Review updated. Previous revision saved to history (edits do not earn points again).');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update review.');
    }
  }

  async function discardDraft(placeId: string) {
    await apiFetch(`/reviews/drafts/${placeId}`, { method: 'DELETE', auth: true });
    await loadAll();
  }

  async function submitAppeal(e: React.FormEvent) {
    e.preventDefault();
    if (!appealTarget) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/appeals', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          targetType: appealTarget.type,
          targetId: appealTarget.id,
          explanation: appealText,
        }),
      });
      setAppealTarget(null);
      setAppealText('');
      setMessage('Appeal submitted to moderators.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit appeal.');
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-ink">Activity & Submissions</h1>
        <p className="text-sm text-inkMuted">
          Track moderation status, edit history, visit proofs (24h retention), reports, and appeals.
        </p>
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-sageSoft border border-sage/30 text-sage text-xs">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs">
          {error}
        </div>
      )}

      {/* Saved Places & Privacy-Safe Recommendations (P1 FR-11) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
          <h2 className="font-serif text-lg font-semibold">Saved places ({savedPlaces.length})</h2>
          {savedPlaces.length === 0 ? (
            <p className="text-inkMuted">Bookmark venues from any place page to find them here.</p>
          ) : (
            <div className="divide-y divide-stoneLine/70">
              {savedPlaces.map((p) => (
                <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                  <Link href={`/places/${p.slug}`} className="font-medium text-ink hover:text-terracotta">
                    {p.name}
                  </Link>
                  <span className="text-inkMuted">{p.category}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
          <h2 className="font-serif text-lg font-semibold">Recommended for you</h2>
          {recommendations && (
            <>
              <p className="text-[11px] text-inkMuted">{recommendations.basis}</p>
              <div className="divide-y divide-stoneLine/70">
                {recommendations.items.slice(0, 4).map((p) => (
                  <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                    <Link href={`/places/${p.slug}`} className="font-medium text-ink hover:text-terracotta">
                      {p.name}
                    </Link>
                    <span className="text-inkMuted">{p.locality}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {/* My Reviews */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold">My reviews ({reviews.length})</h2>
        {reviews.length === 0 ? (
          <p className="text-xs text-inkMuted">No reviews published yet.</p>
        ) : (
          <div className="space-y-4">
            {reviews.map((r) => (
              <div key={r.id} className="p-4 rounded-xl border border-stoneLine bg-paper/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/places/${r.placeSlug}`}
                      className="font-semibold text-sm text-ink hover:text-terracotta"
                    >
                      {r.placeName}
                    </Link>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-stoneLine font-medium">
                      {r.status}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-sageSoft text-sage">
                      {r.verificationLabel}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-medium text-ink">
                    <Star className="w-3.5 h-3.5 text-ochre" fill="currentColor" />
                    {r.stars}
                  </span>
                </div>

                {editingId === r.id ? (
                  <div className="space-y-2 text-xs">
                    <select
                      value={editStars}
                      onChange={(e) => setEditStars(Number(e.target.value))}
                      className="h-8 px-2 rounded border border-stoneLine bg-surface"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}★
                        </option>
                      ))}
                    </select>
                    <textarea
                      rows={3}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-stoneLine bg-surface"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void saveEdit(r.id)}
                        className="px-3.5 py-1.5 rounded-full bg-terracotta text-white font-medium"
                      >
                        Save edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3.5 py-1.5 rounded-full border border-stoneLine"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-ink leading-relaxed">{r.text}</p>
                )}

                {r.moderationReason && (
                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Moderator note: {r.moderationReason}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-inkMuted">
                  <span>
                    Posted {r.publishedDate} · Incentive: {r.incentiveStatus}
                    {r.isEdited ? ` · Edited (${r.editCount})` : ''}
                  </span>
                  <div className="flex items-center gap-3">
                    {r.status !== 'removed' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(r.id);
                          setEditStars(r.stars);
                          setEditText(r.text);
                        }}
                        className="inline-flex items-center gap-1 hover:text-ink"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                    )}
                    {['pending_review', 'hidden', 'removed'].includes(r.status) && (
                      <button
                        type="button"
                        onClick={() => setAppealTarget({ type: 'review', id: r.id })}
                        className="inline-flex items-center gap-1 text-terracotta hover:underline"
                      >
                        <Scale className="w-3 h-3" />
                        Appeal
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Drafts */}
      {drafts.length > 0 && (
        <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-3">
          <h2 className="font-serif text-xl font-semibold">Saved drafts ({drafts.length})</h2>
          <div className="divide-y divide-stoneLine text-xs">
            {drafts.map((d) => (
              <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-ink truncate max-w-md">
                    {d.text || '(Empty draft)'}
                  </p>
                  <p className="text-inkMuted">Updated {d.updatedAt.slice(0, 10)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/places/${d.placeId}`}
                    className="px-3 py-1 rounded-full border border-stoneLine hover:bg-paper"
                  >
                    Resume
                  </Link>
                  <button
                    type="button"
                    onClick={() => void discardDraft(d.placeId)}
                    aria-label="Discard draft"
                    className="p-1.5 text-inkMuted hover:text-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Visits */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-3">
        <h2 className="font-serif text-xl font-semibold flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-sage" />
          Visit verification checks ({visits.length})
        </h2>
        {visits.length === 0 ? (
          <p className="text-xs text-inkMuted">No verification attempts yet.</p>
        ) : (
          <div className="divide-y divide-stoneLine text-xs">
            {visits.map((v) => (
              <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-ink">{v.placeName ?? v.placeId}</p>
                  <p className="text-inkMuted">
                    Status: <strong>{v.status}</strong> · Risk: {v.riskBand}
                    {v.failureReason ? ` · ${v.failureReason}` : ''}
                    {v.rawProofPurged ? ' · Raw proof purged' : ' · Raw proof encrypted (24h TTL)'}
                  </p>
                </div>
                {(v.status === 'rejected' || v.status === 'pending_manual_review') && (
                  <button
                    type="button"
                    onClick={() => setAppealTarget({ type: 'visit', id: v.id })}
                    className="text-terracotta hover:underline font-medium"
                  >
                    Appeal
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Reports & Appeals */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
          <h2 className="font-serif text-lg font-semibold flex items-center gap-1.5">
            <Flag className="w-4 h-4 text-terracotta" />
            My reports ({reports.length})
          </h2>
          {reports.length === 0 ? (
            <p className="text-inkMuted">No reports submitted.</p>
          ) : (
            reports.map((rep) => (
              <div key={rep.id} className="p-3 rounded-lg bg-paper border border-stoneLine space-y-1">
                <p className="font-medium text-ink">
                  {rep.targetType} · {rep.reasonCode} ({rep.status})
                </p>
                {rep.resolutionReason && <p className="text-inkMuted">{rep.resolutionReason}</p>}
              </div>
            ))
          )}
        </section>

        <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
          <h2 className="font-serif text-lg font-semibold flex items-center gap-1.5">
            <Scale className="w-4 h-4 text-ochre" />
            My appeals ({appeals.length})
          </h2>
          {appeals.length === 0 ? (
            <p className="text-inkMuted">No appeals submitted.</p>
          ) : (
            appeals.map((a) => (
              <div key={a.id} className="p-3 rounded-lg bg-paper border border-stoneLine space-y-1">
                <p className="font-medium text-ink">
                  {a.targetType} appeal ({a.status})
                </p>
                <p className="text-inkMuted">{a.explanation}</p>
                {a.decisionReason && (
                  <p className="text-sage font-medium">Decision: {a.decisionReason}</p>
                )}
              </div>
            ))
          )}
        </section>
      </div>

      {appealTarget && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitAppeal}
            className="w-full max-w-md bg-surface border border-stoneLine rounded-2xl p-6 space-y-4 text-xs"
          >
            <h3 className="font-serif text-lg font-semibold">Appeal {appealTarget.type} decision</h3>
            <textarea
              required
              minLength={15}
              rows={4}
              value={appealText}
              onChange={(e) => setAppealText(e.target.value)}
              placeholder="Explain why this decision should be reviewed..."
              className="w-full p-2.5 rounded-lg border border-stoneLine bg-paper"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAppealTarget(null)}
                className="px-4 py-2 rounded-full border border-stoneLine"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-terracotta text-white font-medium"
              >
                Submit appeal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
