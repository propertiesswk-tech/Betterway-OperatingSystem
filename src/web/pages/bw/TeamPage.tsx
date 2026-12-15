import React, { useEffect, useState } from 'react';
import { Calculator, Download, Users } from 'lucide-react';
import { apiGet, apiPost, downloadAuthFile } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { StaffPhoto } from '../../components/ui/staff-photo';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function TeamPage() {
  const [members, setMembers] = useState<Array<Record<string, unknown>>>([]);
  const [wpsEmployees, setWpsEmployees] = useState<Array<Record<string, unknown>>>([]);
  const [basicSalary, setBasicSalary] = useState('15000');
  const [yearsService, setYearsService] = useState('4');
  const [eosbResult, setEosbResult] = useState<number | null>(null);

  useEffect(() => {
    Promise.all([
      apiGet<{ members?: Array<Record<string, unknown>> }>('/api/team').catch(() => null),
      apiGet<{ employees?: Array<Record<string, unknown>> }>('/api/hr/wps').catch(() => null),
    ]).then(([t, w]) => {
      if (t?.members) setMembers(t.members);
      if (w?.employees) setWpsEmployees(w.employees);
    });
  }, []);

  async function calcEosb(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ gratuityAed?: number }>('/api/hr/eosb', {
        basicSalaryAed: Number(basicSalary) || 0,
        yearsOfService: Number(yearsService) || 0,
      });
      setEosbResult(res?.gratuityAed ?? 0);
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
        eyebrow="DIFC & MOHRE People Operations"
        title="Betterway Team Directory, WPS Payroll & EOSB"
        subtitle="Authorized Betterway Mortgage Broker Est. team roster, MOHRE WPS (.SIF) payroll register & UAE Labour Law gratuity calculator."
        actions={
          <ActionButton
            variant="secondary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={() => downloadAuthFile('/api/hr/wps/sif', 'betterway-wps.sif')}
          >
            Download MOHRE WPS (.SIF)
          </ActionButton>
        }
      />

      <SectionCard title={`Active Team (${members.length})`} actions={<Users className="w-4 h-4 text-[#0E6954]" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {members.map((m, i) => (
            <div key={String(m.id || i)} className="p-3.5 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center gap-3">
              <StaffPhoto name={String(m.name)} email={m.email ? String(m.email) : undefined} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-bold truncate">{String(m.name)}</div>
                <div className="text-[11px] opacity-75 truncate">{String(m.email || '')}</div>
                <div className="mt-1">
                  <StatusBadge status="ACTIVE" label={String(m.designation || 'STAFF')} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title={`MOHRE Wage Protection System (WPS) Roster (${wpsEmployees.length})`}>
        {wpsEmployees.length === 0 ? (
          <div className="text-xs text-[var(--bwos-muted,#516075)] py-4">No active WPS employee records loaded or visible to current role.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] text-[var(--bwos-muted,#516075)]">
                  <th className="py-2 pr-3">Emp No</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Designation</th>
                  <th className="py-2 pr-3">MOL ID</th>
                  <th className="py-2 pr-3">Basic (AED)</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.06))]">
                {wpsEmployees.map((emp) => (
                  <tr key={String(emp.id)}>
                    <td className="py-2 pr-3 font-mono">{String(emp.emp_no || emp.id)}</td>
                    <td className="py-2 pr-3 font-bold">{String(emp.name)}</td>
                    <td className="py-2 pr-3">{String(emp.designation || 'Staff')}</td>
                    <td className="py-2 pr-3 font-mono">{String(emp.mol_person_id || '—')}</td>
                    <td className="py-2 pr-3 font-mono">{fmtMoney(Number(emp.basic_salary || 0) / 100)}</td>
                    <td className="py-2">
                      <StatusBadge status={emp.status || 'Active'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
          <ActionButton type="submit" variant="primary" icon={<Calculator className="w-3.5 h-3.5" />}>
            Calculate EOSB
          </ActionButton>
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
