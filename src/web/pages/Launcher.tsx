import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Eye, EyeOff, Pin, Search } from 'lucide-react';
import { launcherApps } from '../bw/nav';
import { Animated3dAppIcon } from '../components/motion/Animated3dAppIcon';
import { CorporatePageTransition, DIFC_EASE, SpotlightSurface } from '../components/motion/CorporatePrimitives21';
import { HomeBoard } from '../components/HomeBoard';
import { HomeExpenseSheet } from '../components/HomeExpenseSheet';
import { HomeNotificationsCard } from '../components/HomeNotificationsCard';
import { MobileAppHomeCard } from '../components/MobileAppHomeCard';
import { PageSectionEditor } from '../components/PageSectionEditor';
import { SovereignWelcomeBanner } from '../components/os/SovereignWelcomeBanner';
import { useMeta } from '../lib/meta';
import { readNavLayout, toggleHiddenApp, togglePinnedApp } from '../lib/navLayout';
import { prefetchRoute } from '../lib/prefetch';
import { ActionButton, SectionCard } from '../ui/kit';

export function Launcher() {
  const { user, rbacPermissions, hasPerm } = useMeta();
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);

  const layout = useMemo(() => readNavLayout(), [layoutTick]);
  const categories = useMemo(
    () => launcherApps(user, showHidden, rbacPermissions),
    [user, showHidden, rbacPermissions, layoutTick],
  );

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((item) =>
          `${item.label} ${item.description} ${(item.keywords || []).join(' ')}`.toLowerCase().includes(q),
        ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, search]);

  return (
    <CorporatePageTransition className="space-y-6">
      <SovereignWelcomeBanner />

      {/* Search & Customise Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--bwos-muted,#5E6B7B)] absolute left-3 top-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter desks, mortgage tools, calculators or ledgers…"
            className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] focus:outline-none focus:border-[#0E6954] transition-colors"
          />
        </div>
        <div className="flex items-center gap-2">
          <ActionButton
            variant="secondary"
            size="sm"
            icon={showHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            onClick={() => setShowHidden((v) => !v)}
          >
            {showHidden ? 'Hide Hidden Tiles' : 'Show Hidden Tiles'}
          </ActionButton>
        </div>
      </div>

      {/* 6 Sovereign App Launcher Categories */}
      <div className="space-y-6">
        {filteredCategories.map((cat, catIdx) => (
          <motion.div
            key={cat.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: Math.min(catIdx * 0.04, 0.2), ease: DIFC_EASE }}
          >
            <SectionCard title={cat.title} subtitle={cat.subtitle}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {cat.items.map((item, idx) => {
                  const pinned = layout.pinnedIds.includes(item.id);
                  const hidden = layout.hiddenIds.includes(item.id);
                  return (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.2,
                        delay: Math.min(idx * 0.02, 0.16),
                        ease: DIFC_EASE,
                      }}
                    >
                      <SpotlightSurface
                        className={`group bwos-tint-card bwos-app-card rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#FAF8F4)] hover:bg-[var(--bwos-surface,#FFFFFF)] hover:border-[#0E6954]/45 p-3.5 hover:shadow-md h-full ${
                          hidden ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <Link
                            to={item.path}
                            onMouseEnter={() => prefetchRoute(item.path)}
                            className="flex items-start gap-3 flex-1 min-w-0"
                          >
                            <Animated3dAppIcon icon={item.icon} accent={item.accent || cat.accent} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-bold text-[var(--bwos-ink,#070E1A)] truncate group-hover:text-[#0E6954] dark:group-hover:text-[#D7B158] transition-colors">
                                  {item.label}
                                </span>
                                {item.badge && (
                                  <span className="font-mono-num px-1.5 py-0.2 rounded-full bg-[#D7B158]/20 text-[#8F6B17] dark:text-[#D7B158] text-[10px] font-bold shrink-0">
                                    {item.badge}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] mt-0.5 line-clamp-2 leading-snug">
                                {item.description}
                              </p>
                            </div>
                          </Link>

                          <div className="flex flex-col gap-1 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => {
                                togglePinnedApp(item.id);
                                setLayoutTick((t) => t + 1);
                              }}
                              title={pinned ? 'Unpin from Sidebar' : 'Pin to Sidebar'}
                              className={`p-1 rounded-lg cursor-pointer ${pinned ? 'text-[#0E6954] dark:text-[#D7B158]' : 'hover:bg-black/5'}`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            {showHidden && (
                              <button
                                type="button"
                                onClick={() => {
                                  toggleHiddenApp(item.id);
                                  setLayoutTick((t) => t + 1);
                                }}
                                title={hidden ? 'Unhide' : 'Hide'}
                                className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
                              >
                                {hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              </button>
                            )}
                          </div>
                        </div>
                      </SpotlightSurface>
                    </motion.div>
                  );
                })}
              </div>
            </SectionCard>
          </motion.div>
        ))}
      </div>

      {/* Personal Workspace Desk Cards */}
      <PageSectionEditor sectionId="launcher-board" label="My Follow-ups & Scratchpad">
        <HomeBoard />
      </PageSectionEditor>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <HomeNotificationsCard />
        {hasPerm('finance.expenses_cashbook') && <HomeExpenseSheet />}
        {hasPerm('tools.mobile_app_downloads') && <MobileAppHomeCard />}
      </div>
    </CorporatePageTransition>
  );
}
