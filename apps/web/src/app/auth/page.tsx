'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, KeyRound, AlertCircle } from 'lucide-react';
import type { AuthTokenResponse } from '@openreview/shared';
import { apiFetch, ApiError } from '@/lib/api';
import { useApp } from '@/lib/app-context';

export default function AuthPage() {
  const router = useRouter();
  const { setSession, locale } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);

  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [confirmAge18Plus, setConfirmAge18Plus] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'login') {
        const res = await apiFetch<AuthTokenResponse>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            totpCode: totpCode.trim() || undefined,
          }),
        });
        setSession(res.accessToken, res.refreshToken, res.user);
        router.push('/');
      } else {
        const res = await apiFetch<AuthTokenResponse>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            displayName,
            preferredLocale: locale,
            acceptTerms,
            acceptPrivacy,
            confirmAge18Plus,
          }),
        });
        setSession(res.accessToken, res.refreshToken, res.user);
        router.push('/privacy');
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_REQUIRED') {
        setNeedsMfa(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-md mx-auto space-y-6">
      <div className="text-center space-y-2">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          {mode === 'login' ? 'Sign in to OpenReview' : 'Create your account'}
        </h1>
        <p className="text-sm text-inkMuted">
          Browse anytime as a guest. Sign in to manage consents, post reviews, and track rewards.
        </p>
      </div>

      <div className="bg-surface border border-stoneLine rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-paper border border-stoneLine">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 rounded-lg text-sm font-medium transition-colors ${
              mode === 'login' ? 'bg-ink text-paper' : 'text-inkMuted'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 rounded-lg text-sm font-medium transition-colors ${
              mode === 'register' ? 'bg-ink text-paper' : 'text-inkMuted'
            }`}
          >
            Create account
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1">
              <label htmlFor="displayName" className="text-xs font-medium text-ink">
                Display name
              </label>
              <input
                id="displayName"
                type="text"
                required
                minLength={2}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="How reviews will show your name"
                className="w-full h-10 px-3 rounded-lg border border-stoneLine bg-paper text-sm"
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="email" className="text-xs font-medium text-ink">
              Email address
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full h-10 px-3 rounded-lg border border-stoneLine bg-paper text-sm"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="password" className="text-xs font-medium text-ink">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
              className="w-full h-10 px-3 rounded-lg border border-stoneLine bg-paper text-sm"
            />
          </div>

          {mode === 'login' && (needsMfa || totpCode) && (
            <div className="space-y-1">
              <label htmlFor="totpCode" className="text-xs font-medium text-ink flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-terracotta" />
                Authenticator code (6 digits)
              </label>
              <input
                id="totpCode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full h-10 px-3 rounded-lg border border-stoneLine bg-paper text-sm tracking-widest font-mono"
              />
            </div>
          )}

          {mode === 'register' && (
            <div className="space-y-2.5 pt-2 border-t border-stoneLine text-xs text-inkMuted">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  required
                  className="mt-0.5 accent-terracotta"
                />
                <span>
                  I accept the OpenReview pilot <strong className="text-ink">Terms of Service</strong> (v0.1).
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptPrivacy}
                  onChange={(e) => setAcceptPrivacy(e.target.checked)}
                  required
                  className="mt-0.5 accent-terracotta"
                />
                <span>
                  I accept the <strong className="text-ink">Privacy Notice</strong> (foreground-only
                  location checks; raw proof deleted after 24 hours).
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmAge18Plus}
                  onChange={(e) => setConfirmAge18Plus(e.target.checked)}
                  className="mt-0.5 accent-sage"
                />
                <span>
                  Optional: I confirm I am 18+ years old (proposed eligibility for reward redemption).
                </span>
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-full bg-terracotta text-white text-sm font-medium hover:bg-terracottaDark disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>
      </div>

      <div className="bg-paper border border-stoneLine rounded-xl p-4 text-xs text-inkMuted space-y-1.5">
        <p className="font-medium text-ink flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-sage" aria-hidden="true" />
          Local dev seed accounts
        </p>
        <p className="font-mono text-[11px]">
          admin@openreview.local / AdminPassword!123
        </p>
        <p className="font-mono text-[11px]">
          explorer@openreview.local / ExplorerPassword!123
        </p>
      </div>
    </div>
  );
}
