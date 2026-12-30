'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { BarChart3, MessageSquareReply, QrCode, ShieldCheck, Store, Ticket } from 'lucide-react';
import type { MerchantInsights, OfferSummary } from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';

interface MerchantPlace {
  id: string;
  slug: string;
  name: string;
  category: string;
  locality: string;
  review_count: number;
  verified_review_count: number;
  avg_rating: string | null;
}

interface MerchantReview {
  id: string;
  place_name: string;
  author_display_name: string;
  stars: number;
  text: string;
  verification_label: string;
  published_date: string;
  reply_body: string | null;
}

export default function MerchantPage() {
  const { user, authLoading } = useApp();
  const [places, setPlaces] = useState<MerchantPlace[]>([]);
  const [reviews, setReviews] = useState<MerchantReview[]>([]);
  const [offers, setOffers] = useState<OfferSummary[]>([]);
  const [insights, setInsights] = useState<MerchantInsights | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [voucherCode, setVoucherCode] = useState('');
  const [issuedQr, setIssuedQr] = useState<{ qrToken: string; expires_at: string } | null>(null);
  const [newOffer, setNewOffer] = useState({
    placeId: '',
    title: '',
    description: '',
    terms: 'One voucher per visit. Non-cash. Available equally regardless of rating.',
    costPoints: '100',
    faceValueInr: '25',
    inventoryTotal: '20',
  });

  const canAccess = user?.role === 'merchant' || user?.role === 'admin';

  const loadAll = useCallback(async () => {
    if (!canAccess) return;
    try {
      const [p, r, o, ins] = await Promise.all([
        apiFetch<MerchantPlace[]>('/merchant/places', { auth: true }),
        apiFetch<MerchantReview[]>('/merchant/reviews', { auth: true }),
        apiFetch<OfferSummary[]>('/merchant/offers', { auth: true }),
        apiFetch<MerchantInsights>('/merchant/insights', { auth: true }),
      ]);
      setPlaces(p);
      setReviews(r);
      setOffers(o);
      setInsights(ins);
      if (p[0] && !newOffer.placeId) {
        setNewOffer((prev) => ({ ...prev, placeId: p[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load merchant portal.');
    }
  }, [canAccess]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (authLoading) {
    return <div className="h-48 rounded-2xl bg-surface border border-stoneLine animate-pulse" />;
  }

  if (!canAccess) {
    return (
      <div className="max-w-lg mx-auto bg-surface border border-stoneLine rounded-2xl p-8 text-center space-y-4">
        <Store className="w-8 h-8 text-terracotta mx-auto" />
        <h1 className="font-serif text-2xl font-semibold">Merchant Portal</h1>
        <p className="text-sm text-inkMuted">
          Sign in with an approved merchant account (or claim a venue from its place page) to reply
          to reviews, manage perks, and validate vouchers.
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

  async function postReply(reviewId: string) {
    const body = (replyDrafts[reviewId] ?? '').trim();
    if (body.length < 5) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/merchant/reviews/${reviewId}/reply`, {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ body }),
      });
      setMessage('Public merchant reply saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reply failed.');
    }
  }

  async function createOffer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const expiresAt = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString();
      await apiFetch('/merchant/offers', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          placeId: newOffer.placeId,
          title: newOffer.title,
          description: newOffer.description,
          terms: newOffer.terms,
          costPoints: Number(newOffer.costPoints),
          faceValueInr: Number(newOffer.faceValueInr),
          inventoryTotal: Number(newOffer.inventoryTotal),
          expiresAt,
        }),
      });
      setNewOffer((prev) => ({ ...prev, title: '', description: '' }));
      setMessage('Offer published with hard inventory and campaign budget.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create offer.');
    }
  }

  async function validateCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ offerTitle: string; code_last4: string }>(
        '/merchant/redemptions/validate-code',
        {
          method: 'POST',
          auth: true,
          body: JSON.stringify({ code: voucherCode }),
        },
      );
      setVoucherCode('');
      setMessage(`Validated voucher ****${res.code_last4} for "${res.offerTitle}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid voucher code.');
    }
  }

  const maxDist = insights
    ? Math.max(1, ...Object.values(insights.ratingDistribution))
    : 1;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-ink">Merchant Portal</h1>
        <p className="text-sm text-inkMuted">
          Reply publicly to feedback, publish non-discriminatory perks, and validate voucher codes.
          Merchants cannot edit, hide, or target only positive reviewers.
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

      {/* Aggregate Insights */}
      {insights && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {[
              ['Venues', insights.approvedPlacesCount],
              ['Published reviews', insights.totalPublishedReviews],
              ['Verified visits', insights.verifiedReviewsCount],
              ['Vouchers redeemed', `${insights.vouchersRedeemed}/${insights.vouchersIssued}`],
            ].map(([label, val]) => (
              <div key={String(label)} className="bg-surface border border-stoneLine rounded-2xl p-4">
                <p className="text-inkMuted">{label}</p>
                <p className="font-serif text-2xl font-semibold text-ink mt-1">{val}</p>
              </div>
            ))}
          </div>

          <div className="bg-surface border border-stoneLine rounded-2xl p-4 space-y-2 text-xs">
            <p className="font-medium text-ink flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-ochre" />
              Rating distribution
            </p>
            {(['5', '4', '3', '2', '1'] as const).map((star) => (
              <div key={star} className="flex items-center gap-2">
                <span className="w-5 text-inkMuted">{star}★</span>
                <div className="flex-1 h-2 bg-paper rounded-full overflow-hidden">
                  <div
                    className="h-full bg-ochre rounded-full"
                    style={{ width: `${(insights.ratingDistribution[star] / maxDist) * 100}%` }}
                  />
                </div>
                <span className="w-5 text-right text-inkMuted tabular-nums">
                  {insights.ratingDistribution[star]}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Voucher Validator & Partner QR Token (P1) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={validateCode}
          className="bg-surface border border-stoneLine rounded-2xl p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-ink shrink-0">
            <Ticket className="w-4 h-4 text-sage" />
            Validate voucher
          </div>
          <input
            required
            value={voucherCode}
            onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
            placeholder="OR-XXXX-XXXX-XXXX"
            className="flex-1 h-9 px-3 rounded-lg border border-stoneLine bg-paper font-mono text-xs"
          />
          <button
            type="submit"
            className="h-9 px-4 rounded-full bg-sage text-white text-xs font-medium"
          >
            Mark redeemed
          </button>
        </form>

        <div className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-ink flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-terracotta" />
              Partner visit QR token (2h TTL)
            </span>
            <button
              type="button"
              disabled={!places[0]}
              onClick={async () => {
                if (!places[0]) return;
                setError(null);
                try {
                  const res = await apiFetch<{ qrToken: string; expires_at: string }>(
                    `/merchant/places/${places[0].id}/qr-token`,
                    {
                      method: 'POST',
                      auth: true,
                      body: JSON.stringify({ label: 'Counter QR', ttlMinutes: 120, maxUses: 50 }),
                    },
                  );
                  setIssuedQr(res);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'QR creation failed.');
                }
              }}
              className="px-3.5 py-1.5 rounded-full bg-ink text-paper font-medium disabled:opacity-40"
            >
              Generate QR
            </button>
          </div>
          {issuedQr && (
            <p className="font-mono text-xs bg-sageSoft border border-sage/20 text-sage rounded-lg px-3 py-2 select-all">
              {issuedQr.qrToken} (exp {new Date(issuedQr.expires_at).toLocaleTimeString()})
            </p>
          )}
        </div>
      </div>

      {/* Review Inbox & Public Replies */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4 text-xs">
        <h2 className="font-serif text-xl font-semibold flex items-center gap-2">
          <MessageSquareReply className="w-5 h-5 text-terracotta" />
          Review inbox ({reviews.length})
        </h2>
        {reviews.length === 0 ? (
          <p className="text-inkMuted">No published reviews for your venues yet.</p>
        ) : (
          reviews.map((r) => (
            <div key={r.id} className="p-4 rounded-xl border border-stoneLine bg-paper/50 space-y-2.5">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold text-ink">
                  {r.place_name} · {r.stars}★ by {r.author_display_name}
                </span>
                <span className="text-inkMuted">
                  {r.verification_label} · {r.published_date}
                </span>
              </div>
              <p className="text-ink leading-relaxed">{r.text}</p>
              {r.reply_body && (
                <div className="p-2.5 rounded-lg bg-sageSoft border border-sage/20 text-sage">
                  <strong>Your public reply:</strong> {r.reply_body}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={replyDrafts[r.id] ?? ''}
                  onChange={(e) => setReplyDrafts({ ...replyDrafts, [r.id]: e.target.value })}
                  placeholder={r.reply_body ? 'Update public reply...' : 'Write a respectful public reply...'}
                  className="flex-1 h-8 px-3 rounded-lg border border-stoneLine bg-surface"
                />
                <button
                  type="button"
                  onClick={() => void postReply(r.id)}
                  className="h-8 px-4 rounded-full bg-ink text-paper font-medium"
                >
                  Post reply
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      {/* Offers Manager */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4 text-xs">
        <h2 className="font-serif text-xl font-semibold flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-ochre" />
          Manage partner perks ({offers.length})
        </h2>
        <form onSubmit={createOffer} className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-paper border border-stoneLine">
          <select
            required
            value={newOffer.placeId}
            onChange={(e) => setNewOffer({ ...newOffer, placeId: e.target.value })}
            className="h-9 px-2 rounded-lg border border-stoneLine bg-surface"
          >
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            required
            minLength={4}
            placeholder="Offer title (e.g. ₹25 off coffee)"
            value={newOffer.title}
            onChange={(e) => setNewOffer({ ...newOffer, title: e.target.value })}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface"
          />
          <input
            required
            minLength={10}
            placeholder="Short description"
            value={newOffer.description}
            onChange={(e) => setNewOffer({ ...newOffer, description: e.target.value })}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface"
          />
          <input
            required
            type="number"
            min={10}
            placeholder="Cost pts"
            value={newOffer.costPoints}
            onChange={(e) => setNewOffer({ ...newOffer, costPoints: e.target.value })}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface"
          />
          <input
            required
            type="number"
            min={5}
            placeholder="Face value ₹"
            value={newOffer.faceValueInr}
            onChange={(e) => setNewOffer({ ...newOffer, faceValueInr: e.target.value })}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface"
          />
          <input
            required
            type="number"
            min={1}
            placeholder="Inventory count"
            value={newOffer.inventoryTotal}
            onChange={(e) => setNewOffer({ ...newOffer, inventoryTotal: e.target.value })}
            className="h-9 px-3 rounded-lg border border-stoneLine bg-surface"
          />
          <button
            type="submit"
            className="sm:col-span-3 h-9 rounded-full bg-terracotta text-white font-medium"
          >
            Publish perk (open to all reviewers equally)
          </button>
        </form>
        <div className="divide-y divide-stoneLine/70">
          {offers.map((o) => (
            <div key={o.id} className="py-3 flex flex-wrap justify-between gap-2">
              <div>
                <p className="font-medium text-ink">{o.title}</p>
                <p className="text-inkMuted">
                  {o.placeName} · {o.costPoints} pts · {o.inventoryRemaining}/{o.inventoryTotal} remaining
                </p>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-paper border border-stoneLine self-start">
                {o.status}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
