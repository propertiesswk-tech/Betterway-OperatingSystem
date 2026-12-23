import { statusWord } from '../../shared/status-words';
import React from 'react';

export interface SelectOption {
  value: string;
  label: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  disabled,
  id,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<string | SelectOption>;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  const normalized: SelectOption[] = options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: statusWord(opt).replace(/_/g, ' ') } : opt,
  );

  return (
    <select
      id={id}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-10 w-full px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[var(--bwos-ink,#070E1A)] focus:outline-none focus:border-[#0E6954] ${className}`}
    >
      <option value="">{placeholder}</option>
      {normalized.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
