'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  KeyRound,
  ShieldCheck,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import type {
  ConsentRecord,
  ConsentType,
  DeletionRequestSummary,
} from '@openreview/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/app-context';

interface PrivacyOverview {
  current: Record<string, ConsentRecord>;
  history: ConsentRecord[];
  deletionRequest: DeletionRequestSummary | null;
  retentionPolicy: {
    rawLocationProofHours: number;
    accountDeletionGraceDays: number;
    exactCoordinatesPublic: false;
  };
}

const EDITABLE_CONSENTS: Array<{
  type: ConsentType;
  label: string;
  description: string;
}> = [
  {
    type: 'location_verification',
    label: 'Foreground visit location checks',
    description:
      'Allow one-time location checks only when you actively verify a visit. Declining never blocks browsing or unverified reviews.',
  },
  {
    type: 'marketing_updates',
    label: 'Opt-in updates & rewards notices',
    description: 'Receive optional notifications about voucher availability and pilot updates.',
  },
  {
    type: 'personalization',
    label: 'Opt-in venue recommendations',
    description:
      'Use only your saved and reviewed categories/localities to suggest places — never precise coordinates.',
  },
  {
    type: 'age_18_plus',
    label: '18+ reward eligibility attestation',
    description: 'Proposed minimum age for redeeming partner vouchers pending final policy review.',
  },
];

export default function PrivacyPage() {
  const { user, authLoading, refreshUser, setLocale } = useApp();
  const [data, setData] = useState<PrivacyOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [mfaSecret, setMfaSecret] = useState<{ secret: string; otpAuthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');

  const loadConsents = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const overview = await apiFetch<PrivacyOverview>('/privacy/consents', { auth: true });
      setData(overview);
      setDisplayName(user.displayName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load privacy settings.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadConsents();
  }, [loadConsents]);

  if (authLoading) {
    return <div className="h-48 rounded-2xl bg-surface border border-stoneLine animate-pulse" />;
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto bg-surface border border-stoneLine rounded-2xl p-8 text-center space-y-4">
        <ShieldCheck className="w-8 h-8 text-sage mx-auto" />
        <h1 className="font-serif text-2xl font-semibold">Privacy & Account controls</h1>
        <p className="text-sm text-inkMuted">
          Sign in to manage location permissions, view consent history, enable MFA, export your data,
          or request account deletion.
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

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await apiFetch<{ preferredLocale: 'en' | 'hi' }>('/auth/me', {
        method: 'PATCH',
        auth: true,
        body: JSON.stringify({ displayName }),
      });
      setLocale(updated.preferredLocale);
      await refreshUser();
      setStatusMsg('Profile updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  }

  async function toggleConsent(type: ConsentType, nextGranted: boolean) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch('/privacy/consents', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ consentType: type, granted: nextGranted }),
      });
      await loadConsents();
      await refreshUser();
      setStatusMsg(`Updated consent: ${type}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update consent.');
    }
  }

  async function handleExport() {
    setErrorMsg(null);
    try {
      const exported = await apiFetch<Record<string, unknown>>('/privacy/export', { auth: true });
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `openreview-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('Downloaded your data export.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    }
  }

  async function startMfaSetup() {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ secret: string; otpAuthUri: string }>('/auth/mfa/setup', {
        method: 'POST',
        auth: true,
      });
      setMfaSecret(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'MFA setup failed.');
    }
  }

  async function confirmMfa(enable: boolean) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/auth/mfa/${enable ? 'enable' : 'disable'}`, {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ totpCode: mfaCode }),
      });
      setMfaSecret(null);
      setMfaCode('');
      await refreshUser();
      setStatusMsg(enable ? 'Authenticator MFA enabled.' : 'Authenticator MFA disabled.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid authenticator code.');
    }
  }

  async function requestDeletion(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch('/privacy/deletion-requests', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ reason: deleteReason || undefined, confirmPhrase: deleteConfirm }),
      });
      setDeleteConfirm('');
      setDeleteReason('');
      await loadConsents();
      await refreshUser();
      setStatusMsg('Account deletion request scheduled. Active refresh sessions revoked.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not request deletion.');
    }
  }

  async function cancelDeletion() {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch('/privacy/deletion-requests/current', { method: 'DELETE', auth: true });
      await loadConsents();
      await refreshUser();
      setStatusMsg('Account deletion request cancelled.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel deletion.');
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-1">
        <h1 className="font-serif text-3xl font-semibold text-ink">Privacy & Account</h1>
        <p className="text-sm text-inkMuted">
          Signed in as <strong className="text-ink">{user.email}</strong> · Role:{' '}
          <span className="capitalize">{user.role}</span> · Status:{' '}
          <span className="font-medium text-ink">{user.status}</span>
        </p>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-sageSoft border border-sage/30 text-sage text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Profile */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold">Profile</h2>
        <form onSubmit={saveProfile} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            minLength={2}
            className="flex-1 h-10 px-3 rounded-lg border border-stoneLine bg-paper text-sm"
            aria-label="Display name"
          />
          <button
            type="submit"
            className="h-10 px-5 rounded-full bg-ink text-paper text-sm font-medium hover:opacity-90"
          >
            Save profile
          </button>
        </form>
      </section>

      {/* Consents */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl font-semibold">Consent controls</h2>
          {loading && <span className="text-xs text-inkMuted">Refreshing...</span>}
        </div>
        <div className="divide-y divide-stoneLine">
          {EDITABLE_CONSENTS.map((item) => {
            const current = data?.current[item.type]?.granted ?? false;
            return (
              <div key={item.type} className="py-4 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-ink">{item.label}</p>
                  <p className="text-xs text-inkMuted leading-relaxed">{item.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleConsent(item.type, !current)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium shrink-0 border transition-colors ${
                    current
                      ? 'bg-sageSoft border-sage/40 text-sage'
                      : 'bg-paper border-stoneLine text-inkMuted'
                  }`}
                >
                  {current ? 'Granted' : 'Off'}
                </button>
              </div>
            );
          })}
        </div>
        {data?.retentionPolicy && (
          <p className="text-[11px] text-inkMuted bg-paper rounded-lg p-3 border border-stoneLine">
            Retention schedule: raw location proof deleted after{' '}
            <strong>{data.retentionPolicy.rawLocationProofHours} hours</strong> · account deletion
            grace window: <strong>{data.retentionPolicy.accountDeletionGraceDays} days</strong> ·
            exact coordinates are never public.
          </p>
        )}
      </section>

      {/* MFA */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h2 className="font-serif text-xl font-semibold flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-terracotta" />
              Two-factor authentication (TOTP)
            </h2>
            <p className="text-xs text-inkMuted">
              Recommended for all users; strongly recommended for admin and moderator roles.
            </p>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
              user.mfaEnabled ? 'bg-sageSoft text-sage' : 'bg-paper text-inkMuted border border-stoneLine'
            }`}
          >
            {user.mfaEnabled ? 'Enabled' : 'Not enabled'}
          </span>
        </div>

        {!user.mfaEnabled && !mfaSecret && (
          <button
            type="button"
            onClick={startMfaSetup}
            className="px-4 py-2 rounded-full border border-stoneLine text-sm font-medium hover:bg-paper"
          >
            Set up authenticator app
          </button>
        )}

        {mfaSecret && (
          <div className="bg-paper border border-stoneLine rounded-xl p-4 space-y-3 text-xs">
            <p className="text-ink font-medium">Add this secret key to your authenticator app:</p>
            <code className="block p-2 rounded bg-surface border border-stoneLine font-mono text-sm tracking-wider select-all">
              {mfaSecret.secret}
            </code>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code"
                className="h-9 px-3 rounded-lg border border-stoneLine bg-surface font-mono"
              />
              <button
                type="button"
                onClick={() => void confirmMfa(true)}
                className="h-9 px-4 rounded-full bg-sage text-white font-medium"
              >
                Verify & Enable
              </button>
            </div>
          </div>
        )}

        {user.mfaEnabled && (
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit code to disable"
              className="h-9 px-3 rounded-lg border border-stoneLine bg-paper font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => void confirmMfa(false)}
              className="h-9 px-4 rounded-full border border-red-300 text-red-700 text-xs font-medium"
            >
              Disable MFA
            </button>
          </div>
        )}
      </section>

      {/* Data Export & Account Deletion */}
      <section className="bg-surface border border-stoneLine rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold">Your data</h2>
            <p className="text-xs text-inkMuted">
              Export your profile, consent history, and account requests as JSON.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-stoneLine text-sm font-medium hover:bg-paper"
          >
            <Download className="w-4 h-4" />
            Export JSON
          </button>
        </div>

        <div className="pt-4 border-t border-stoneLine space-y-3">
          <h3 className="text-sm font-semibold text-red-800 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            Request account deletion
          </h3>

          {data?.deletionRequest ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-2">
              <p className="font-medium text-amber-950">
                Deletion scheduled for{' '}
                {new Date(data.deletionRequest.scheduledPurgeAt).toLocaleDateString()}.
              </p>
              <button
                type="button"
                onClick={cancelDeletion}
                className="px-3.5 py-1.5 rounded-full bg-ink text-paper font-medium"
              >
                Cancel deletion request
              </button>
            </div>
          ) : (
            <form onSubmit={requestDeletion} className="space-y-3">
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="Optional reason"
                className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-paper text-xs"
              />
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder="Type DELETE MY ACCOUNT to confirm"
                  className="flex-1 h-9 px-3 rounded-lg border border-red-200 bg-paper text-xs font-mono"
                />
                <button
                  type="submit"
                  className="h-9 px-4 rounded-full bg-red-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Request deletion
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
