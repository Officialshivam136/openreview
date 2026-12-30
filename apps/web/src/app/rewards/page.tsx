'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Gift, Scale, ShieldCheck, Ticket, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { OfferSummary, RedemptionSummary, WalletResponse } from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';

export default function RewardsPage() {
  const { user, authLoading } = useApp();
  const [offers, setOffers] = useState<OfferSummary[]>([]);
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<RedemptionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const publicOffers = await apiFetch<OfferSummary[]>('/offers');
      setOffers(publicOffers);
      if (user) {
        const w = await apiFetch<WalletResponse>('/wallet', { auth: true });
        setWallet(w);
      } else {
        setWallet(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load rewards.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      void loadData();
    }
  }, [authLoading, loadData]);

  async function redeem(offer: OfferSummary) {
    setRedeemingId(offer.id);
    setError(null);
    setIssuedCode(null);
    try {
      const idempotencyKey = `web-${offer.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiFetch<RedemptionSummary>('/redemptions', {
        method: 'POST',
        auth: true,
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ offerId: offer.id, idempotencyKey }),
      });
      setIssuedCode(res);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Redemption failed.');
    } finally {
      setRedeemingId(null);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="space-y-2">
        <h1 className="font-serif text-3xl font-semibold text-ink">Rewards & Partner Perks</h1>
        <p className="text-sm text-inkMuted flex items-center gap-1.5">
          <Scale className="w-4 h-4 text-ochre shrink-0" />
          Non-cash points for honest verified reviews — equal points for every star rating (1★–5★).
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      {issuedCode && (
        <div className="p-4 rounded-2xl bg-sageSoft border border-sage/30 text-xs space-y-1.5">
          <p className="font-semibold text-sage flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            Voucher redeemed: {issuedCode.offerTitle}
          </p>
          {issuedCode.voucherCode ? (
            <p className="text-ink">
              Show this code in-store:{' '}
              <code className="font-mono text-sm font-bold bg-surface px-2.5 py-1 rounded border border-sage/30 select-all">
                {issuedCode.voucherCode}
              </code>
            </p>
          ) : (
            <p className="text-amber-900">
              Issuance status: {issuedCode.status} ({issuedCode.failureReason ?? 'points refunded'})
            </p>
          )}
        </div>
      )}

      {/* Wallet Overview */}
      {user && wallet ? (
        <section className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-surface border border-stoneLine rounded-2xl p-5">
            <p className="text-xs text-inkMuted">Available balance</p>
            <p className="font-serif text-3xl font-semibold text-sage mt-1">
              {wallet.availableBalance} <span className="text-sm font-sans">pts</span>
            </p>
            <p className="text-[11px] text-inkMuted mt-1">
              ≈ ₹{(wallet.availableBalance * wallet.pointValueInr).toFixed(2)} voucher value
            </p>
          </div>
          <div className="bg-surface border border-stoneLine rounded-2xl p-5">
            <p className="text-xs text-inkMuted">Pending settlement</p>
            <p className="font-serif text-3xl font-semibold text-ochre mt-1">
              {wallet.pendingBalance} <span className="text-sm font-sans">pts</span>
            </p>
            <p className="text-[11px] text-inkMuted mt-1">Target 24–72h review window</p>
          </div>
          <div className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-2">
            <p className="text-xs text-inkMuted">Daily cap</p>
            <p className="font-semibold text-ink text-sm">
              {wallet.dailyEarned} / {wallet.dailyCap} pts
            </p>
            <div className="h-2 rounded-full bg-paper overflow-hidden">
              <div
                className="h-full bg-terracotta rounded-full"
                style={{
                  width: `${Math.min(100, (wallet.dailyEarned / Math.max(1, wallet.dailyCap)) * 100)}%`,
                }}
              />
            </div>
          </div>
          <div className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-2">
            <p className="text-xs text-inkMuted">Monthly cap</p>
            <p className="font-semibold text-ink text-sm">
              {wallet.monthlyEarned} / {wallet.monthlyCap} pts
            </p>
            <div className="h-2 rounded-full bg-paper overflow-hidden">
              <div
                className="h-full bg-sage rounded-full"
                style={{
                  width: `${Math.min(100, (wallet.monthlyEarned / Math.max(1, wallet.monthlyCap)) * 100)}%`,
                }}
              />
            </div>
          </div>
        </section>
      ) : (
        !authLoading && (
          <div className="bg-surface border border-stoneLine rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-serif text-lg font-semibold">Track your points wallet</p>
              <p className="text-xs text-inkMuted">
                Sign in to see pending/available points, caps, redeemed vouchers, and your immutable
                points statement.
              </p>
            </div>
            <Link
              href="/auth"
              className="px-5 py-2 rounded-full bg-terracotta text-white text-xs font-medium shrink-0"
            >
              Sign in
            </Link>
          </div>
        )
      )}

      {wallet && !wallet.ageVerified18Plus && (
        <p className="text-xs bg-amber-50 border border-amber-200 text-amber-950 rounded-xl px-4 py-3">
          Proposed 18+ eligibility applies to voucher redemption. Update your attestation in{' '}
          <Link href="/privacy" className="underline font-medium">
            Privacy & Account
          </Link>
          .
        </p>
      )}

      {/* Partner Voucher Catalog */}
      <section className="space-y-3">
        <h2 className="font-serif text-xl font-semibold flex items-center gap-2">
          <Gift className="w-5 h-5 text-terracotta" />
          Partner voucher catalog ({offers.length})
        </h2>
        {loading ? (
          <div className="h-40 rounded-2xl bg-surface border border-stoneLine animate-pulse" />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {offers.map((offer) => {
              const canAfford = Boolean(wallet && wallet.availableBalance >= offer.costPoints);
              return (
                <article
                  key={offer.id}
                  className="bg-surface border border-stoneLine rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-paper border border-stoneLine text-inkMuted">
                        {offer.fundingSource === 'merchant_funded' ? 'Partner funded' : 'Pilot subsidy'}
                      </span>
                      <span className="text-inkMuted">{offer.inventoryRemaining} left</span>
                    </div>
                    <h3 className="font-serif text-lg font-semibold text-ink">{offer.title}</h3>
                    {offer.placeName && (
                      <p className="text-xs font-medium text-terracotta">{offer.placeName}</p>
                    )}
                    <p className="text-xs text-inkMuted leading-relaxed">{offer.description}</p>
                    <p className="text-[11px] text-inkMuted bg-paper rounded-lg p-2 border border-stoneLine/70">
                      <strong>Terms:</strong> {offer.terms}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-stoneLine flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{offer.costPoints} pts</p>
                      <p className="text-[11px] text-inkMuted">
                        Expires {new Date(offer.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        !user ||
                        !canAfford ||
                        Boolean(wallet?.redemptionsPaused) ||
                        redeemingId === offer.id
                      }
                      onClick={() => void redeem(offer)}
                      className="px-4 py-2 rounded-full bg-ink text-paper text-xs font-medium hover:opacity-90 disabled:opacity-35"
                    >
                      {redeemingId === offer.id ? 'Redeeming...' : 'Redeem'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Redemptions & Ledger */}
      {wallet && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
            <h2 className="font-serif text-lg font-semibold flex items-center gap-1.5">
              <Ticket className="w-4 h-4 text-sage" />
              My vouchers ({wallet.redemptions.length})
            </h2>
            {wallet.redemptions.length === 0 ? (
              <p className="text-inkMuted">No vouchers redeemed yet.</p>
            ) : (
              wallet.redemptions.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-paper border border-stoneLine space-y-1"
                >
                  <div className="flex justify-between">
                    <span className="font-medium text-ink">{r.offerTitle}</span>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-stoneLine text-[10px]">
                      {r.status}
                    </span>
                  </div>
                  {r.voucherCode && (
                    <p className="font-mono text-xs text-sage font-semibold select-all">
                      {r.voucherCode}
                    </p>
                  )}
                  <p className="text-[11px] text-inkMuted">
                    {r.costPoints} pts · Expires {new Date(r.expiresAt).toLocaleDateString()}
                  </p>
                </div>
              ))
            )}
          </section>

          <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
            <h2 className="font-serif text-lg font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-ochre" />
              Immutable points ledger
            </h2>
            {wallet.ledger.length === 0 ? (
              <p className="text-inkMuted">
                Earn 20 pts (+5 pts with an approved photo) for each verified honest review.
              </p>
            ) : (
              <div className="divide-y divide-stoneLine/70 max-h-80 overflow-y-auto">
                {wallet.ledger.map((l) => (
                  <div key={l.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-ink">{l.eventType}</p>
                      <p className="text-[11px] text-inkMuted">
                        {l.state} · {l.createdAt.slice(0, 10)}
                        {l.note ? ` · ${l.note}` : ''}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-semibold ${
                        l.amount > 0 ? 'text-sage' : 'text-terracotta'
                      }`}
                    >
                      {l.amount > 0 ? `+${l.amount}` : l.amount}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
