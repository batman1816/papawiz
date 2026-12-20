# PapaWiz: short handoff (start here)

Read this first in any new session. Detailed history: `handoff.md` (auto-snapshot) and `docs/`.
Rules: `CLAUDE.md` (plan.md frozen; **no paid services, ever**; never touch the helmets repo or
Supabase project `bkzlyvhtwaxnmmfhowzk`; no personal data in external requests).

## Save usage (owner's rule, 2026-12-20)
- Bulk work = one script each, run in the background with a log. Never read PDFs/images into
  context; sample a few outputs.
- Routine subtasks (link checks, simple tests, tagging, file sorting) → Agent with the lightest
  model (haiku, else sonnet). Opus only for architecture, generator logic, auth, billing, hard bugs.
- Keep reports and tool output short. One focused session per area (below).

## Done
- Supabase `papawiz` (ref `brliiodjtrvjqpzlstxd`, Mumbai), migrations 001–021 live, RLS, RPC API
  (`docs/database.md` §10). Local DB tests: `npm run test:db` (7 pass).
- Next.js 16 app on `main`: Gen Z design, sign-in (email confirm + Google), home, legal pages, 404.
- Exam engine (pure TS, `src/services/exam-engine`, `npx vitest run`).
- Vercel project `papawiz` (team `team_J6L1K9jJVM0c3cDs5TD5UKvT`, region bom1); test build OK.
- Real past papers importing (0580 P42 2023, 4PH1 1P 2023 verified).

## In progress (branches, worktrees under /home/user)
| Branch | Worktree | What |
|---|---|---|
| claude/app-generator | papawiz-gen | /generate, /papers, PDF route |
| claude/app-account-admin | papawiz-acct | /pricing, /upgrade, /account, /admin/*, /contact |
| claude/ingest | papawiz-ingest | import script (`tools/ingest/README.md`); batch status: `/tmp/claude-0/s/711542353282/scratchpad/ingest/status.txt` |
| claude/topics | papawiz-topics | topic trees + `tools/topics/classify.py` |

## Next
1. Review + merge the 4 branches into main; run `python3 tools/topics/classify.py --all` after import.
2. Production deploy (Vercel MCP `create_deployment`, gitSource main sha, target production), live walkthrough.
3. Owner actions: Supabase Auth site/redirect URLs, custom SMTP, Google provider, leaked-password
   protection; claim admin at /admin/claim; payment numbers + prices in /admin/settings.
4. Before charging: read `docs/past-paper-rules.md` (board rules on reusing past papers).

## Key decisions (full list: docs/decisions.md D-110..D-119)
Free tiers only · Gen Z look everywhere · sign in to build papers · one Premium plan paid manually
(bKash/Nagad/bank, admin approves) · PDFs from vector question crops with pdf-lib · licence
`owner_authorised` (copyright risk with owner) · AI engine on hold (no paid provider).

## File map
- `src/app/` routes (`(site)` group = header/footer; `(site)/(auth)` = sign-in pages; `auth/*` = callbacks)
- `src/features/` landing, auth, legal, billing · `src/components/{ui,site}` · `src/lib/` supabase clients, auth, public-data
- `src/services/exam-engine/` · `src/proxy.ts` session refresh
- `supabase/migrations/` · `supabase/tests/` · `supabase/reference/`
- `tools/ingest/`, `tools/topics/` (on their branches until merged)
- Secrets (never print): `/tmp/claude-0/s/711542353282/scratchpad/sb/secrets.env` (container-local)

## Session starters (paste into a new session with the papawiz repo)
- **Backend:** "Read HANDOFF.md. Area: Supabase schema, RPCs, RLS, migrations, advisors. Task: …"
- **Corpus pipeline:** "Read HANDOFF.md and tools/ingest/README.md. Area: import/crop/topics scripts. Task: …"
- **App UI:** "Read HANDOFF.md. Area: Next.js pages in the Gen Z design system (src/components/ui). Task: …"
