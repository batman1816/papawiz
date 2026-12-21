# Premium AI generation

Status: **Phase 0 proposal.** Built in Phase 5. Completely separate from the free engine: the
free engine imports nothing from this module, and an AI outage cannot affect it.

---

## 1. Flow

```mermaid
sequenceDiagram
  participant U as Browser
  participant API as Next.js API (server)
  participant DB as Postgres
  participant Q as Job queue
  participant W as AI job runner
  participant P as AI provider (via gateway)
  participant V as Validator (SymPy worker)

  U->>API: POST /api/ai/similar {questionId, options}
  API->>DB: has_entitlement(user, 'ai.generate'), credits left?
  alt not premium or no credits
    API-->>U: 402 + upgrade / credits info
  else allowed
    API->>DB: insert ai_generation_requests (queued), reserve credits
    API->>Q: enqueue
    API-->>U: 202 {requestId}
    Q->>W: job
    W->>DB: load question, parts, mark scheme, answers, topics, objectives
    W->>P: structured generation request
    P-->>W: JSON questions
    W->>V: verify answers / marks
    V-->>W: report
    W->>DB: store ai_generated_questions + usage + cost, settle credits
    U->>API: poll / subscribe status
    API-->>U: generated questions (labelled AI-generated)
  end
```

The entitlement check happens **inside the server handler and again in the job runner**; the
button being hidden in the UI is only a convenience.

## 2. Provider-independent service layer

```ts
interface AiProvider {
  id: string;
  generateStructured<T>(req: {
    model: string; system: string; prompt: string;
    schema: ZodSchema<T>; maxOutputTokens: number; temperature?: number;
  }): Promise<{ data: T; usage: { inputTokens: number; outputTokens: number }; raw?: unknown }>;
}
```

- First implementation uses the Vercel AI SDK through an AI gateway, so models from several
  providers are reachable with one server-side key and can fail over. A direct-provider
  adapter can be added behind the same interface.
- Which model is used for which purpose (`generate`, `validate`) lives in `ai_provider_configs`,
  editable in the admin dashboard; nothing is hard-coded in generation logic.
- Keys live only in server environment variables.

## 3. Context sent to the model

Built by `buildGenerationPrompt(source, options)`; versioned as `prompt_version`.

- Board, qualification, subject, syllabus code and version.
- Topic path (chapter › topic › subtopic), learning objectives, assessment objectives.
- The source question: stem and parts in our content format (LaTeX kept), marks per part,
  question type, difficulty.
- The original mark scheme points and answers (to show the expected answer format and mark
  allocation style).
- Options: count, difficulty relation, same/different marks, same/alternative format, include
  answers / worked solutions / mark schemes, extra instructions (length-limited, treated as
  untrusted text).
- Rules: test the same concept with genuinely new context and numbers; do not copy sentences;
  use the board's command words; marks per part must sum to the stated total; answers must be
  exact; output only the JSON schema.

Diagrams: if the source depends on a diagram, the model receives its description/alt text; the
generator is told to produce questions that either need no diagram or describe one in
structured form (e.g. a table of values or a simple geometric description) that we can render.
Generating images is out of scope initially.

## 4. Output schema (abridged)

```ts
const GeneratedQuestion = z.object({
  stem: Content,                          // same block format as past questions
  parts: z.array(z.object({
    label: z.string(), content: Content, marks: z.number().int().min(0),
    answer: z.object({ type: z.enum(['final_value','expression','mcq_key','model_answer']),
                       value: z.string(), latex: z.string().optional() }).optional(),
    workedSolution: Content.optional(),
    markScheme: z.array(z.object({ code: z.string(), description: z.string(), marks: z.number().int() })).optional(),
    verification: z.object({ kind: z.enum(['sympy','none']), expression: z.string().optional() }).optional(),
  })),
  totalMarks: z.number().int(),
  conceptsTested: z.array(z.string()),
});
```

## 5. Validation layer

Each generated question passes these checks; results go into `validation_report`.

1. **Schema:** parses with Zod; content blocks valid; LaTeX compiles in KaTeX.
2. **Marks:** part marks sum to `totalMarks`; matches "same marks" option if chosen; mark scheme
   points sum to part marks.
3. **Maths verification:** for parts with a computable answer, the model also returns a SymPy
   expression of the check (e.g. solve the equation, evaluate the integral). The Python worker
   runs it in a sandbox (time and memory limits, no imports beyond SymPy) and compares with the
   stated answer.
4. **Originality:** n-gram / trigram overlap with the source question and with the bank must be
   below a threshold, otherwise rejected as a near copy.
5. **Optional second-pass review** by a (cheaper) model that solves the question independently;
   disagreement → `flagged`.

Outcome: `passed`, `unverifiable` (no computable answer, e.g. essays; shown with a notice),
`flagged` (shown with a warning, user decides), `failed` (retried once with the error fed back;
then dropped and the credit refunded).

## 6. Storage and labelling

- Stored in `ai_generated_questions` only, with `source_question_id`, request, model, prompt
  version and validation report.
- Every place they appear (preview, PDF, mark scheme) shows an "AI-generated" label; the PDF
  footer of papers containing them notes which questions are AI-generated.
- They never enter `questions`, never appear in the free engine's pools, and never carry
  past-paper metadata like year/session.

## 7. User review

Preview → edit (text, marks) → accept or discard → add to a paper. Edits are saved on the
generated record; accepted ones can be reused by the same user.

## 8. Cost management

- **Credits:** each premium plan includes a monthly AI credit allowance
  (`plan_features.ai.monthly_credits`); one request for N questions costs N credits (answers and
  mark schemes included). Credits are reserved at request time and settled after the job.
  This is a limit on **AI** only; the free past-paper engine has no quotas.
- **Metering:** tokens, cost (from `ai_provider_configs` prices) and latency stored per request;
  admin dashboard shows daily cost, cost per user, failure rate.
- **Budget guards:** gateway/provider spend limits; per-user rate limit (e.g. requests per
  minute); max output tokens per request; global kill switch that disables AI while the free
  engine keeps running.
- **Estimate (assumption, to be replaced by measured data):** one request ≈ 2–3k input tokens and
  ≈ 1–2k output tokens per generated question. Cost per question ≈
  `in_tokens × in_price + out_tokens × out_price`; with mid-range prices of a few dollars per
  million input tokens and ~10–15 dollars per million output tokens this is a few US cents per
  question, plus the validator. Plan prices will be set from measured averages in Phase 5.

## 9. Failure modes

| Failure | Behaviour |
|---|---|
| Provider down / timeout | Retry with backoff, then fail over to the configured fallback model; credit refunded if all fail. |
| Invalid JSON | One repair retry; then fail. |
| Validation failure | One regeneration with the error; then drop that question. |
| User loses premium mid-job | Job finishes (credit already reserved); new requests refused. |
| Prompt injection in user instructions | Instructions inserted as quoted data with a length limit; output still schema-validated. |

## 10. Tests (Phase 5)

Entitlement refusal (free user, expired subscription, no credits) at API and job level; mocked
provider returning bad JSON, wrong marks, wrong answer; SymPy validator cases; credit reserve
and refund; AI questions never present in free engine pools.

## 11. Free-tier provider setup

The worked-solutions feature (`src/services/ai`, `src/features/ai`) calls any **OpenAI-compatible
chat API**. It needs no paid service: Google AI Studio has a free tier, and so do several other
providers. Nothing needs a key to build or test; with no key the feature simply reports
"not configured" and everything else keeps working.

Server environment variables (set them on the host, never in code, never `NEXT_PUBLIC_`):

| Variable | Needed | Meaning |
|---|---|---|
| `AI_API_KEY` | yes | The provider's API key. Unset = the AI is off. Never stored in the database, logged or sent to the browser. |
| `AI_BASE_URL` | no | OpenAI-compatible base URL, without `/chat/completions`. Default `https://generativelanguage.googleapis.com/v1beta/openai` (Google AI Studio). |
| `AI_MODEL` | no | Fallback model id, used when no model is saved on `/admin/ai`. |

Setup:

1. Make a free key in Google AI Studio (or any OpenAI-compatible provider, and set `AI_BASE_URL` for it).
2. Add `AI_API_KEY` (and optionally `AI_BASE_URL`, `AI_MODEL`) to the server environment and redeploy.
3. Open `/admin/ai` as an admin: check the key shows "set", press *load models*, pick one, *use this
   model*, then *test the connection*. The chosen model is saved in `ai_provider_configs`
   (name `default`, purpose `generate`).

Things to know:

- **Free tiers change.** Quotas and models can be cut or renamed at any time; if solutions stop,
  check the provider's current limits and pick another model on `/admin/ai`.
- **Free tiers may use what you send to improve their products.** Only past-paper question text
  and board mark schemes are sent: no names, emails or user ids. Check the provider's terms before
  sending anything else.
- **Quota is saved by caching.** A worked solution is stored once per question (`ai_solutions`) and
  shared by every premium user, so each question costs one AI call ever, however many papers use it.
  Questions with a figure are never sent. The provider layer retries 429 and 5xx at most twice
  (honouring `Retry-After`, capped at 20 s) and times out after 60 s.
- **Credits follow the database.** Premium and the monthly credit cap are enforced in the SQL
  functions (`ai_begin_request` and friends); a failed call refunds its credit.
- **Answers are checked** against the board mark scheme: the final numbers in the mark scheme's
  answer lines must appear in the solution (at least 70 %, ignoring 0, 1 and 2), else it is retried
  once and then dropped, never cached.
