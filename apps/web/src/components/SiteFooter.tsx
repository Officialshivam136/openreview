'use client';

import { ShieldCheck, Scale } from 'lucide-react';
import { useApp } from '@/lib/app-context';

export function SiteFooter() {
  const { dict } = useApp();
  return (
    <footer className="border-t border-stoneLine bg-surface mt-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-inkMuted">
        <div className="space-y-1.5">
          <p className="font-medium text-ink">{dict.footerNote}</p>
          <p className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-sage shrink-0" aria-hidden="true" />
            {dict.privacyNote}
          </p>
          <p className="flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5 text-ochre shrink-0" aria-hidden="true" />
            {dict.rewardDisclosure}
          </p>
        </div>
        <p className="max-w-xs text-[11px] leading-relaxed">{dict.ageNotice}</p>
      </div>
    </footer>
  );
}
