import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, RotateCcw, Save } from 'lucide-react';
import { apiGet, apiPut } from '../lib/api';
import { LAUNCHER_CATEGORIES } from '../bw/nav';
import { useUiCustomization } from '../lib/uiCustomization';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../ui/kit';

interface NavLayoutPayload {
  hidden_sections: string[];
  hidden_items: string[];
  renamed: Record<string, string>;
  custom_sections: Array<{ id: string; title: string }>;
}

export function SectionsPage() {
  const { prefs, toggleCardVisibility, resetPrefs } = useUiCustomization();
  const toast = useToast();
  const [layout, setLayout] = useState<NavLayoutPayload>({
    hidden_sections: [],
    hidden_items: [],
    renamed: {},
    custom_sections: [],
  });
  const [lockedSections, setLockedSections] = useState<string[]>([]);
  const [canEdit, setCanEdit] = useState(false);

  useEffect(() => {
    apiGet<{
      layout?: NavLayoutPayload;
      locked_sections?: string[];
      can_edit?: boolean;
    }>('/api/admin/sections')
      .then((res) => {
        if (res?.layout) setLayout(res.layout);
        if (Array.isArray(res?.locked_sections)) setLockedSections(res.locked_sections);
        setCanEdit(Boolean(res?.can_edit));
      })
      .catch(() => undefined);
  }, []);

  function toggleSection(secId: string) {
    if (lockedSections.includes(secId)) return;
    setLayout((prev) => {
      const hidden = prev.hidden_sections.includes(secId)
        ? prev.hidden_sections.filter((s) => s !== secId)
        : [...prev.hidden_sections, secId];
      return { ...prev, hidden_sections: hidden };
    });
  }

  async function saveSections() {
    try {
      await apiPut('/api/admin/sections', layout);
      toast.success('Workspace section layout updated');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace Governance"
        title="Page Sections & Visibility"
        subtitle="Control visible executive cards and Co-Owner navigation section locks."
        actions={
          <div className="flex items-center gap-2">
            <ActionButton variant="secondary" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={resetPrefs}>
              Show All Hidden Cards
            </ActionButton>
            {canEdit && (
              <ActionButton variant="primary" size="sm" icon={<Save className="w-3.5 h-3.5" />} onClick={saveSections}>
                Save Global Sections
              </ActionButton>
            )}
          </div>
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

      <SectionCard title="Sidebar Navigation Section Locks">
        <div className="space-y-2">
          {LAUNCHER_CATEGORIES.map((sec) => {
            const locked = lockedSections.includes(sec.id);
            const isHidden = layout.hidden_sections.includes(sec.id);
            return (
              <div key={sec.id} className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs">
                <div>
                  <span className="font-semibold">{sec.title}</span>
                  <span className="ml-2 font-mono text-[10px] opacity-60">{sec.id}</span>
                </div>
                {locked ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#070E1A] text-[#D7B158] text-xs font-semibold">
                    <Lock className="w-3 h-3" />
                    Core Locked
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleSection(sec.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-xs cursor-pointer disabled:opacity-50"
                  >
                    {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-[#0E6954]" />}
                    {isHidden ? 'Hidden' : 'Visible'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
