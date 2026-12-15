import React, { useEffect, useState } from 'react';
import { apiGet } from '../lib/api';
import { CustomSelect, type SelectOption } from './CustomSelect';

export function RefSelect({
  entity,
  value,
  onChange,
  placeholder,
  disabled,
  id,
}: {
  entity: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
}) {
  const [options, setOptions] = useState<SelectOption[]>([]);

  useEffect(() => {
    let active = true;
    apiGet<{ ok?: boolean; items?: Array<{ id: string; label?: string; name?: string; title?: string }>; rows?: Array<Record<string, unknown>> }>(
      `/api/e/${encodeURIComponent(entity)}/lookup`,
    )
      .then((res) => {
        if (!active) return;
        const raw = res?.items || res?.rows || [];
        setOptions(
          raw.map((r: Record<string, unknown>) => ({
            value: String(r.id || ''),
            label: String(r.label || r.name || r.title || r.client_name || r.id || ''),
          })),
        );
      })
      .catch(() => {
        if (active) setOptions([]);
      });
    return () => {
      active = false;
    };
  }, [entity]);

  return (
    <CustomSelect
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder || `Select ${entity.replace(/_/g, ' ')}…`}
      disabled={disabled}
    />
  );
}
