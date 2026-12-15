import React from 'react';
import { Languages, Moon, Palette, RotateCcw, Sun } from 'lucide-react';
import { useUiCustomization } from '../../lib/uiCustomization';
import { useT } from '../../lib/i18n';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function CustomiseUiPage() {
  const { prefs, updatePrefs, resetPrefs, setDrawerOpen } = useUiCustomization();
  const { lang, setLang } = useT();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Personal Workspace"
        title="Customise Betterway OS UI"
        subtitle="Switch between Sovereign Alabaster Light (#F1EFE9) and Midnight Navy Dark (#070E1A), Arabic RTL & ergonomic density."
        actions={
          <div className="flex gap-2">
            <ActionButton variant="secondary" size="sm" icon={<Palette className="w-3.5 h-3.5" />} onClick={() => setDrawerOpen(true)}>
              Quick Drawer
            </ActionButton>
            <ActionButton variant="ghost" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={resetPrefs}>
              Reset
            </ActionButton>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <SectionCard title="Theme Polarity (Locked DIFC Palette)">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <button
              type="button"
              onClick={() => updatePrefs({ theme: 'light' })}
              className={`p-4 rounded-2xl border text-left cursor-pointer ${prefs.theme === 'light' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'}`}
            >
              <Sun className="w-5 h-5 text-[#D7B158] mb-2" />
              Alabaster Light
            </button>
            <button
              type="button"
              onClick={() => updatePrefs({ theme: 'dark' })}
              className={`p-4 rounded-2xl border text-left cursor-pointer ${prefs.theme === 'dark' ? 'border-[#D7B158] bg-[#070E1A] text-white font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'}`}
            >
              <Moon className="w-5 h-5 text-[#D7B158] mb-2" />
              Midnight Navy Dark
            </button>
          </div>
        </SectionCard>

        <SectionCard title="Language & Directionality">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`p-4 rounded-2xl border text-left cursor-pointer ${lang === 'en' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'}`}
            >
              <Languages className="w-5 h-5 text-[#0E6954] mb-2" />
              English (LTR)
            </button>
            <button
              type="button"
              onClick={() => setLang('ar')}
              className={`p-4 rounded-2xl border text-left cursor-pointer ${lang === 'ar' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'}`}
            >
              <Languages className="w-5 h-5 text-[#0E6954] mb-2" />
              العربية (RTL)
            </button>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
