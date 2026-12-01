'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { createClient } from '@/lib/supabase/client';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password
      });
      if (authError) {
        setError(authError.message);
        return;
      }
      window.location.assign('/app');
    } catch {
      setError('Could not sign in right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center px-5 py-12">
      <div className="retro-panel w-full max-w-md">
        <RetroWindowHeader title="Sign in" />
        <div className="p-6">
          <div className="mb-6 flex items-center gap-3 border-b-2 border-ink pb-4">
            <span className="crt-screen inline-flex h-10 w-10 items-center justify-center crt-amber">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <h1 className="m-0 text-lg font-bold text-ink">Welcome back</h1>
              <p className="mono m-0 text-xs text-muted">Sign in to your Guard</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-ink" htmlFor="login-email">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                className="ui-input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-ink" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                className="ui-input"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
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
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mb-0 mt-5 border-t border-ink pt-4 text-center text-xs font-medium text-muted">
            New here?{' '}
            <Link href="/signup" className="font-bold text-ink underline">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
