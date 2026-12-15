import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ClipboardCheck, Home, Landmark, Menu, Workflow } from 'lucide-react';
import { useMeta } from '../lib/meta';

export function MobileTabBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { pathname } = useLocation();
  const { isOwner } = useMeta();

  const homePath = isOwner ? '/owner' : '/home';
  const tabs = [
    { label: isOwner ? 'Owner' : 'Home', to: homePath, icon: Home, match: (p: string) => p === '/owner' || p === '/home' },
    { label: 'Mortgage', to: '/mortgage-desk', icon: Landmark, match: (p: string) => p.startsWith('/mortgage-desk') },
    { label: 'Logins', to: '/coordinator', icon: ClipboardCheck, match: (p: string) => p.startsWith('/coordinator') },
    { label: 'Pipeline', to: '/pipeline', icon: Workflow, match: (p: string) => p.startsWith('/pipeline') },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="bwos-mobile-tabbar md:hidden fixed bottom-0 inset-x-0 z-40 h-15 bg-[var(--bwos-surface,#FFFFFF)]/95 backdrop-blur-md border-t border-[var(--bwos-border,rgba(7,14,26,0.12))] px-1 flex items-center justify-around shadow-[0_-4px_20px_rgba(7,14,26,0.08)]"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active = tab.match(pathname);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={`flex flex-col items-center justify-center min-w-0 flex-1 py-1 px-1 rounded-lg transition-colors ${
              active
                ? 'text-[#0E6954] dark:text-[#D7B158] font-bold'
                : 'text-[var(--bwos-muted,#5E6B7B)] hover:text-[var(--bwos-ink,#070E1A)]'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="text-[10px] leading-tight mt-0.5 truncate max-w-full">{tab.label}</span>
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onOpenMenu}
        className="flex flex-col items-center justify-center min-w-0 flex-1 py-1 px-1 rounded-lg text-[var(--bwos-muted,#5E6B7B)] hover:text-[var(--bwos-ink,#070E1A)] cursor-pointer"
      >
        <Menu className="w-4 h-4 shrink-0" />
        <span className="text-[10px] leading-tight mt-0.5 truncate">Apps</span>
      </button>
    </nav>
  );
}
