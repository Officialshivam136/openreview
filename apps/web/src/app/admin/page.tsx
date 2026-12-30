'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  GitMerge,
  Plus,
  ShieldAlert,
  History,
  Scale,
  Trash2,
  Wallet,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  PLACE_CATEGORIES,
  PRICE_BAND_LABELS,
  type DuplicateCandidateGroup,
  type PaginatedResult,
  type PlaceCategory,
  type PlaceSummary,
  type ProgramControls,
} from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';

interface AuditEventRow {
  id: string;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  target_type: string;
  target_id: string;
  reason: string | null;
  created_at: string;
}

interface ModerationQueue {
  counts: {
    reports: number;
    pendingReviews: number;
    pendingVisits: number;
    pendingMedia: number;
    openAppeals: number;
  };
  reports: Array<{
    id: string;
    target_type: string;
    target_id: string;
    reason_code: string;
    details: string | null;
    priority: string;
    sla_due_at: string;
    reporter_name: string;
  }>;
  pendingReviews: Array<{
    id: string;
    place_name: string;
    author_name: string;
    stars: number;
    text: string;
    risk_flags: string[];
  }>;
  pendingVisits: Array<{
    id: string;
    place_name: string;
    user_name: string;
    risk_band: string;
    failure_reason: string | null;
    distance_meters: number | null;
  }>;
  pendingMedia: Array<{
    id: string;
    place_name: string;
    mime_type: string;
    duplicate_warning: boolean;
  }>;
  openAppeals: Array<{
    id: string;
    target_type: string;
    target_id: string;
    explanation: string;
    appellant_name: string;
  }>;
}

interface ReconciliationReport {
  balanced: boolean;
  discrepancies: string[];
  ledger: {
    totalPoints: number;
    pendingPoints: number;
    availablePoints: number;
    issuedRewardPoints: number;
    reversedPoints: number;
    redemptionDebits: number;
    redemptionRefunds: number;
  };
  unitEconomics: {
    pointValueInr: number;
    globalBudgetMaxPoints: number;
    globalBudgetAllocatedPoints: number;
    faceValueExposureInr: number;
    estimatedCostAt40PctRedemptionInr: number;
    estimatedCostAt100PctRedemptionInr: number;
  };
  starRatingParity: Array<{
    stars: number;
    review_count: number;
    rewarded_count: number;
    avg_points: string;
  }>;
}

interface AdminClaimRow {
  id: string;
  place_name: string;
  merchant_email: string;
  business_name: string;
  evidence_note: string;
  status: string;
}

interface FraudAlertRow {
  id: string;
  alert_type: string;
  severity: string;
  status: string;
  summary: string;
  place_name: string | null;
  user_name: string | null;
}

interface PilotScorecard {
  weeklyApprovedVerifiedReviews: number;
  targetWeeklyVerifiedReviews: number;
  activationRatePct: number;
  targetActivationRatePct: number;
  fraudReversalRatePct: number;
  targetFraudRatePctMax: number;
  openFraudAlerts: number;
  openReports: number;
  resolvedReports: number;
  redemptions: { issued: number; redeemed: number; refunded: number };
}

export default function AdminPage() {
  const { user, authLoading } = useApp();
  const [tab, setTab] = useState<'moderation' | 'ops' | 'places' | 'duplicates' | 'audit'>(
    'moderation',
  );
  const [places, setPlaces] = useState<PaginatedResult<PlaceSummary> | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateCandidateGroup[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEventRow[]>([]);
  const [queue, setQueue] = useState<ModerationQueue | null>(null);
  const [controls, setControls] = useState<ProgramControls | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationReport | null>(null);
  const [claims, setClaims] = useState<AdminClaimRow[]>([]);
  const [alerts, setAlerts] = useState<FraudAlertRow[]>([]);
  const [scorecard, setScorecard] = useState<PilotScorecard | null>(null);
  const [receipts, setReceipts] = useState<
    Array<{
      id: string;
      place_name: string;
      user_name: string;
      receipt_date: string;
      status: string;
    }>
  >([]);

  const [decisionReason, setDecisionReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newPlace, setNewPlace] = useState({
    name: '',
    category: 'cafe' as PlaceCategory,
    locality: 'Indiranagar',
    city: 'Bengaluru',
    address: '',
    lat: '12.9719',
    lng: '77.6412',
    priceBand: '2',
    openingHoursSummary: '9:00 AM – 9:00 PM',
  });

  const isStaff = user?.role === 'admin' || user?.role === 'moderator';

  const loadData = useCallback(async () => {
    if (!isStaff) return;
    setError(null);
    try {
      if (tab === 'moderation') {
        const [res, recProofs] = await Promise.all([
          apiFetch<ModerationQueue>('/admin/moderation/queue', { auth: true }),
          apiFetch<
            Array<{
              id: string;
              place_name: string;
              user_name: string;
              receipt_date: string;
              status: string;
            }>
          >('/admin/proofs/receipts', { auth: true }),
        ]);
        setQueue(res);
        setReceipts(recProofs);
      } else if (tab === 'ops') {
        const [ctrl, cl, al, sc] = await Promise.all([
          apiFetch<ProgramControls>('/admin/rewards/controls', { auth: true }),
          apiFetch<AdminClaimRow[]>('/admin/claims', { auth: true }),
          apiFetch<FraudAlertRow[]>('/admin/fraud-alerts', { auth: true }),
          apiFetch<PilotScorecard>('/admin/analytics/summary', { auth: true }),
        ]);
        setControls(ctrl);
        setClaims(cl);
        setAlerts(al);
        setScorecard(sc);
        if (user?.role === 'admin') {
          const rec = await apiFetch<ReconciliationReport>('/admin/rewards/reconciliation', {
            auth: true,
          });
          setReconciliation(rec);
        }
      } else if (tab === 'places') {
        const res = await apiFetch<PaginatedResult<PlaceSummary>>('/admin/places?limit=100', {
          auth: true,
        });
        setPlaces(res);
      } else if (tab === 'duplicates') {
        const res = await apiFetch<DuplicateCandidateGroup[]>('/admin/places/duplicates', {
          auth: true,
        });
        setDuplicates(res);
      } else if (tab === 'audit' && user?.role === 'admin') {
        const res = await apiFetch<PaginatedResult<AuditEventRow>>('/admin/audit-events?limit=50', {
          auth: true,
        });
        setAuditEvents(res.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    }
  }, [isStaff, tab, user?.role]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (authLoading) {
    return <div className="h-48 rounded-2xl bg-surface border border-stoneLine animate-pulse" />;
  }

  if (!isStaff) {
    return (
      <div className="max-w-lg mx-auto bg-surface border border-stoneLine rounded-2xl p-8 text-center space-y-4">
        <ShieldAlert className="w-8 h-8 text-terracotta mx-auto" />
        <h1 className="font-serif text-2xl font-semibold">Admin access required</h1>
        <p className="text-sm text-inkMuted">
          Sign in with an admin or moderator account to review queues, manage budgets, merge
          duplicates, and inspect audit logs.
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

  async function decideModeration(
    targetType: 'review' | 'visit' | 'media' | 'report' | 'appeal',
    targetId: string,
    decision: string,
  ) {
    const reason = decisionReason.trim() || `Moderator action: ${decision} (${targetType})`;
    setMessage(null);
    setError(null);
    try {
      await apiFetch(`/admin/moderation/${targetId}/decision`, {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ targetType, decision, reason }),
      });
      setDecisionReason('');
      setMessage(`Recorded decision "${decision}" on ${targetType}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
    }
  }

  async function togglePause(field: 'rewardsPaused' | 'redemptionsPaused', next: boolean) {
    setMessage(null);
    setError(null);
    try {
      const updated = await apiFetch<ProgramControls>('/admin/rewards/controls', {
        method: 'PATCH',
        auth: true,
        body: JSON.stringify({ [field]: next }),
      });
      setControls(updated);
      setMessage(`Updated ${field} to ${next}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update control.');
    }
  }

  async function settleNow() {
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ settledCount: number; settledPoints: number }>(
        '/admin/rewards/settle',
        { method: 'POST', auth: true },
      );
      setMessage(`Settled ${res.settledCount} pending entries (${res.settledPoints} pts).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settlement failed.');
    }
  }

  async function decideClaim(id: string, decision: 'approve' | 'reject') {
    setMessage(null);
    setError(null);
    try {
      await apiFetch(`/admin/claims/${id}/decision`, {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ decision, reason: `Admin claim review: ${decision}` }),
      });
      setMessage(`Claim ${decision}d.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Claim decision failed.');
    }
  }

  async function resolveAlert(id: string, status: 'dismissed' | 'actioned') {
    setMessage(null);
    setError(null);
    try {
      await apiFetch(`/admin/fraud-alerts/${id}/resolve`, {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ status, resolutionNote: `Marked ${status} from Admin Ops queue.` }),
      });
      setMessage(`Alert marked ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve alert.');
    }
  }

  async function purgeExpiredProofs() {
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ purgedCount: number }>('/admin/moderation/purge-expired-proofs', {
        method: 'POST',
        auth: true,
      });
      setMessage(`Purged ${res.purgedCount} expired raw location proof record(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purge failed.');
    }
  }

  async function handleCreatePlace(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiFetch('/admin/places', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          name: newPlace.name,
          category: newPlace.category,
          locality: newPlace.locality,
          city: newPlace.city,
          address: newPlace.address,
          lat: Number(newPlace.lat),
          lng: Number(newPlace.lng),
          priceBand: Number(newPlace.priceBand),
          openingHoursSummary: newPlace.openingHoursSummary || undefined,
          tags: [],
        }),
      });
      setNewPlace({ ...newPlace, name: '', address: '' });
      setMessage('Venue added to catalog and recorded in audit trail.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create place.');
    }
  }

  async function handleMerge(primaryId: string, duplicateId: string) {
    setMessage(null);
    setError(null);
    try {
      await apiFetch('/admin/places/merge', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          primaryPlaceId: primaryId,
          duplicatePlaceId: duplicateId,
          reason: 'Merged via Admin duplicate review queue.',
        }),
      });
      setMessage('Merged duplicate venue into canonical listing.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Merge failed.');
    }
  }

  const totalQueue = queue
    ? queue.counts.reports +
      queue.counts.pendingReviews +
      queue.counts.pendingVisits +
      queue.counts.pendingMedia +
      queue.counts.openAppeals
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-ink">Admin & Moderation Console</h1>
          <p className="text-sm text-inkMuted">
            Moderation queues, rewards reconciliation, budget switches, claims, fraud alerts & audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-surface border border-stoneLine">
          <button
            type="button"
            onClick={() => setTab('moderation')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${
              tab === 'moderation' ? 'bg-ink text-paper' : 'text-inkMuted'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            Moderation {totalQueue > 0 ? `(${totalQueue})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('ops')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${
              tab === 'ops' ? 'bg-ink text-paper' : 'text-inkMuted'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            Rewards & Ops
          </button>
          <button
            type="button"
            onClick={() => setTab('places')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium ${
              tab === 'places' ? 'bg-ink text-paper' : 'text-inkMuted'
            }`}
          >
            Places
          </button>
          <button
            type="button"
            onClick={() => setTab('duplicates')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${
              tab === 'duplicates' ? 'bg-ink text-paper' : 'text-inkMuted'
            }`}
          >
            <GitMerge className="w-3.5 h-3.5" />
            Duplicates
          </button>
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${
                tab === 'audit' ? 'bg-ink text-paper' : 'text-inkMuted'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Audit log
            </button>
          )}
        </div>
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

      {tab === 'ops' && (
        <div className="space-y-5 text-xs">
          {/* Pilot Scorecard */}
          {scorecard && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-surface border border-stoneLine rounded-2xl p-4">
                <p className="text-inkMuted">Weekly verified reviews</p>
                <p className="font-serif text-2xl font-semibold text-ink mt-1">
                  {scorecard.weeklyApprovedVerifiedReviews}
                  <span className="text-xs font-sans text-inkMuted">
                    {' '}
                    / {scorecard.targetWeeklyVerifiedReviews}
                  </span>
                </p>
              </div>
              <div className="bg-surface border border-stoneLine rounded-2xl p-4">
                <p className="text-inkMuted">Activation rate</p>
                <p className="font-serif text-2xl font-semibold text-ink mt-1">
                  {scorecard.activationRatePct}%
                  <span className="text-xs font-sans text-inkMuted">
                    {' '}
                    (target ≥ {scorecard.targetActivationRatePct}%)
                  </span>
                </p>
              </div>
              <div className="bg-surface border border-stoneLine rounded-2xl p-4">
                <p className="text-inkMuted">Fraud reversal rate</p>
                <p className="font-serif text-2xl font-semibold text-ink mt-1">
                  {scorecard.fraudReversalRatePct}%
                  <span className="text-xs font-sans text-inkMuted">
                    {' '}
                    (target &lt; {scorecard.targetFraudRatePctMax}%)
                  </span>
                </p>
              </div>
              <div className="bg-surface border border-stoneLine rounded-2xl p-4">
                <p className="text-inkMuted">Open fraud alerts</p>
                <p className="font-serif text-2xl font-semibold text-terracotta mt-1">
                  {scorecard.openFraudAlerts}
                </p>
              </div>
            </div>
          )}

          {/* Budget Controls & Pause Switches */}
          {controls && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-lg font-semibold">Budget & pause switches</h2>
                  <p className="text-inkMuted">
                    Global budget: {controls.globalBudgetAllocatedPoints} /{' '}
                    {controls.globalBudgetMaxPoints} pts · {controls.pointsVerifiedReview} pts/review
                    (+{controls.pointsPhotoBonus} photo) · caps {controls.dailyCapPoints}/day,{' '}
                    {controls.monthlyCapPoints}/mo
                  </p>
                </div>
                {user.role === 'admin' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void togglePause('rewardsPaused', !controls.rewardsPaused)}
                      className={`px-3.5 py-1.5 rounded-full border font-medium ${
                        controls.rewardsPaused
                          ? 'bg-red-700 text-white border-red-700'
                          : 'border-stoneLine hover:bg-paper'
                      }`}
                    >
                      {controls.rewardsPaused ? 'Resume earning' : 'Pause earning'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void togglePause('redemptionsPaused', !controls.redemptionsPaused)
                      }
                      className={`px-3.5 py-1.5 rounded-full border font-medium ${
                        controls.redemptionsPaused
                          ? 'bg-red-700 text-white border-red-700'
                          : 'border-stoneLine hover:bg-paper'
                      }`}
                    >
                      {controls.redemptionsPaused ? 'Resume redemptions' : 'Pause redemptions'}
                    </button>
                    <button
                      type="button"
                      onClick={settleNow}
                      className="px-3.5 py-1.5 rounded-full bg-sage text-white font-medium"
                    >
                      Run settlement worker
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Reconciliation */}
          {reconciliation && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                  {reconciliation.balanced ? (
                    <CheckCircle2 className="w-5 h-5 text-sage" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-red-700" />
                  )}
                  Ledger reconciliation: {reconciliation.balanced ? 'Balanced' : 'Discrepancy'}
                </h2>
                <span className="text-inkMuted">
                  Face value: ₹{reconciliation.unitEconomics.faceValueExposureInr} (40% redemp: ₹
                  {reconciliation.unitEconomics.estimatedCostAt40PctRedemptionInr})
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-inkMuted">
                <span>Total ledger: <strong className="text-ink">{reconciliation.ledger.totalPoints}</strong></span>
                <span>Pending: <strong className="text-ink">{reconciliation.ledger.pendingPoints}</strong></span>
                <span>Available: <strong className="text-ink">{reconciliation.ledger.availablePoints}</strong></span>
                <span>Refunds: <strong className="text-ink">{reconciliation.ledger.redemptionRefunds}</strong></span>
              </div>
            </section>
          )}

          {/* Venue Claims */}
          <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3">
            <h2 className="font-serif text-lg font-semibold">Venue ownership claims ({claims.length})</h2>
            {claims.length === 0 ? (
              <p className="text-inkMuted">No venue claims yet.</p>
            ) : (
              claims.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-paper border border-stoneLine flex flex-wrap justify-between gap-3"
                >
                  <div>
                    <p className="font-medium text-ink">
                      {c.place_name} — {c.business_name} ({c.status})
                    </p>
                    <p className="text-inkMuted">
                      {c.merchant_email} · {c.evidence_note}
                    </p>
                  </div>
                  {user.role === 'admin' && c.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void decideClaim(c.id, 'approve')}
                        className="px-3 py-1 rounded-full bg-sage text-white font-medium"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void decideClaim(c.id, 'reject')}
                        className="px-3 py-1 rounded-full border border-stoneLine"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>

          {/* Fraud Alerts */}
          <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3">
            <h2 className="font-serif text-lg font-semibold">Fraud & anomaly alerts ({alerts.length})</h2>
            {alerts.length === 0 ? (
              <p className="text-inkMuted">No fraud alerts logged.</p>
            ) : (
              alerts.map((a) => (
                <div
                  key={a.id}
                  className="p-3 rounded-xl bg-paper border border-stoneLine flex flex-wrap justify-between gap-3"
                >
                  <div>
                    <p className="font-medium text-ink">
                      [{a.severity.toUpperCase()}] {a.alert_type} ({a.status})
                    </p>
                    <p className="text-inkMuted">{a.summary}</p>
                  </div>
                  {user.role === 'admin' && a.status === 'open' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void resolveAlert(a.id, 'actioned')}
                        className="px-3 py-1 rounded-full bg-terracotta text-white font-medium"
                      >
                        Mark actioned
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolveAlert(a.id, 'dismissed')}
                        className="px-3 py-1 rounded-full border border-stoneLine"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {tab === 'moderation' && queue && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-surface border border-stoneLine rounded-2xl p-4">
            <input
              type="text"
              value={decisionReason}
              onChange={(e) => setDecisionReason(e.target.value)}
              placeholder="Reason for next moderation decision (recorded in audit trail)..."
              className="flex-1 h-9 px-3 rounded-lg border border-stoneLine bg-paper text-xs"
            />
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={purgeExpiredProofs}
                className="h-9 px-4 rounded-full border border-stoneLine text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-paper"
              >
                <Trash2 className="w-3.5 h-3.5 text-terracotta" />
                Purge expired raw proofs
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center text-xs">
            {[
              ['Reports', queue.counts.reports],
              ['Pending reviews', queue.counts.pendingReviews],
              ['Pending visits', queue.counts.pendingVisits],
              ['Pending photos', queue.counts.pendingMedia],
              ['Open appeals', queue.counts.openAppeals],
            ].map(([label, count]) => (
              <div key={String(label)} className="bg-surface border border-stoneLine rounded-xl p-3">
                <p className="font-serif text-2xl font-semibold text-ink">{count}</p>
                <p className="text-inkMuted">{label}</p>
              </div>
            ))}
          </div>

          {queue.reports.length > 0 && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
              <h2 className="font-serif text-lg font-semibold">Open reports</h2>
              {queue.reports.map((rep) => (
                <div
                  key={rep.id}
                  className="p-3 rounded-xl bg-paper border border-stoneLine flex flex-wrap justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="font-medium text-ink">
                      <span className={rep.priority === 'urgent' ? 'text-red-700 font-bold' : ''}>
                        [{rep.priority.toUpperCase()}]
                      </span>{' '}
                      {rep.target_type} · {rep.reason_code}
                    </p>
                    <p className="text-inkMuted">
                      {rep.details ?? 'No extra details'} · SLA{' '}
                      {new Date(rep.sla_due_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void decideModeration('report', rep.id, 'action_taken')}
                      className="px-3 py-1 rounded-full bg-terracotta text-white font-medium"
                    >
                      Action taken
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideModeration('report', rep.id, 'dismiss')}
                      className="px-3 py-1 rounded-full border border-stoneLine"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {queue.pendingReviews.length > 0 && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
              <h2 className="font-serif text-lg font-semibold">Reviews awaiting check</h2>
              {queue.pendingReviews.map((rev) => (
                <div key={rev.id} className="p-3 rounded-xl bg-paper border border-stoneLine space-y-2">
                  <div className="flex justify-between">
                    <span className="font-medium text-ink">
                      {rev.place_name} · {rev.stars}★ by {rev.author_name}
                    </span>
                    <span className="text-terracotta">{rev.risk_flags.join(', ')}</span>
                  </div>
                  <p className="text-inkMuted">{rev.text}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void decideModeration('review', rev.id, 'approve')}
                      className="px-3 py-1 rounded-full bg-sage text-white font-medium"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideModeration('review', rev.id, 'hide')}
                      className="px-3 py-1 rounded-full border border-stoneLine"
                    >
                      Hide
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideModeration('review', rev.id, 'remove')}
                      className="px-3 py-1 rounded-full bg-red-700 text-white font-medium"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {queue.pendingVisits.length > 0 && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
              <h2 className="font-serif text-lg font-semibold">Visits needing manual review</h2>
              {queue.pendingVisits.map((v) => (
                <div
                  key={v.id}
                  className="p-3 rounded-xl bg-paper border border-stoneLine flex flex-wrap justify-between gap-3"
                >
                  <div>
                    <p className="font-medium text-ink">
                      {v.place_name} · {v.user_name}
                    </p>
                    <p className="text-inkMuted">
                      Risk: {v.risk_band} · Reason: {v.failure_reason ?? 'n/a'} · Distance:{' '}
                      {v.distance_meters ?? '?'} m
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void decideModeration('visit', v.id, 'verify')}
                      className="px-3 py-1 rounded-full bg-sage text-white font-medium"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideModeration('visit', v.id, 'reject')}
                      className="px-3 py-1 rounded-full border border-stoneLine"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {queue.openAppeals.length > 0 && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
              <h2 className="font-serif text-lg font-semibold">Open contributor appeals</h2>
              {queue.openAppeals.map((a) => (
                <div
                  key={a.id}
                  className="p-3 rounded-xl bg-paper border border-stoneLine flex flex-wrap justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="font-medium text-ink">
                      {a.target_type} appeal by {a.appellant_name}
                    </p>
                    <p className="text-inkMuted">{a.explanation}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void decideModeration('appeal', a.id, 'overturn')}
                      className="px-3 py-1 rounded-full bg-sage text-white font-medium"
                    >
                      Overturn & restore
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideModeration('appeal', a.id, 'uphold')}
                      className="px-3 py-1 rounded-full border border-stoneLine"
                    >
                      Uphold
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {receipts.filter((r) => r.status === 'pending_review').length > 0 && (
            <section className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-3 text-xs">
              <h2 className="font-serif text-lg font-semibold">Redacted receipt proofs (P1)</h2>
              {receipts
                .filter((r) => r.status === 'pending_review')
                .map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3 rounded-xl bg-paper border border-stoneLine flex flex-wrap justify-between gap-3"
                  >
                    <span>
                      {rec.place_name} · {rec.user_name} · Date {rec.receipt_date}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/admin/proofs/receipts/${rec.id}/decision`, {
                            method: 'POST',
                            auth: true,
                            body: JSON.stringify({
                              decision: 'approve',
                              reason: decisionReason.trim() || 'Receipt reference verified.',
                            }),
                          });
                          setMessage('Receipt proof approved and linked visit verified.');
                          await loadData();
                        }}
                        className="px-3 py-1 rounded-full bg-sage text-white font-medium"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/admin/proofs/receipts/${rec.id}/decision`, {
                            method: 'POST',
                            auth: true,
                            body: JSON.stringify({
                              decision: 'reject',
                              reason: decisionReason.trim() || 'Receipt could not be verified.',
                            }),
                          });
                          setMessage('Receipt proof rejected.');
                          await loadData();
                        }}
                        className="px-3 py-1 rounded-full border border-stoneLine"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
            </section>
          )}

          {totalQueue === 0 && (
            <div className="bg-surface border border-stoneLine rounded-2xl p-8 text-center text-sm text-inkMuted">
              All moderation queues are clear.
            </div>
          )}
        </div>
      )}

      {tab === 'places' && (
        <div className="space-y-6">
          {user.role === 'admin' && (
            <form
              onSubmit={handleCreatePlace}
              className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4"
            >
              <h2 className="font-serif text-lg font-semibold flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-terracotta" />
                Add new venue
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <input
                  required
                  placeholder="Venue name"
                  value={newPlace.name}
                  onChange={(e) => setNewPlace({ ...newPlace, name: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper"
                />
                <select
                  value={newPlace.category}
                  onChange={(e) =>
                    setNewPlace({ ...newPlace, category: e.target.value as PlaceCategory })
                  }
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper"
                >
                  {PLACE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Locality"
                  value={newPlace.locality}
                  onChange={(e) => setNewPlace({ ...newPlace, locality: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper"
                />
                <select
                  value={newPlace.priceBand}
                  onChange={(e) => setNewPlace({ ...newPlace, priceBand: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper"
                >
                  <option value="1">₹</option>
                  <option value="2">₹₹</option>
                  <option value="3">₹₹₹</option>
                  <option value="4">₹₹₹₹</option>
                </select>
                <input
                  required
                  placeholder="Full address"
                  value={newPlace.address}
                  onChange={(e) => setNewPlace({ ...newPlace, address: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper sm:col-span-2"
                />
                <input
                  required
                  type="number"
                  step="any"
                  placeholder="Latitude"
                  value={newPlace.lat}
                  onChange={(e) => setNewPlace({ ...newPlace, lat: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper"
                />
                <input
                  required
                  type="number"
                  step="any"
                  placeholder="Longitude"
                  value={newPlace.lng}
                  onChange={(e) => setNewPlace({ ...newPlace, lng: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-stoneLine bg-paper"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-terracotta text-white text-xs font-medium hover:bg-terracottaDark"
              >
                Create venue
              </button>
            </form>
          )}

          <div className="bg-surface border border-stoneLine rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-paper border-b border-stoneLine text-inkMuted">
                <tr>
                  <th className="py-3 px-4 font-medium">Venue</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Locality</th>
                  <th className="py-3 px-4 font-medium">Price</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Reviews</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stoneLine/70">
                {(places?.items ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-paper/50">
                    <td className="py-2.5 px-4 font-medium text-ink">
                      <Link href={`/places/${p.slug}`} className="hover:text-terracotta">
                        {p.name}
                      </Link>
                    </td>
                    <td className="py-2.5 px-4 text-inkMuted">{p.category}</td>
                    <td className="py-2.5 px-4 text-inkMuted">{p.locality}</td>
                    <td className="py-2.5 px-4 text-inkMuted">{PRICE_BAND_LABELS[p.priceBand]}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          p.status === 'active'
                            ? 'bg-sageSoft text-sage'
                            : 'bg-paper text-inkMuted border border-stoneLine'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-inkMuted">
                      {p.reviewCount} ({p.verifiedReviewCount} verified)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'duplicates' && (
        <div className="space-y-4">
          {duplicates.length === 0 ? (
            <div className="bg-surface border border-stoneLine rounded-2xl p-8 text-center text-sm text-inkMuted">
              No near-duplicate candidates found within 150 m.
            </div>
          ) : (
            duplicates.map((pair) => (
              <div
                key={`${pair.primaryPlace.id}-${pair.duplicatePlace.id}`}
                className="bg-surface border border-stoneLine rounded-2xl p-5 space-y-4"
              >
                <div className="text-xs text-inkMuted">
                  Distance: <strong className="text-ink">{pair.distanceMeters} m</strong> · Name
                  similarity:{' '}
                  <strong className="text-ink">{Math.round(pair.nameSimilarity * 100)}%</strong>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl border border-stoneLine bg-paper space-y-1">
                    <p className="font-semibold text-ink">{pair.primaryPlace.name}</p>
                    <p className="text-inkMuted">{pair.primaryPlace.address}</p>
                  </div>
                  <div className="p-4 rounded-xl border border-stoneLine bg-paper space-y-1">
                    <p className="font-semibold text-ink">{pair.duplicatePlace.name}</p>
                    <p className="text-inkMuted">{pair.duplicatePlace.address}</p>
                  </div>
                </div>
                {user.role === 'admin' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleMerge(pair.primaryPlace.id, pair.duplicatePlace.id)}
                      className="px-4 py-1.5 rounded-full bg-terracotta text-white text-xs font-medium"
                    >
                      Keep &ldquo;{pair.primaryPlace.name}&rdquo;
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleMerge(pair.duplicatePlace.id, pair.primaryPlace.id)}
                      className="px-4 py-1.5 rounded-full border border-stoneLine text-xs font-medium hover:bg-paper"
                    >
                      Keep &ldquo;{pair.duplicatePlace.name}&rdquo;
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-surface border border-stoneLine rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-paper border-b border-stoneLine text-inkMuted">
              <tr>
                <th className="py-3 px-4 font-medium">Time</th>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Target</th>
                <th className="py-3 px-4 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stoneLine/70">
              {auditEvents.map((e) => (
                <tr key={e.id}>
                  <td className="py-2.5 px-4 text-inkMuted whitespace-nowrap">
                    {new Date(e.created_at).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-ink">{e.action}</td>
                  <td className="py-2.5 px-4 text-inkMuted">
                    {e.actor_email ?? 'system'} ({e.actor_role ?? 'n/a'})
                  </td>
                  <td className="py-2.5 px-4 text-inkMuted">
                    {e.target_type}:{e.target_id.slice(0, 8)}
                  </td>
                  <td className="py-2.5 px-4 text-inkMuted">{e.reason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
