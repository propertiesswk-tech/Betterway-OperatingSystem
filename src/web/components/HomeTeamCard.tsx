import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Users } from 'lucide-react';
import { useLiveReload } from '../lib/live';
import { apiGet } from '../lib/api';
import { SectionCard } from '../ui/kit';

// The Home shortcut to My Team, as on the phone: the teams this person is in (Owners and managers see every team),
// today's numbers for the first one, and everyone's attendance for those who see all staff.

interface TeamSummary {
  id: string;
  name: string;
  viewerLeads: boolean;
  viewerOversees?: boolean;
  leaderTitle: string;
  leaderName: string;
  size: number;
}

interface MyTeam {
  /** Sees every junior's day by role. */
  everyone?: boolean;
  teams: TeamSummary[];
  team: {
    id: string;
    totals: { people: number; positions: number; checkedIn: number; late: number; workLogged: number; planned: number; planDone: number };
  } | null;
}

interface TeamDay {
  scope?: 'all' | 'team';
  totals: { staff: number; checkedIn: number; late: number; planned: number; planDone: number; workLogged: number };
}

function ledBy(t: TeamSummary): string {
  if (t.viewerLeads) return 'You lead';
  const name = t.leaderName && t.leaderName !== 'Vacant' ? ` · ${t.leaderName}` : ' (vacant)';
  return `Led by ${t.leaderTitle}${name}`;
}

export function HomeTeamCard() {
  const [team, setTeam] = useState<MyTeam | null>(null);
  const [everyone, setEveryone] = useState<TeamDay | null>(null);
  const [tick, setTick] = useState(0);
  useLiveReload(() => setTick((n) => n + 1), ['day', 'attendance', 'tasks']);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const mine = await apiGet<MyTeam>('/api/v1/my-team').catch(() => null);
      // Everyone's day is asked for only by those who may see it, so nobody else gets a refusal.
      const all = mine?.everyone ? await apiGet<TeamDay>('/api/v1/team-day').catch(() => null) : null;
      if (!live) return;
      setTeam(mine);
      setEveryone(all && all.scope !== 'team' ? all : null);
    };
    void load();
    const id = window.setInterval(() => void load(), 120_000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [tick]);

  const teams = team?.teams ?? [];
  if (!teams.length && !everyone) return null;
  const first = team?.team;

  return (
    <SectionCard
      testId="home-team-card"
      title={
        <span className="inline-flex items-center gap-2">
          <Users className="w-4 h-4 text-[#0E6954]" /> My Team
        </span>
      }
      subtitle={teams.length > 1 ? `${teams.length} teams` : 'Who is in, the plan and the work done'}
      actions={
        <Link to="/my-team" className="text-xs font-semibold text-[#0E6954] hover:underline">
          Open My Team
        </Link>
      }
    >
      <div className="space-y-3">
        {first ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Count label="Checked in" value={`${first.totals.checkedIn}/${first.totals.people}`} hint={first.totals.late ? `${first.totals.late} late` : undefined} />
            <Count label="Work recorded" value={String(first.totals.workLogged)} />
            <Count label="Plan done" value={`${first.totals.planDone}/${first.totals.planned}`} />
          </div>
        ) : null}
        {teams.length ? (
          <ul className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
            {teams.map((t) => (
              <li key={t.id}>
                <Link
                  to={`/my-team?team=${encodeURIComponent(t.id)}`}
                  className="flex items-center justify-between gap-2 py-2 text-xs hover:text-[#0E6954]"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-[var(--bwos-ink,#070E1A)] truncate">{t.name}</span>
                    <span className="block text-[11px] text-[var(--bwos-muted,#516075)] truncate">
                      {ledBy(t)} · {t.size} {t.size === 1 ? 'position' : 'positions'}
                    </span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {everyone ? (
          <Link to="/my-team" className="block rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] px-3 py-2 text-xs hover:text-[#0E6954]">
            <span className="font-semibold">Everyone today:</span> {everyone.totals.checkedIn} of {everyone.totals.staff} checked in
            {everyone.totals.late ? ` · ${everyone.totals.late} late` : ''} · plan {everyone.totals.planDone} of {everyone.totals.planned} done
          </Link>
        ) : null}
      </div>
    </SectionCard>
  );
}

function Count({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-[var(--bwos-surface-2,#F6F4EF)] px-2 py-2">
      <div className="text-base font-bold tabular-nums text-[var(--bwos-ink,#070E1A)]">{value}</div>
      <div className="text-[11px] text-[var(--bwos-muted,#516075)]">{label}</div>
      {hint ? <div className="text-[10px] font-semibold text-amber-600">{hint}</div> : null}
    </div>
  );
}
