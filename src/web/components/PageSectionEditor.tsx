import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useUiCustomization } from '../lib/uiCustomization';

export function PageSectionEditor({
  sectionId,
  label,
  children,
}: {
  sectionId: string;
  label: string;
  children: React.ReactNode;
}) {
  const { isCardHidden, toggleCardVisibility } = useUiCustomization();
  const hidden = isCardHidden(sectionId);

  if (hidden) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--bwos-border,rgba(7,14,26,0.2))] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--bwos-muted,#5E6B7B)]">
        <span>Hidden section: {label}</span>
        <button
          type="button"
          onClick={() => toggleCardVisibility(sectionId)}
          className="inline-flex items-center gap-1 text-[#0E6954] dark:text-[#D7B158] font-semibold cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          Show
        </button>
      </div>
    );
  }

  return (
    <div className="relative group">
      <button
        type="button"
        onClick={() => toggleCardVisibility(sectionId)}
        title={`Hide ${label}`}
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity absolute top-3 right-3 z-10 p-1 rounded-lg bg-[var(--bwos-surface-2,#F1EFE9)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] text-[var(--bwos-muted,#5E6B7B)] hover:text-[var(--bwos-ink,#070E1A)] cursor-pointer"
      >
        <EyeOff className="w-3.5 h-3.5" />
      </button>
      {children}
    </div>
  );
}
