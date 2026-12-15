import React, { useEffect, useState } from 'react';
import { Calculator, Download, Users } from 'lucide-react';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function TeamPage() {
  const [team, setTeam] = useState<Array<Record<string, unknown>>>([]);
  const [basicSalary, setBasicSalary] = useState('15000');
  const [yearsService, setYearsService] = useState('4');
  const [eosbResult, setEosbResult] = useState<number | null>(null);

  useEffect(() => {
    apiGet<{ team?: Array<Record<string, unknown>>; users?: Array<Record<string, unknown>> }>('/api/team')
      .then((res) => setTeam(res?.team || res?.users || []))
      .catch(() => undefined);
  }, []);

  async function calcEosb(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ gratuityAed?: number; amount_aed?: number }>('/api/hr/eosb', {
        basic_salary_aed: Number(basicSalary) || 0,
        years_of_service: Number(yearsService) || 0,
      });
      setEosbResult(res?.gratuityAed ?? res?.amount_aed ?? 0);
    } catch {
      const yrs = Number(yearsService) || 0;
      const sal = Number(basicSalary) || 0;
      const days = yrs <= 5 ? yrs * 21 : 5 * 21 + (yrs - 5) * 30;
      setEosbResult(Math.round((sal / 30) * days));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="DIFC People Operations"
        title="Betterway Team Directory, WPS & EOSB"
        subtitle="Authorized Betterway Mortgage Broker Est. team roster & UAE Labour Law gratuity calculator."
        actions={
          <ActionButton
            variant="secondary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={() => downloadAuthFile('/api/hr/wps/sif', 'betterway-wps.sif')}
          >
            Download WPS SIF
          </ActionButton>
        }
      />

      <SectionCard title={`Active Team (${team.length})`} actions={<Users className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {team.map((m, i) => (
            <div key={String(m.id || i)} className="p-3.5 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center gap-3">
              <StaffPhoto name={String(m.name)} email={m.email ? String(m.email) : undefined} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-bold truncate">{String(m.name)}</div>
                <div className="text-[11px] opacity-75 truncate">{String(m.email || '')}</div>
                <div className="mt-1">
                  <StatusBadge status="ACTIVE" label={String(m.bw_role || m.role || 'STAFF')} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="UAE End-of-Service Gratuity (EOSB) Calculator">
        <form onSubmit={calcEosb} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
          <div>
            <label className="block font-semibold mb-1">Basic Monthly Salary (AED)</label>
            <input type="number" value={basicSalary} onChange={(e) => setBasicSalary(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Years of Service</label>
            <input type="number" step="0.5" value={yearsService} onChange={(e) => setYearsService(e.target.value)} className="w-full h-9 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <ActionButton type="submit" variant="primary" icon={<Calculator className="w-3.5 h-3.5" />}>Calculate EOSB</ActionButton>
          {eosbResult !== null && (
            <div className="p-2.5 rounded-xl bg-[#0E6954]/10 text-[#0E6954] font-mono font-bold text-sm">
              {fmtMoney(eosbResult)}
            </div>
          )}
        </form>
      </SectionCard>
    </div>
  );
}
