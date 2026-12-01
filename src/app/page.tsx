import Link from 'next/link';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import BlurText from '@/components/BlurText';
import FadeContent from '@/components/FadeContent';
import LandingPreview from '@/components/LandingPreview';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { createServerSupabase } from '@/lib/supabase/server';

export default async function LandingPage() {
  let signedIn = false;
  try {
    const supabase = await createServerSupabase();
    const {
      data: { user }
    } = await supabase.auth.getUser();
    signedIn = Boolean(user);
  } catch {
    signedIn = false;
  }

  return (
    <div className="min-h-dvh overflow-x-clip text-ink">
      <div className="mx-auto max-w-6xl px-6 pb-20 pt-6">
        <header className="mb-12 flex items-center justify-between gap-4 border-b-2 border-ink pb-4">
          <Link href="/" className="inline-flex items-center gap-3 text-ink no-underline">
            <span className="crt-screen inline-flex h-9 w-9 items-center justify-center crt-amber">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <span className="flex items-center gap-2">
              <span className="pixel text-base font-bold tracking-tight">Limit</span>
              <span className="retro-led retro-led-ok" aria-hidden />
            </span>
          </Link>

          <div className="flex items-center gap-2.5">
            {signedIn ? (
              <Link href="/app" className="ui-btn ui-btn-primary">
                Open Guard
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="ui-btn">
                  Sign in
                </Link>
                <Link href="/signup" className="ui-btn ui-btn-primary">
                  Get started
                </Link>
              </>
            )}
          </div>
        </header>

        <main className="grid items-center gap-10 lg:grid-cols-[1.08fr_0.92fr]">
          <div className="flex flex-col gap-6">
            <h1 className="m-0" aria-label="Stop sneaking back to places you banned.">
              <BlurText
                text="Stop sneaking back to places you banned."
                animateBy="words"
                direction="bottom"
                delay={55}
                blur={4}
                distance={16}
                trigger="load"
                className="text-4xl font-bold tracking-tight text-ink sm:text-5xl lg:text-[3.35rem] lg:leading-[1.05]"
              />
            </h1>

            <p className="m-0 max-w-lg text-[16px] font-medium leading-relaxed text-muted">
              Block the fast-food joints, bars, or spots you are trying to avoid. The moment you get
              too close, Limit calls your phone and talks you out of walking in.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href={signedIn ? '/app' : '/signup'} className="ui-btn ui-btn-primary min-h-11 px-6">
                {signedIn ? 'Open your map' : 'Block your first spot'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              {!signedIn && (
                <Link href="/login" className="ui-btn min-h-11 px-6">
                  Sign in
                </Link>
              )}
            </div>
          </div>

          <LandingPreview />
        </main>

        <FadeContent trigger="mount" delay={0.12} className="retro-panel mt-16">
          <RetroWindowHeader title="How Limit works" />
          <div className="grid divide-y-2 divide-ink md:grid-cols-3 md:divide-x-2 md:divide-y-0">
            <div className="p-6">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-dashed border-ink pb-2">
                <h2 className="m-0 text-base font-bold text-ink">Set your rules and why</h2>
                <span className="retro-tag retro-tag-amber pixel shrink-0">01</span>
              </div>
              <p className="m-0 text-sm leading-relaxed text-muted">
                Pin the spots draining your wallet or goals and write down the exact reason you banned them.
              </p>
            </div>

            <div className="p-6">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-dashed border-ink pb-2">
                <h2 className="m-0 text-base font-bold text-ink">Get called on the spot</h2>
                <span className="retro-tag retro-tag-danger pixel shrink-0">02</span>
              </div>
              <p className="m-0 text-sm leading-relaxed text-muted">
                Step inside a blocked radius and Limit rings your phone straight away to challenge your excuse.
              </p>
            </div>

            <div className="p-6">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-dashed border-ink pb-2">
                <h2 className="m-0 text-base font-bold text-ink">Harder than willpower</h2>
                <span className="retro-tag pixel shrink-0">03</span>
              </div>
              <p className="m-0 text-sm leading-relaxed text-muted">
                Removing a block takes a deliberate hold, and every close call stays on your Caught Log.
              </p>
            </div>
          </div>
        </FadeContent>
      </div>
    </div>
  );
}
