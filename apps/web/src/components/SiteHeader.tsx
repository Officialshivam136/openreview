'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Globe, MapPin, ShieldCheck, LogOut, User as UserIcon } from 'lucide-react';
import { useApp } from '@/lib/app-context';

export function SiteHeader() {
  const { user, locale, dict, setLocale, signOut } = useApp();
  const pathname = usePathname();
  const router = useRouter();

  const navLinkClass = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
      active
        ? 'bg-ink text-paper'
        : 'text-inkMuted hover:text-ink hover:bg-stoneLine/40'
    }`;

  async function handleSignOut() {
    await signOut();
    router.push('/');
  }

  return (
    <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur border-b border-stoneLine">
      <div className="bg-ink text-paper text-xs py-1.5 px-4 text-center">
        <span className="inline-flex items-center gap-1.5 opacity-90">
          <MapPin className="w-3.5 h-3.5 text-ochre" aria-hidden="true" />
          {dict.pilotBanner}
        </span>
      </div>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-baseline gap-2.5 group">
          <span className="font-serif text-2xl font-semibold tracking-tight text-ink">
            {dict.brandName}
          </span>
          <span className="hidden md:inline text-xs text-inkMuted border-l border-stoneLine pl-2.5">
            {dict.tagline}
          </span>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Primary navigation">
          <Link href="/" className={navLinkClass(pathname === '/')}>
            {dict.navDiscover}
          </Link>
          <Link href="/rewards" className={navLinkClass(pathname.startsWith('/rewards'))}>
            {dict.navRewards}
          </Link>
          {user && (
            <Link href="/activity" className={navLinkClass(pathname.startsWith('/activity'))}>
              {dict.navActivity}
            </Link>
          )}
          {(user?.role === 'merchant' || user?.role === 'admin') && (
            <Link href="/merchant" className={navLinkClass(pathname.startsWith('/merchant'))}>
              {dict.navMerchant}
            </Link>
          )}
          <Link href="/privacy" className={navLinkClass(pathname.startsWith('/privacy'))}>
            <span className="hidden sm:inline">{dict.navPrivacy}</span>
            <ShieldCheck className="w-4 h-4 sm:hidden" aria-label={dict.navPrivacy} />
          </Link>
          {(user?.role === 'admin' || user?.role === 'moderator') && (
            <Link href="/admin" className={navLinkClass(pathname.startsWith('/admin'))}>
              {dict.navAdmin}
            </Link>
          )}

          <button
            type="button"
            onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
            className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-stoneLine text-xs font-medium text-inkMuted hover:text-ink hover:bg-surface transition-colors"
            title="Switch language (English / हिन्दी)"
            aria-label="Switch language"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{locale === 'en' ? 'हिन्दी' : 'EN'}</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2 ml-1 pl-2 border-l border-stoneLine">
              <span className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                <UserIcon className="w-3.5 h-3.5 text-terracotta" aria-hidden="true" />
                {user.displayName}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-stoneLine text-xs font-medium text-ink hover:bg-surface transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{dict.navSignOut}</span>
              </button>
            </div>
          ) : (
            <Link
              href="/auth"
              className="ml-1 px-4 py-1.5 rounded-full bg-terracotta text-white text-sm font-medium hover:bg-terracottaDark transition-colors"
            >
              {dict.navSignIn}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
