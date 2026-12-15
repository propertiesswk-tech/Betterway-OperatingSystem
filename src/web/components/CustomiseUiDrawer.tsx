import React from 'react';
import { Languages, Moon, RotateCcw, Sun, X } from 'lucide-react';
import { useUiCustomization } from '../lib/uiCustomization';
import { useT } from '../lib/i18n';
import { ActionButton } from '../ui/kit';

export function CustomiseUiDrawer() {
  const { prefs, drawerOpen, setDrawerOpen, updatePrefs, resetPrefs } = useUiCustomization();
  const { lang, setLang } = useT();

  if (!drawerOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs" onClick={() => setDrawerOpen(false)}>
      <aside
        className="w-full max-w-sm h-full bg-[var(--bwos-surface,#FFFFFF)] border-l border-[var(--bwos-border,rgba(7,14,26,0.14))] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        aria-label="Customise Betterway UI"
      >
        <div className="px-5 py-4 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[var(--bwos-ink,#070E1A)]">Customise Sovereign UI</h2>
            <p className="text-xs text-[var(--bwos-muted,#5E6B7B)]">Locked DIFC Theme & personal ergonomics</p>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[var(--bwos-surface-2,#F1EFE9)]"
            aria-label="Close Customise Drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1 text-xs">
          <div>
            <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">Appearance Mode</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => updatePrefs({ theme: 'light' })}
                className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                  prefs.theme === 'light'
                    ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                    : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                }`}
              >
                <Sun className="w-4 h-4 text-[#D7B158]" />
                <div>
                  <div>Alabaster Light</div>
                  <div className="text-[10px] opacity-70">#F1EFE9 + Emerald</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => updatePrefs({ theme: 'dark' })}
                className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                  prefs.theme === 'dark'
                    ? 'border-[#D7B158] bg-[#070E1A] text-white font-bold'
                    : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                }`}
              >
                <Moon className="w-4 h-4 text-[#D7B158]" />
                <div>
                  <div>Midnight Navy</div>
                  <div className="text-[10px] opacity-70">#070E1A + Gold</div>
                </div>
              </button>
            </div>
          </div>

          <div>
            <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">Language & Direction</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${
                  lang === 'en' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                }`}
              >
                <Languages className="w-4 h-4" />
                English (LTR)
              </button>
              <button
                type="button"
                onClick={() => setLang('ar')}
                className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${
                  lang === 'ar' ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold' : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                }`}
              >
                <Languages className="w-4 h-4" />
                العربية (RTL)
              </button>
            </div>
          </div>

          <div>
            <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">Workspace Density</div>
            <div className="grid grid-cols-2 gap-2">
              {(['comfortable', 'compact'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => updatePrefs({ density: d })}
                  className={`p-2.5 rounded-xl border capitalize cursor-pointer ${
                    prefs.density === d
                      ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">Typography Scale</div>
            <div className="grid grid-cols-2 gap-2">
              {(['normal', 'large'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => updatePrefs({ fontScale: sz })}
                  className={`p-2.5 rounded-xl border capitalize cursor-pointer ${
                    prefs.fontScale === sz
                      ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-semibold mb-2 text-[var(--bwos-ink,#070E1A)]">DIFC Accent Preset</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'sovereign-difc', label: 'DIFC Gold' },
                  { id: 'emerald-clean', label: 'Emerald' },
                  { id: 'midnight-executive', label: 'Midnight' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updatePrefs({ accentPreset: preset.id })}
                  className={`p-2 rounded-xl border text-[11px] cursor-pointer ${
                    prefs.accentPreset === preset.id
                      ? 'border-[#0E6954] bg-[#0E6954]/8 font-bold'
                      : 'border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
              <span>Show Dubai Clock in Top Bar</span>
              <input
                type="checkbox"
                checked={prefs.showClock}
                onChange={(e) => updatePrefs({ showClock: e.target.checked })}
                className="accent-[#0E6954]"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
              <span>Show Mortgage Stage Stepper</span>
              <input
                type="checkbox"
                checked={prefs.showWorkflowRibbon}
                onChange={(e) => updatePrefs({ showWorkflowRibbon: e.target.checked })}
                className="accent-[#0E6954]"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
              <span>Uppercase Module Headings</span>
              <input
                type="checkbox"
                checked={prefs.uppercaseHeadings}
                onChange={(e) => updatePrefs({ uppercaseHeadings: e.target.checked })}
                className="accent-[#0E6954]"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
              <span>Hide Ambient Logo Watermark</span>
              <input
                type="checkbox"
                checked={prefs.hideWatermark}
                onChange={(e) => updatePrefs({ hideWatermark: e.target.checked })}
                className="accent-[#0E6954]"
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] cursor-pointer">
              <span>Default Blind Mode in Proposals</span>
              <input
                type="checkbox"
                checked={prefs.blindModeDefault}
                onChange={(e) => updatePrefs({ blindModeDefault: e.target.checked })}
                className="accent-[#0E6954]"
              />
            </label>
          </div>
        </div>

        <div className="p-4 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))] flex items-center justify-between">
          <ActionButton variant="ghost" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={resetPrefs}>
            Reset Defaults
          </ActionButton>
          <ActionButton variant="primary" size="sm" onClick={() => setDrawerOpen(false)}>
            Done
          </ActionButton>
        </div>
      </aside>
    </div>
  );
}
