const prefetched = new Set<string>();

const ROUTE_WARM_IMPORTS: Array<{ prefix: string; load: () => Promise<unknown> }> = [
  { prefix: '/owner', load: () => import('../pages/OwnerHome') },
  { prefix: '/decisions', load: () => import('../pages/DecisionsPage') },
  { prefix: '/advisor-desk', load: () => import('../pages/bw/AdvisorDeskPage') },
  { prefix: '/mortgage-desk', load: () => import('../pages/bw/MortgageDeskPage') },
  { prefix: '/coordinator', load: () => import('../pages/bw/CoordinatorPage') },
  { prefix: '/pipeline', load: () => import('../pages/bw/PipelinePage') },
  { prefix: '/calculators', load: () => import('../pages/bw/CalculatorsPage') },
  { prefix: '/academy', load: () => import('../pages/bw/AcademyPage') },
  { prefix: '/studio', load: () => import('../pages/StudioPage') },
  { prefix: '/inside', load: () => import('../pages/inside/InsideApp') },
];

export function prefetchRoute(path: string): void {
  if (!path || prefetched.has(path)) return;
  prefetched.add(path);
  const hit = ROUTE_WARM_IMPORTS.find((r) => path === r.prefix || path.startsWith(`${r.prefix}/`));
  if (hit) {
    hit.load().catch(() => {
      prefetched.delete(path);
    });
  }
}
