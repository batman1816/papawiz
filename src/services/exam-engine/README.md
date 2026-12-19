# Exam engine (free past-paper engine)

Pure TypeScript implementation of `docs/exam-engine.md`. No database, network, clock or
`Math.random`: the data layer fetches the candidate pool (one metadata query), the engine selects
and orders it, and the stored items are the record of what the user received.

## API (`@/services/exam-engine`)

```ts
generatePaper(pool: CandidateUnit[], request: GenerateRequestInput, options?: EngineOptions): GenerateResult
```

- `pool`: one `CandidateUnit` per whole question, plus one per `selectable_alone` part
  (`partIds` set, `parentQuestionId` = the question). Topic paths are ltree-like strings
  (`"chapter.topic.subtopic"`); `options.nodePaths` can add paths for nodes no question uses.
- `request`: validated by `GenerateRequestSchema` (Zod). Throws `EngineRequestError` on bad input.
  `allowOverBy` (default 0) is the "allow up to N extra marks" the user must accept explicitly.
- Result: ordered and numbered `items`, `totals` (target, total, count, over/under),
  `summary` (marks vs target per difficulty, chosen topic and type), `shortfall` (machine `code`,
  `stage`, numbers, human `message`, `suggestions` with codes and values), `seed`, `engineVersion`.

Same pool + request + seed + `ENGINE_VERSION` ⇒ the same paper (the input order of the pool does
not matter). Without `seed` the engine derives one from the request; the server should normally
pick a random seed and store it.

Editing (all pure, return a new result):

| Function | Does |
|---|---|
| `replaceItem(pool, request, paper, unitId, { attempt })` | Same filters, never a question or duplicate already in the paper, never over the cap. Prefers same marks, then same topic + difficulty. Increase `attempt` to cycle through alternatives. |
| `removeItem(pool, request, paper, unitId)` | Removes and recalculates; reports `TOTAL_UNDER_TARGET`. |
| `moveItem(paper, from, to)` | Reorders and renumbers. |
| `setLocked(paper, unitId, locked)` | Locked items survive regeneration. |
| `regenerate(pool, request, paper, { seed? })` | New seed (default `nextSeed(paper.seed)`), keeps locked items. |
| `recalcTotals(pool, request, items)` | Totals and summaries for any item list. |

Also exported: `Rng` (xoshiro128\*\* seeded by splitmix32), `deriveSeed`, `largestRemainder`,
`ENGINE_CONSTANTS` (cost weights, restarts, sample sizes).

## Files

`schema.ts` request schema · `rng.ts` PRNG · `pool.ts` candidate filtering and duplicate groups ·
`targets.ts` largest-remainder targets · `context.ts` buckets, targets and constants ·
`feasibility.ts` shortfall report · `select.ts` construction, exact fill, improvement, restarts ·
`order.ts` ordering · `paper.ts` items, totals, summaries · `edit.ts` editing · `generate.ts` entry.

## Tests

`npx vitest run src/services/exam-engine` (property tests over 240 random pools, quality on a
400-question pool, a 5,000-unit performance check).
