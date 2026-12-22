import { Badge, Notice } from "@/components/ui/misc";
import { AdminHeader, AdminOnly } from "@/features/admin/AdminHeader";
import { DailyCapForm, ModelForms } from "@/features/ai/AdminAiForms";
import { callsUsed, DAILY_CAP_KEY, readDailyCap } from "@/features/ai/daily-cap";
import type { AiTask } from "@/features/ai/tasks";
import { friendlyDbError } from "@/lib/action-state";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDateTime } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/server";
import { aiEnvStatus } from "@/services/ai";

export const metadata = { title: "AI" };

type RequestRow = {
  id: string;
  user_id: string;
  kind: string | null;
  status: "queued" | "running" | "succeeded" | "failed" | "rejected";
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number | null;
  credits_charged: number;
  error: string | null;
  created_at: string;
};
type Usage = { user_id: string; requests: number; credits_used: number; input_tokens: number; output_tokens: number };

const TONE = { queued: "neutral", running: "warn", succeeded: "success", failed: "danger", rejected: "danger" } as const;
const num = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-GB").format(n));

export default async function AdminAiPage() {
  const account = await requireStaff("/admin/ai");
  if (!isStaff(account, ["admin"])) {
    return (
      <>
        <AdminHeader section="ai" title="ai" />
        <AdminOnly what="the ai settings" />
      </>
    );
  }

  const env = aiEnvStatus();
  const supabase = await createClient();
  const month = new Date().toISOString().slice(0, 7) + "-01";
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const [config, requests, usage, failedCount, capRow, todayRows] = await Promise.all([
    supabase.from("ai_provider_configs").select("model, purpose").eq("is_active", true),
    supabase
      .from("ai_generation_requests")
      .select("id, user_id, kind:options->>kind, status, model, input_tokens, output_tokens, latency_ms, credits_charged, error, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("ai_usage_monthly").select("user_id, requests, credits_used, input_tokens, output_tokens").eq("month", month),
    supabase.from("ai_generation_requests").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", month),
    supabase.from("app_settings").select("value").eq("key", DAILY_CAP_KEY).maybeSingle(),
    // same count as the database's ai_calls_today(): every request that wasn't rejected since 00:00 UTC (6am in Bangladesh)
    supabase
      .from("ai_generation_requests")
      .select("kind:options->>kind")
      .neq("status", "rejected")
      .gte("created_at", dayStart.toISOString())
      .limit(6000),
  ]);

  const active: Partial<Record<AiTask, string>> = {};
  for (const c of config.data ?? []) active[c.purpose as AiTask] = c.model as string;
  const activeModel: string | null = active.solution ?? active.generate ?? null;
  const rows = (requests.data ?? []) as unknown as RequestRow[];
  const usageRows = (usage.data ?? []) as Usage[];
  const totals = usageRows.reduce(
    (t, u) => ({
      requests: t.requests + Number(u.requests),
      credits: t.credits + Number(u.credits_used),
      input: t.input + Number(u.input_tokens),
      output: t.output + Number(u.output_tokens),
    }),
    { requests: 0, credits: 0, input: 0, output: 0 },
  );
  const loadError = config.error ?? requests.error ?? usage.error ?? capRow.error ?? todayRows.error;
  const dailyCap = readDailyCap(capRow.data?.value);
  const usedToday = callsUsed(((todayRows.data ?? []) as unknown as Array<{ kind: string | null }>).map((r) => r.kind));
  const effectiveModel = activeModel ?? env.envModel;

  return (
    <>
      <AdminHeader section="ai" title="ai">
        the free ai that writes worked solutions for premium. one question gets one ai call, ever: it&apos;s saved and shared, so the
        free quota lasts.
      </AdminHeader>

      {loadError ? (
        <Notice tone="danger" role="alert" className="mt-6">
          {friendlyDbError(loadError, "couldn't load the ai data just now. refresh in a minute.")}
        </Notice>
      ) : null}

      <section aria-labelledby="setup" className="mt-8 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
        <p className="label text-white/45">server settings</p>
        <h2 id="setup" className="mt-1 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          setup
        </h2>
        <dl className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="label text-white/45">AI_API_KEY</dt>
            <dd className="mt-1.5">
              {env.keySet ? <Badge tone="success">set</Badge> : <Badge tone="danger">not set</Badge>}
              <span className="sr-only">{env.keySet ? " the key is set" : " the key is not set"}</span>
            </dd>
            <dd className="mt-1.5 text-[13px] text-white/50">we only show if it exists, never the value.</dd>
          </div>
          <div className="min-w-0">
            <dt className="label text-white/45">base url</dt>
            <dd className="mt-1.5 break-all font-mono text-sm">{env.baseUrl}</dd>
            <dd className="mt-1.5 text-[13px] text-white/50">from AI_BASE_URL (default: google ai studio).</dd>
          </div>
          <div className="min-w-0">
            <dt className="label text-white/45">active model</dt>
            <dd className="mt-1.5 break-all font-mono text-sm">{effectiveModel ?? "none yet"}</dd>
            <dd className="mt-1.5 text-[13px] text-white/50">
              {activeModel ? "saved here." : env.envModel ? "from AI_MODEL (nothing saved here yet)." : "pick one below."}
            </dd>
          </div>
        </dl>
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="label text-white/45">backup provider</dt>
            <dd className="mt-1.5">
              {env.backupModel ? <Badge tone="success">set</Badge> : <Badge tone="neutral">not set</Badge>}
              <span className="sr-only">{env.backupModel ? " a backup provider is set" : " no backup provider"}</span>
            </dd>
            <dd className="mt-1.5 break-all text-[13px] text-white/50">
              {env.backupModel ? (
                <>
                  used when the main one is rate limited or down: <span className="font-mono">{env.backupModel}</span>
                </>
              ) : (
                "add AI_BACKUP_API_KEY and AI_BACKUP_MODEL (and optionally AI_BACKUP_BASE_URL) to the server's environment variables and redeploy."
              )}
            </dd>
          </div>
        </dl>
        {!env.keySet ? (
          <Notice tone="warn" title="the ai is off 💤" className="mt-5">
            add AI_API_KEY (a free key from google ai studio works) to the server&apos;s environment variables and redeploy. until then
            premium people see &ldquo;not switched on yet&rdquo; and nothing breaks.
          </Notice>
        ) : null}
      </section>

      <section aria-labelledby="daily" className="mt-5 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
        <p className="label text-white/45">the whole site, every day</p>
        <h2 id="daily" className="mt-1 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          daily cap
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-white/60">
          the free ai key is shared by everyone, so the site stops making ai calls once today&apos;s number is used up. it starts again at
          6am Bangladesh time. a worked solution counts as 1 call, new ai questions and photo marking as 2.
        </p>
        <p className="mt-4 font-display text-2xl font-extrabold">
          {num(usedToday)} <span className="text-white/50">calls used today{dailyCap === null ? " · no cap set" : ` of ${num(dailyCap)}`}</span>
          {dailyCap !== null && usedToday >= dailyCap ? <span className="ml-3 align-middle"><Badge tone="danger">used up</Badge></span> : null}
        </p>
        <div className="mt-5">
          <DailyCapForm cap={dailyCap} />
        </div>
      </section>

      <section aria-labelledby="model" className="mt-5 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
        <p className="label text-white/45">which brain</p>
        <h2 id="model" className="mt-1 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          model
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-white/60">
          load the list from your provider, pick one, save it. free tiers change, so check which models still have free quota.
        </p>
        <div className="mt-5">
          <ModelForms active={active} canLoad={env.keySet} />
        </div>
        <p className="mt-5 text-sm text-white/55">
          the test buttons make one tiny call: nothing is saved and no premium credits are used (they use a sliver of the free quota).
          every free model shares one daily allowance on openrouter, so splitting jobs across models doesn&apos;t add capacity.
        </p>
      </section>

      <section aria-labelledby="usage" className="mt-5 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
        <p className="label text-white/45">this month</p>
        <h2 id="usage" className="mt-1 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          usage
        </h2>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["requests", num(totals.requests)],
            ["credits used", num(totals.credits)],
            ["failed", num(failedCount.count ?? 0)],
            ["people", num(usageRows.length)],
            ["tokens in", num(totals.input)],
            ["tokens out", num(totals.output)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-white/10 px-4 py-3">
              <dt className="label text-white/45">{k}</dt>
              <dd className="mt-1 font-display text-2xl font-extrabold">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[13px] text-white/45">failed requests give their credit back, so they don&apos;t count in credits used.</p>
      </section>

      <section aria-labelledby="recent" className="mt-5">
        <h2 id="recent" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          latest requests
        </h2>
        <p className="mt-1 text-sm text-white/50">the last 50, newest first.</p>
        {rows.length === 0 ? (
          <p className="mt-4 text-white/50">no ai requests yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-3xl border border-white/10">
            <table className="w-full min-w-[900px] text-left text-sm">
              <caption className="sr-only">the 50 latest ai requests</caption>
              <thead className="label text-white/45">
                <tr className="border-b border-white/10">
                  {["when", "kind", "status", "model", "tokens in / out", "time", "who", "error"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-3 font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-white/5 align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-white/60">{formatDateTime(r.created_at)}</td>
                    <td className="px-4 py-3">{r.kind ?? "–"}</td>
                    <td className="px-4 py-3">
                      <Badge tone={TONE[r.status]}>{r.status}</Badge>
                    </td>
                    <td className="max-w-[180px] break-all px-4 py-3 font-mono text-[13px]">{r.model ?? "–"}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[13px]">
                      {num(r.input_tokens)} / {num(r.output_tokens)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[13px]">{r.latency_ms === null ? "–" : `${num(r.latency_ms)} ms`}</td>
                    <td className="px-4 py-3 font-mono text-[13px] text-white/60" title={r.user_id}>
                      {r.user_id.slice(0, 8)}
                    </td>
                    <td className="max-w-[320px] break-words px-4 py-3 text-[13px] text-white/60">{r.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
