'use client';

import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { REPORT_REASON_CODES, type ReportReasonCode, type ReportTargetType } from '@openreview/shared';
import { apiFetch } from '@/lib/api';

interface ReportModalProps {
  targetType: ReportTargetType;
  targetId: string;
  label: string;
  onClose: () => void;
  onSubmitted: () => void;
}

const REASON_LABELS: Record<ReportReasonCode, string> = {
  harassment: 'Harassment or abuse',
  doxxing: 'Personal info / doxxing',
  spam: 'Spam or promotion',
  fabricated: 'Suspected fabricated review',
  threats: 'Threats or safety risk',
  privacy_violation: 'Privacy violation (face/receipt)',
  conflict_undisclosed: 'Undisclosed conflict / free item',
  inappropriate_photo: 'Inappropriate photo',
  other: 'Other issue',
};

export function ReportModal({ targetType, targetId, label, onClose, onSubmitted }: ReportModalProps) {
  const [reasonCode, setReasonCode] = useState<ReportReasonCode>('spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/reports', {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          targetType,
          targetId,
          reasonCode,
          details: details.trim() || undefined,
        }),
      });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface border border-stoneLine rounded-2xl p-6 space-y-4 shadow-lg">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-semibold flex items-center gap-1.5">
              <Flag className="w-4 h-4 text-terracotta" />
              Report {label}
            </h3>
            <p className="text-xs text-inkMuted mt-0.5">
              Harassment, doxxing, threats, and privacy violations are prioritized urgently.
              Standard reports target review within 48 hours.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="p-1 text-inkMuted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <p className="text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg p-2.5">
            {error}
          </p>
        )}

        <form onSubmit={submit} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="report-reason" className="font-medium text-ink">
              Reason
            </label>
            <select
              id="report-reason"
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value as ReportReasonCode)}
              className="w-full h-9 px-3 rounded-lg border border-stoneLine bg-paper"
            >
              {REPORT_REASON_CODES.map((code) => (
                <option key={code} value={code}>
                  {REASON_LABELS[code]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="report-details" className="font-medium text-ink">
              Details (optional)
            </label>
            <textarea
              id="report-details"
              rows={3}
              maxLength={1000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Share context so moderators can evaluate fairly..."
              className="w-full p-2.5 rounded-lg border border-stoneLine bg-paper"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-stoneLine text-ink font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-full bg-terracotta text-white font-medium disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
