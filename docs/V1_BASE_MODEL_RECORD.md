# Betterway OS — Locked v1 Base Model Record (`v1.0.0-base-model`)

> **Governance Status:** IMMUTABLE BASELINE ANCHOR  
> **Code Anchor:** [`src/shared/v1-base-lock.ts`](../src/shared/v1-base-lock.ts)  
> **Runtime Proof:** `v1BaseModel` in `GET /api/health`, shown only to the Owners and the IT role when signed in

---

## 1. Immutable Release Coordinates

| Field | Locked Value |
| :--- | :--- |
| **Base Model Version** | `1.0.0` |
| **Immutable Git Tag** | `v1.0.0-base-model` |
| **Protected Base Branch** | `base/v1-locked` |
| **Locked Commit SHA** | `5d99a44` |
| **Lock Date** | `2026-12-15` |

---

## 2. Locked Architectural Invariants (`V1_INVARIANTS`)

1. **Core Runtime Engine:** `Vite 7 + React 19 + Fastify 5` with SQLite WAL / PostgreSQL dual persistence (`PG_SCHEMA=betterway`).
2. **Corporate Visual Identity:** `Sovereign DIFC` palette (`#F1EFE9` Warm Alabaster, `#FFFFFF` Pure White, `#070E1A` Midnight Banking Navy, `#0E6954` Sovereign Emerald, `#D7B158` Champagne Gold) paired exclusively with canonical sculpted emerald-gold logo assets under `/brand/`.
3. **Permanent Reference Numbering:** Immutable `BW-REF` prefix convention across borrower ledgers, mortgage cases, and audit logs.
4. **Canonical Collapsible Sidebar Folder Order** (defined once in `src/shared/sidebar-catalog.ts`; replaced the v1 six-folder order in December 2026, see `HISTORY.md`):
   1. `my_day` — My Day
   2. `pipeline` — Mortgage Pipeline (desks in 12-stage order, 01 Enquiry to 12 Client Care)
   3. `operations` — Company Operations
   4. `hr` — HR & Team
   5. `accounts` — Accounts & Compliance
   6. `tools` — Tools
   7. `settings` — Settings
5. **Governance & Role Isolation:** Strictly role-scoped access across all seven brokerage tiers (`OWNER`, `OFFICE_ADMIN`, `TEAM_MANAGER`, `OPERATIONS_MANAGER`, `HR_MANAGER`, `IT_MARKETING`, `ADVISOR`) with dual Co-Owner (`2-of-2`) approval quorum for sensitive financial and deletion actions.

---

## 3. Incremental Evolution Rule

- `v1.0.0-base-model` (`base/v1-locked` @ `5d99a44`) is permanently frozen and must **never** be rewritten, force-pushed, or deleted.
- Every Phase 2 and subsequent enhancement builds **incrementally on top of `v1.0.0-base-model`** while preserving all `V1_INVARIANTS`, brand governance locks, CBUAE calculation accuracy, and zero-regression test compliance.
- Runtime integrity is checked via `assertV1BaseModelIntegrity()` and reported on `/api/health` to the Owners and the IT role. Everyone else, monitors included, sees only whether the system works.
