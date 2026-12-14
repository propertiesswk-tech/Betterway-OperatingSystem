'use client';

import type { ReactNode } from 'react';

export interface DataColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Hide the column on phones (it still shows in the card view). */
  hideOnPhone?: boolean;
}

/**
 * Wide data without breaking the page: only the table scrolls sideways on tablets and desktops,
 * and on phones every row becomes a labelled card so nothing needs sideways scrolling.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
}) {
  if (!rows.length) return <>{empty ?? null}</>;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-2xl border border-[var(--bw-line)] md:block">
        <table className="min-w-full text-start text-xs">
          <thead className="bg-[var(--bw-soft)] text-[var(--bw-muted)]">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="whitespace-nowrap px-3 py-2 text-start font-bold">
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className="border-t border-[var(--bw-line)]">
                {columns.map((c) => (
                  <td key={c.key} className="px-3 py-2 align-top">
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-2 md:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)} className="rounded-2xl border border-[var(--bw-line)] bg-[var(--bw-card)] p-3 text-xs">
            <dl className="grid gap-1.5">
              {columns.map((c) => (
                <div key={c.key} className="flex justify-between gap-3">
                  <dt className="shrink-0 font-bold text-[var(--bw-muted)]">{c.header}</dt>
                  <dd className="min-w-0 break-words text-end">{c.render(r)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
