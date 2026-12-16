import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { apiGet } from '../lib/api';
import { useMeta } from '../lib/meta';

export function AlarmCenter() {
  const { isOwner } = useMeta();
  const [alertText, setAlertText] = useState<string | null>(null);
  const [linkTo, setLinkTo] = useState<string>('/coordinator');

  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    apiGet<{ ok?: boolean; pendingDecisions?: number; today?: { overdueTasks?: number } }>('/api/owner/home')
      .then((res) => {
        if (!active) return;
        const overdue = res?.today?.overdueTasks || 0;
        const pending = res?.pendingDecisions || 0;
        if (overdue > 0) {
          setAlertText(`${overdue} overdue desk task${overdue > 1 ? 's' : ''} require follow-up`);
          setLinkTo('/advisor-desk');
        } else if (pending > 0) {
          setAlertText(`${pending} owner approval${pending > 1 ? 's' : ''} awaiting action`);
          setLinkTo('/decisions');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isOwner]);

  if (!isOwner || !alertText) return null;

  return (
    <Link
      to={linkTo}
      className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/12 border border-amber-500/30 text-amber-800 dark:text-[#D7B158] text-[11px] font-semibold hover:bg-amber-500/20 transition-colors"
    >
      <AlertCircle className="w-3.5 h-3.5" />
      <span className="truncate max-w-48">{alertText}</span>
    </Link>
  );
}
