'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert, MapPinned, ListChecks, History, UserRound } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/app', label: 'Guard', icon: MapPinned },
  { href: '/rules', label: 'Rules', icon: ListChecks },
  { href: '/calls', label: 'Caught Log', icon: History },
  { href: '/profile', label: 'Profile', icon: UserRound }
];

export function AppNav({ rightSlot }: { rightSlot?: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <>
      <header className="sticky top-0 z-[1100] border-b-2 border-ink bg-tray [box-shadow:var(--shadow-hardware)]">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-5">
          <Link href="/app" className="inline-flex items-center gap-2.5 text-ink no-underline">
            <span className="crt-screen inline-flex h-8 w-8 items-center justify-center crt-amber">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <span className="flex items-center gap-2">
              <span className="pixel text-sm font-bold tracking-tight">Limit</span>
              <span className="retro-led retro-led-ok hidden sm:inline-block" aria-hidden />
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1.5 sm:flex">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex h-9 items-center gap-2 border-2 border-ink px-3.5 text-[13px] font-bold no-underline transition-colors ${
                    active
                      ? 'bg-ink crt-amber [box-shadow:var(--shadow-recessed)]'
                      : 'bg-tile text-ink [box-shadow:var(--shadow-key)] hover:bg-well'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">{rightSlot}</div>
        </div>
      </header>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-[1100] grid grid-cols-4 border-t-2 border-ink bg-tray sm:hidden"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center justify-center gap-1 border-r-2 border-ink py-2.5 text-[11px] font-bold no-underline transition-colors last:border-r-0 ${
                active ? 'bg-ink crt-amber' : 'bg-tile text-ink hover:bg-well'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}

export default AppNav;
