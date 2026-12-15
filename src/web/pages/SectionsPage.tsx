import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, RotateCcw, Save } from 'lucide-react';
import { apiGet, apiPut } from '../lib/api';
import { useUiCustomization } from '../lib/uiCustomization';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../ui/kit';

export function SectionsPage() {
  const { prefs, toggleCardVisibility, resetPrefs } = useUiCustomization();
  const toast = useToast();
  const [sections, setSections] = useState<Array<{ key: string; label: string; enabled: boolean }>>([]);

  useEffect(() => {
    apiGet<{ sections?: Array<{ key: string; label: string; enabled: boolean }> }>('/api/admin/sections')
      .then((res) => setSections(Array.isArray(res?.sections) ? res.sections : []))
      .catch(() => undefined);
  }, []);

  async function saveSections() {
    try {
      await apiPut('/api/admin/sections', { sections });
      toast.success('Workspace sections updated');
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace Governance"
        title="Page Sections & Visibility"
        subtitle="Control visible executive cards and personal section preferences."
        actions={
          <div className="flex items-center gap-2">
            <ActionButton variant="secondary" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={resetPrefs}>
              Show All Hidden Cards
            </ActionButton>
            {sections.length > 0 && (
              <ActionButton variant="primary" size="sm" icon={<Save className="w-3.5 h-3.5" />} onClick={saveSections}>
                Save Global Sections
              </ActionButton>
            )}
          </div>
        }
      />

      <SectionCard title="Hidden Personal Cards" subtitle={`${prefs.hiddenCards.length} hidden cards in your profile`}>
        {prefs.hiddenCards.length === 0 ? (
          <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">All workspace sections are currently visible.</p>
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

      {sections.length > 0 && (
        <SectionCard title="System Section Switches">
          <div className="space-y-2">
            {sections.map((s, idx) => (
              <label key={s.key} className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs cursor-pointer">
                <span className="font-semibold">{s.label || s.key}</span>
                <button
                  type="button"
                  onClick={() =>
                    setSections((prev) => prev.map((row, i) => (i === idx ? { ...row, enabled: !row.enabled } : row)))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border text-xs"
                >
                  {s.enabled ? <Eye className="w-3.5 h-3.5 text-[#0E6954]" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {s.enabled ? 'Visible' : 'Hidden'}
                </button>
              </label>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
