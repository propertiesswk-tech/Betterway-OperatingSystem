import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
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
    <nav aria-label="Mobile Navigation" className="bwos-tabbar md:hidden">
      <div className="bwos-tabbar-inner" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(pathname);
          return (
            <Link key={tab.to} to={tab.to} className={`bwos-tabbar-item ${active ? 'active' : ''}`}>
              {active && (
                <motion.span
                  layoutId="bw-mobile-tab-indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="bwos-tabbar-pill"
                  aria-hidden="true"
                />
              )}
              <span className="bwos-tabbar-icon">
                <Icon className="w-4 h-4" />
              </span>
              <span className="bwos-tabbar-label">{tab.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={onOpenMenu} className="bwos-tabbar-item" aria-label="Open Apps Drawer">
          <span className="bwos-tabbar-icon">
            <Menu className="w-4 h-4" />
          </span>
          <span className="bwos-tabbar-label">Apps</span>
        </button>
      </div>
    </nav>
  );
}
