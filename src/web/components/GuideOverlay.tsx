import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { closeGuideOverlay, getGuideForPath, subscribeGuideOverlay } from '../lib/guide';
import { ActionButton, ModalDialog } from '../ui/kit';

export function GuideOverlay() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => subscribeGuideOverlay(setOpen), []);

  const guide = getGuideForPath(pathname);

  return (
    <ModalDialog
      open={open}
      onClose={closeGuideOverlay}
      title={
        <span className="inline-flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#0E6954]" />
          {guide.heading}
        </span>
      }
      subtitle={guide.subtitle}
      footer={
        <ActionButton variant="primary" size="sm" onClick={closeGuideOverlay}>
          Got It
        </ActionButton>
      }
    >
      <div className="space-y-3">
        {guide.steps.map((step, i) => (
          <div
            key={i}
            className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]"
          >
            <div className="text-xs font-bold text-[var(--bwos-ink,#070E1A)]">{step.title}</div>
            <p className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-1 leading-relaxed">{step.body}</p>
          </div>
        ))}
      </div>
    </ModalDialog>
  );
}
