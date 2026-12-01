'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import RetroWindowHeader from '@/components/RetroWindowHeader';

export default function SignupPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('+234');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, phoneNumber, password })
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not create your account.');
        return;
      }
      window.location.assign('/onboarding');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center px-5 py-12">
      <div className="retro-panel w-full max-w-md">
        <RetroWindowHeader title="Create account" />
        <div className="p-6">
          <div className="mb-6 flex items-center gap-3 border-b-2 border-ink pb-4">
            <span className="crt-screen inline-flex h-10 w-10 items-center justify-center crt-amber">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <h1 className="m-0 text-lg font-bold text-ink">Create your account</h1>
              <p className="mono m-0 text-xs text-muted">Takes less than a minute</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-ink" htmlFor="full-name">
                Your name
              </label>
              <input
                id="full-name"
                className="ui-input"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Dillon"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-ink" htmlFor="email">
                Email address
              </label>
              <input
                id="email"
                type="email"
                className="ui-input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-ink" htmlFor="phone">
                Phone number (where Limit calls you)
              </label>
              <input
                id="phone"
                type="tel"
                className="ui-input mono"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+2348012345678"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-ink" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                className="ui-input"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
              />
            </div>

            {error && (
              <div className="retro-tag-danger border border-[var(--color-danger)] px-3 py-2 text-xs font-semibold">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="ui-btn ui-btn-primary mt-1 min-h-11 w-full"
              disabled={submitting}
            >
              {submitting ? 'Creating account…' : 'Continue to setup'}
            </button>
          </form>

          <p className="mb-0 mt-5 border-t border-ink pt-4 text-center text-xs font-medium text-muted">
            Already have an account?{' '}
            <Link href="/login" className="font-bold text-ink underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
