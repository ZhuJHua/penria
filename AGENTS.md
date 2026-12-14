# Penria Engineering Guide

## Architecture Boundaries

- Strict unidirectional workspace DAG: `@penria/schema` -> `@penria/editor` -> `@penria/core` -> `@penria/web`.
- `@penria/schema`: zero framework, DB, or DOM imports (Zod 4 + pure TypeScript).
- `@penria/editor`: subpath exports only (`./schema`, `./renderer`, `./markdown`, `./react`), no root barrel. `./schema`, `./renderer`, `./markdown` must remain React-free and DB-free.
- `@penria/core`: zero React or Astro imports. Database access goes through `Repository` interfaces.
- `@penria/web`: public Astro pages (`src/pages/` outside the admin and setup areas) and their components must never import `@penria/editor/react`, `@tiptap/*`, or `shiki`.

## Code Style & Taste

- Keep the codebase crisp, idiomatic, and shallow. Prefer small pure functions over wrapper classes or speculative abstractions.
- **No over-defensive code**: validate untrusted inputs once at the schema/API boundary; trust TypeScript types internally. Do not add redundant runtime guards, impossible-branch checks, or boilerplate try/catch blocks.
- Keep comments minimal and high-signal (explain non-obvious invariants, never narrate what the code does).
- Format and lint with Biome (`pnpm lint`), typecheck with TS 7 (`pnpm typecheck`), and test with Vitest (`pnpm test`).
