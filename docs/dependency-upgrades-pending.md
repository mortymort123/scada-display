# Pending Major Dependency Upgrades

These packages have major version updates available but were skipped because they contain breaking changes. Each needs a dedicated upgrade effort before updating.

---

## `next` — 15.5.18 → 16.x

**Risk: High**

Next.js 16 introduces changes to the App Router, server actions, and bundler internals. Upgrading also requires updating `eslint-config-next` to match (see below).

**Before upgrading:**
- Read the Next.js 16 upgrade guide
- Audit all `server.ts`, API routes, and middleware for changed interfaces
- Update `eslint-config-next` at the same time

---

## `tailwindcss` — 3.4.14 → 4.x

**Risk: High**

Tailwind v4 is a complete rewrite. The `tailwind.config.js` file is replaced by CSS-native configuration (`@theme` in a CSS file). Every utility class and custom token needs to be migrated.

**Before upgrading:**
- Read the Tailwind v4 migration guide
- Use the official `@tailwindcss/upgrade` codemod to migrate config and class names
- Test all pages visually after migration — layout regressions are likely

---

## `zod` — 3.23.8 → 4.x

**Risk: High**

Zod v4 changes the API for several methods, error formatting, and `.parse()` / `.safeParse()` behavior. This project uses Zod throughout API route validation.

**Before upgrading:**
- Read the Zod v4 changelog
- Search all usages of `z.object`, `.parse`, `.safeParse`, and custom error maps
- Run full test suite after migrating

---

## `drizzle-orm` — 0.36.4 → 0.45.x + `drizzle-kit` — 0.28.1 → 0.31.x

**Risk: Medium-High**

Drizzle has had significant query builder and migration API changes across these minor versions. These two packages must be upgraded together.

**Before upgrading:**
- Read the drizzle-orm and drizzle-kit changelogs between 0.36 and 0.45
- Run `drizzle-kit generate` after upgrading to check for migration drift
- Test all DB queries in integration tests

---

## `pino` — 9.5.0 → 10.x

**Risk: Medium**

Pino 10 drops support for some transport and serializer options. The logger is used in `server.ts` and API routes.

**Before upgrading:**
- Check for removed or renamed transport options
- Verify log output format is unchanged in dev and production modes
- Update `pino-pretty` at the same time (already on 13.1.3, may need a bump)

---

## `bcryptjs` — 2.4.3 → 3.x

**Risk: Medium**

bcryptjs v3 introduces a new async-first API and drops some synchronous methods. Used in auth login and user creation flows.

**Before upgrading:**
- Review all `bcrypt.hashSync` / `bcrypt.compareSync` call sites
- Migrate synchronous calls to async equivalents
- Remove `@types/bcryptjs` (deprecated — v3 bundles its own types)

---

## `vitest` + `@vitest/coverage-v8` — 2.1.5 → 4.x

**Risk: Medium**

Two major version jumps. Config file format and some test APIs changed. All tests must pass after upgrading.

**Before upgrading:**
- Read vitest v3 and v4 migration guides
- Update `vitest.config.ts` as needed
- Run `pnpm test` and confirm all tests pass

---

## `eslint` + `@eslint/js` — 9.x → 10.x

**Risk: Medium**

ESLint 10 removes legacy flat config compatibility shims. This project is already on flat config (`eslint.config.*`), so impact should be low — but rule behavior may change.

**Before upgrading:**
- Upgrade `eslint`, `@eslint/js`, `eslint-config-next`, and `typescript-eslint` together
- Run `pnpm lint` and fix any new rule violations

---

## `testcontainers` + `@testcontainers/postgresql` — 10.13.2 → 12.x

**Risk: Low-Medium** (dev/test only)

Two major version jumps. Container startup and lifecycle APIs may have changed. Only affects test infrastructure.

**Before upgrading:**
- Read the testcontainers-node v11 and v12 changelogs
- Run `pnpm test` and confirm integration tests still pass

---

## `typescript` — 5.6.3 → 6.x

**Risk: Medium**

TypeScript 6 tightens type checking and removes some previously allowed patterns. Likely to surface latent type errors across the codebase.

**Before upgrading:**
- Run `pnpm typecheck` immediately after upgrading and fix all new errors
- Check for removed utility types or changed inference behavior
- Upgrade after `drizzle-orm` and `zod` are already on their latest versions to avoid stacked type errors

---

## `lint-staged` — 15.2.10 → 17.x

**Risk: Low** (dev only)

Two major version jumps but lint-staged has a minimal API surface. Config format may have changed.

**Before upgrading:**
- Verify the `lint-staged` key in `package.json` is still valid config format
- Test a staged commit to confirm hooks still run

---

## `@types/node` — 22.9.0 → 25.x

**Risk: Low**

This project targets Node 20+. Bumping to `@types/node@25` adds type definitions for APIs not present in Node 22. Safe unless you rely on version-gated types.

**Recommendation:** Pin to `@types/node@22` to stay aligned with the runtime Node version.
