import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Save } from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '../lib/api';
import { extractErrorMessage, extractFieldErrors } from '../lib/http-messages';
import { useMeta, type WebEntityField } from '../lib/meta';
import { useToast } from '../lib/toast';
import { ActionButton, ErrorBox, FieldError, PageHeader, SectionCard, SkeletonRows } from '../ui/kit';
import { CustomSelect } from './CustomSelect';
import { RefSelect } from './RefSelect';
import { FormAttachmentField } from './FormAttachmentField';
import { FormProgressStrip } from './motion/CorporatePrimitives21';

export function EntityForm({ entity, id }: { entity: string; id?: string }) {
  const isEdit = Boolean(id && id !== 'new');
  const { entities } = useMeta();
  const navigate = useNavigate();
  const toast = useToast();
  const def = entities[entity];

  const [values, setValues] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isEdit || !id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiGet<{ ok?: boolean; row?: Record<string, unknown>; item?: Record<string, unknown> }>(
      `/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`,
    )
      .then((res) => {
        const rec = res?.row || res?.item || (res as Record<string, unknown>);
        setValues(rec || {});
      })
      .catch((err) => setTopError(extractErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [entity, id, isEdit]);

  const fields: WebEntityField[] = def?.fields || [
    { name: 'name', label: 'Title / Name', type: 'text', required: true },
    { name: 'status', label: 'Status', type: 'text' },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ];

  const editableFields = fields.filter((f) => !f.readonly);
  const requiredFields = editableFields.filter((f) => f.required);
  const completedRequiredCount = requiredFields.filter((f) => {
    const v = values[f.name];
    if (f.type === 'bool') return v !== undefined && v !== null;
    if (typeof v === 'number') return Number.isFinite(v);
    return String(v ?? '').trim().length > 0;
  }).length;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setTopError(null);
    setFieldErrors({});
    try {
      if (isEdit && id) {
        await apiPatch(`/api/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`, values);
        toast.success(`${def?.label || entity} updated`);
        navigate(`/e/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`);
      } else {
        const created = await apiPost<{ ok?: boolean; id?: string; row?: { id?: string } }>(
          `/api/e/${encodeURIComponent(entity)}`,
          values,
        );
        const newId = created?.id || created?.row?.id;
        toast.success(`${def?.label || entity} created`);
        navigate(newId ? `/e/${encodeURIComponent(entity)}/${encodeURIComponent(String(newId))}` : `/e/${encodeURIComponent(entity)}`);
      }
    } catch (err) {
      setTopError(extractErrorMessage(err));
      setFieldErrors(extractFieldErrors(err));
    } finally {
      setSaving(false);
    }
  }

  function setVal(name: string, v: unknown) {
    setValues((prev) => ({ ...prev, [name]: v }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[name];
        return copy;
      });
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={def?.plural || entity}
        title={isEdit ? `Edit ${def?.label || entity}` : `New ${def?.label || entity}`}
        actions={
          <ActionButton
            variant="secondary"
            size="sm"
            icon={<ArrowLeft className="w-3.5 h-3.5" />}
            onClick={() => navigate(`/e/${encodeURIComponent(entity)}`)}
          >
            Back to List
          </ActionButton>
        }
      />

      {topError && <ErrorBox title="Could not save record" message={topError} />}

      <SectionCard>
        {loading ? (
          <SkeletonRows rows={6} />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {requiredFields.length > 0 && (
              <FormProgressStrip
                completed={completedRequiredCount}
                total={requiredFields.length}
                label={`${def?.label || entity} Required Fields`}
              />
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {editableFields.map((f) => {
                  const val = values[f.name];
                  const errMsg = fieldErrors[f.name];
                  const isWide = f.type === 'textarea' || f.type === 'json';

                  return (
                    <div key={f.name} className={isWide ? 'md:col-span-2' : ''}>
                      <label className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)] mb-1">
                        {f.label}
                        {f.required && <span className="text-rose-600 ml-1">*</span>}
                      </label>

                      {f.type === 'select' && f.options ? (
                        <CustomSelect
                          value={String(val ?? '')}
                          onChange={(v) => setVal(f.name, v)}
                          options={f.options}
                        />
                      ) : f.type === 'ref' && f.refEntity ? (
                        <RefSelect
                          entity={f.refEntity}
                          value={String(val ?? '')}
                          onChange={(v) => setVal(f.name, v)}
                        />
                      ) : f.type === 'file' ? (
                        <FormAttachmentField
                          value={val ? String(val) : ''}
                          onChange={(v) => setVal(f.name, v)}
                          entity={entity}
                        />
                      ) : f.type === 'bool' ? (
                        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) => setVal(f.name, e.target.checked ? 1 : 0)}
                            className="accent-[#0E6954] w-4 h-4"
                          />
                          <span>Enabled</span>
                        </label>
                      ) : f.type === 'textarea' || f.type === 'json' ? (
                        <textarea
                          rows={3}
                          value={typeof val === 'object' && val !== null ? JSON.stringify(val, null, 2) : String(val ?? '')}
                          onChange={(e) => setVal(f.name, e.target.value)}
                          placeholder={f.placeholder}
                          className="w-full p-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[var(--bwos-ink,#070E1A)]"
                        />
                      ) : (
                        <input
                          type={
                            f.type === 'number' || f.type === 'money'
                              ? 'number'
                              : f.type === 'date'
                                ? 'date'
                                : f.type === 'email'
                                  ? 'email'
                                  : 'text'
                          }
                          step={f.type === 'money' || f.type === 'number' ? 'any' : undefined}
                          required={f.required}
                          value={String(val ?? '')}
                          onChange={(e) => setVal(f.name, e.target.value)}
                          placeholder={f.placeholder}
                          className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] text-[var(--bwos-ink,#070E1A)]"
                        />
                      )}

                      <FieldError message={errMsg} />
                      {f.help && !errMsg && <p className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] mt-1">{f.help}</p>}
                    </div>
                  );
                })}
            </div>

            <div className="pt-3 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))] flex justify-end gap-2">
              <ActionButton
                variant="secondary"
                onClick={() => navigate(`/e/${encodeURIComponent(entity)}`)}
              >
                Cancel
              </ActionButton>
              <ActionButton type="submit" variant="primary" loading={saving} icon={<Save className="w-4 h-4" />}>
                {isEdit ? 'Save Changes' : `Create ${def?.label || 'Record'}`}
              </ActionButton>
            </div>
          </form>
        )}
      </SectionCard>
    </div>
  );
}
