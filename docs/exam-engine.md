# Exam engine (free past-paper engine)

Status: **Phase 0 proposal.** Built in Phase 3 as a pure TypeScript module
(`src/services/exam-engine`) with no database or network calls inside its core, so it is fast
and fully unit-testable. It never calls an AI provider and never creates questions.

---

## 1. Three ways to build a paper

| Mode | User does | Engine does |
|---|---|---|
| **Auto build** | Sets topics, marks, difficulty mix, types, sources. | Selects the whole paper (this document). |
| **Topic pick** | Browses questions by chapter/topic with filters and adds them one by one. | Keeps totals, warns on duplicates and on going over the target. |
| **Paper pick** | Opens a specific year/session/paper and takes questions from it. | Same as topic pick. |

All three produce the same `generated_papers` record, so preview, editing and PDF work the same.

## 2. Request

```ts
type GenerateRequest = {
  syllabusVersionId: string;
  title: string;
  durationMinutes: number;
  targetMarks: number;                    // hard upper bound
  topics: { include: string[]; exclude: string[] };   // syllabus_node ids (subtrees)
  topicWeights?: Record<string, number>;  // optional; default = balanced across chosen topics
  questionTypes?: string[];               // empty = all
  typeMix?: Record<string, number>;       // optional % of marks per type
  difficultyMix: { easy: number; medium: number; hard: number } | 'any'; // % of marks
  questionCount?: { min?: number; max?: number };
  marksPerQuestion?: { min?: number; max?: number };
  sources?: { years?: number[]; sessionIds?: string[]; paperNumbers?: string[]; variants?: string[] };
  excludePreviouslyUsed: boolean;
  allowParts: boolean;                    // allow parts marked selectable_alone
  ordering: 'progressive' | 'by_topic' | 'by_type' | 'random';
  seed?: number;                          // given → reproducible; absent → server picks one
  lockedItems?: string[];                 // kept on regeneration
};
```

Validated with Zod; percentages must sum to 100.

## 3. Algorithm

### 3.1 Candidate pool (one SQL query)

Approved questions where:
1. licence status is `permitted` or `licensed`;
2. `question_syllabus_validity` says `valid` for the chosen syllabus version (syllabus compatibility);
3. at least one topic is inside an included subtree and none of its **primary** topics is inside
   an excluded subtree (topic compatibility, using `ltree` `<@`);
4. type, source year/session/paper/variant filters match;
5. not in the user's history if `excludePreviouslyUsed`;
6. collapse duplicates: only one question per `content_hash` / `duplicate_of_id` group.

The **selection unit** is a whole question with all its parts (parent–child relationships are
never broken). If `allowParts` is on, parts flagged `selectable_alone` are added as extra units,
and a unit and its own parent question can never both be picked.

### 3.2 Feasibility check

Before selecting, the engine sums available marks per difficulty, topic and type. If a target
cannot be met (e.g. 30 marks of hard algebra requested, 12 available) it reports each shortfall
with numbers and suggested fixes (widen years, add topics, change mix, lower total). The user
can continue with a best-effort paper or adjust.

### 3.3 Targets

- Difficulty targets in marks: `targetMarks × percentage`, rounded by largest remainder so they
  sum exactly to `targetMarks`.
- Topic targets: by `topicWeights`, else equal shares across the chosen top-level topics.
- Type targets: by `typeMix` if given.

A multi-topic question counts its marks towards its topics split by part topics (or equally if
only question-level topics exist).

### 3.4 Selection: seeded randomised construction + repair

Hard constraints: total marks ≤ `targetMarks`; no duplicate questions; question count and
marks-per-question bounds.

Cost to minimise (weights tuned by tests):

```
cost = W_total · (targetMarks − totalMarks)
     + W_diff  · Σ_d |marks_d − target_d|
     + W_topic · Σ_t |marks_t − target_t|  + W_cover · (#chosen topics with no question)
     + W_type  · Σ_k |marks_k − target_k|
     + W_reuse · (recently used questions, when not excluded outright)
```

Steps:
1. A seeded PRNG (`xoshiro128**`; same seed + same pool + same engine version ⇒ same paper)
   shuffles the pool.
2. **Construct:** repeatedly add the unit that most reduces the cost among a random sample of
   fitting units (marks ≤ remaining), until nothing fits.
3. **Fill exactly:** if marks remain, a subset-sum dynamic programme over unused units
   (marks are small integers, so this is cheap) looks for units that make up exactly the
   remaining marks with the lowest cost; otherwise try one-for-one and two-for-one swaps.
4. **Improve:** a fixed number of swap moves (remove one, add one or two) accepted when the cost
   falls.
5. Repeat steps 1–4 for R restarts (e.g. 30) using seeds derived from the main seed; keep the
   cheapest result.
6. **Order** the questions (`progressive` = easy → hard, MCQ first; or by topic/type), number them
   1…n, keep original part labels under new question numbers.

The result always satisfies the hard constraints. If it cannot hit `targetMarks` exactly, it
returns the closest total below the target and a `shortfall` explanation. Going **over** the
target is only possible if the user explicitly accepts an offered "allow up to N extra marks"
option.

### 3.5 Editing operations

| Operation | Behaviour |
|---|---|
| Replace question | Same filters; prefer same marks, then same topic and difficulty; exclude everything already in the paper; seeded so "replace again" cycles through alternatives. |
| Remove | Totals and summaries recalculate; the paper may now be under target (shown). |
| Reorder / move | Renumbers questions; no change to totals. |
| Lock | Locked items stay when regenerating. |
| Regenerate | New seed, keeps locked items, re-runs selection for the remaining marks. |
| Add from browser | Topic/paper pick inside an existing paper. |

## 4. Mark calculations

- Question total = sum of its (included) part marks; paper total = sum of item marks. Both are
  computed in the engine **and** enforced by database triggers, and tested to match.
- Summaries shown beside the preview: total vs target, marks per difficulty, per topic, per type,
  number of questions, and suggested time per question (`duration × marks / total`).

## 5. Reproducibility and history

`generated_papers` stores the request, seed, engine version and the chosen items. Re-running the
same seed against a changed question bank can give a different paper, so the stored items, not
the seed, are the record of what the user received.

## 6. Performance

A syllabus version will typically have hundreds to tens of thousands of questions. The pool is
fetched once (indexed query, only metadata columns) and selection runs in memory in a few to tens
of milliseconds. Content for the chosen questions is fetched afterwards.

## 7. Tests (Phase 3)

- Never exceeds target marks (property-based tests over random pools and requests).
- No duplicates, including duplicate groups.
- Same seed + same pool ⇒ identical paper; different seeds ⇒ different papers when possible.
- Difficulty/topic deviation within tolerance on realistic pools.
- Parent–child integrity: no part selected together with its parent; no orphan sub-parts.
- Infeasible requests produce a correct, specific shortfall report.
- Excluded topics and previously used questions never appear.
- Unlicensed, unapproved or version-invalid questions never appear.
- Mark totals in engine == totals computed by database triggers.

## Implementation notes (Phase 3 engine, `src/services/exam-engine`)

Where the code refines or departs from the text above:

- **Request:** adds `allowOverBy` (default 0), the explicit "allow up to N extra marks" option.
  `excludePreviouslyUsed`, `allowParts`, `ordering`, `topics` and `lockedItems` have defaults.
  Without a `seed` the pure core derives one from the request; the server should pass a random one.
- **One unit per question:** the engine never picks two units of the same question (whole or
  parts), matching `UNIQUE (paper_id, question_id)`; this is stricter than "not with its parent".
- **Pool:** eligibility (approved, licensed, version-valid) is checked again defensively when the
  unit carries those fields. Marks-per-question bounds are applied as a pool filter. With
  `excludePreviouslyUsed`, duplicates of a used question are excluded too. Locked items bypass
  the filters, and block their question and duplicate group.
- **Types:** filters, targets and summaries use a question's primary type.
- **Topics:** targets go to the maximal chosen nodes (or to the root chapters when no topic is
  chosen). Unit topic marks are rescaled to the unit's marks; marks of non-primary topics inside
  an excluded subtree count towards no target. A node whose path is unknown is matched by label.
- **Selection:** construction picks the best cost reduction *per mark* from a sample (so small
  questions can fix the balance), and the improvement step also uses ruin-and-recreate moves
  (remove one or two, refill greedily plus a small exact fill). Restarts stop early on a zero cost.
- **Shortfall codes:** `EMPTY_POOL`, `TOTAL_MARKS_UNAVAILABLE`, `EXACT_TOTAL_UNREACHABLE`,
  `DIFFICULTY_/TOPIC_/TYPE_UNAVAILABLE`, `QUESTION_COUNT_UNAVAILABLE`, `MIN_COUNT_TOO_HIGH`,
  `MAX_COUNT_TOO_LOW`, `LOCKED_ITEM_MISSING`, `LOCKED_OVER_TARGET` (feasibility stage) and
  `TOTAL_UNDER_TARGET`, `MIN_COUNT_NOT_MET` (result stage).
- **Tests:** "engine totals == database trigger totals" needs the Phase 1 database; until then
  the engine's own totals are tested against `recalcTotals` and item sums.
