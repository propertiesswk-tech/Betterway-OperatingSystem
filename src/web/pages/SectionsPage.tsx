import React from 'react';
import { Eye, RotateCcw } from 'lucide-react';
import { useUiCustomization } from '../lib/uiCustomization';
import { ActionButton, PageHeader, SectionCard } from '../ui/kit';

/** Cards you hid on your own pages, with a way to bring each one back. */
export function SectionsPage() {
  const { prefs, toggleCardVisibility, resetPrefs } = useUiCustomization();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Your Layout"
        title="Hidden Cards"
        subtitle="Cards you hid on your pages. Restore one, or show them all."
        actions={
          <ActionButton variant="secondary" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={resetPrefs}>
            Show All Hidden Cards
          </ActionButton>
        }
      />

      <SectionCard title="Hidden Personal Cards" subtitle={`${prefs.hiddenCards.length} hidden cards in your profile`}>
        {prefs.hiddenCards.length === 0 ? (
          <p className="text-xs text-[var(--bwos-muted,#516075)]">All workspace sections are currently visible.</p>
        ) : (
          <div className="space-y-2">
            {prefs.hiddenCards.map((id) => (
              <div key={id} className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs">
                <span className="font-mono">{id}</span>
                <ActionButton variant="secondary" size="sm" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => toggleCardVisibility(id)}>
                  Restore
                </ActionButton>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
