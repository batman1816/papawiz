import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getAccount, hasEntitlement, isStaff, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Head } from "@/features/generator/Head";
import { formatDate } from "@/features/papers/format";

export const metadata: Metadata = { title: "Check my solved paper" };
export const maxDuration = 300;

type Row = {
  id: string;
  label: string;
  status: "uploading" | "marking" | "done" | "failed" | "expired";
  awarded: number | string | null;
  total_marks: number | null;
  created_at: string;
  generated_papers: { title: string } | null;
  exam_papers: { title: string | null } | null;
};

const STATUS: Record<Row["status"], string> = {
  uploading: "not finished",
  marking: "marking…",
  done: "marked",
  failed: "didn't finish",
  expired: "expired",
};

export default async function CheckPage() {
  const user = await requireUser("/check");
  const account = await getAccount();
  const allowed = hasEntitlement(account, "ai.grading") || isStaff(account);

  let rows: Row[] = [];
  let failed = false;
  if (allowed) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("marking_submissions")
      .select("id, label, status, awarded, total_marks, created_at, generated_papers(title), exam_papers(title)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(12);
    failed = Boolean(error);
    rows = (data ?? []) as unknown as Row[];
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head label="check my solved paper · premium" color="var(--color-c2)" title="did i pass it?" sticker="check" actions={allowed ? <ButtonLink href="/check/new" size="lg">check a paper ✨</ButtonLink> : null}>
        solve a papawiz paper or any past paper on real paper, snap photos of it, and the ai marks it against the board&apos;s mark scheme.
        <br />
        you get marks per question, why you lost them, and what to practise. it&apos;s an estimate, not an official mark.
      </Head>

      {!allowed ? (
        <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 md:p-8">
          <p className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">this one&apos;s premium 💎</p>
          <p className="mt-2 max-w-xl text-white/65">marking solved papers uses the ai, so it comes with premium. one paper costs 3 ai credits.</p>
          <div className="mt-5">
            <ButtonLink href="/pricing">see premium →</ButtonLink>
          </div>
        </div>
      ) : (
        <>
          <section aria-labelledby="recent-h">
            <h2 id="recent-h" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
              recent checks
            </h2>
            {failed ? (
              <p role="alert" className="mt-4 rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
                couldn&apos;t load your checks. refresh in a moment.
              </p>
            ) : rows.length === 0 ? (
              <div className="mt-4 rounded-3xl border border-dashed border-white/20 px-6 py-14 text-center">
                <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">nothing checked yet</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-white/60">pick the paper, say it&apos;s ok to send the photos, add the pages. that&apos;s it.</p>
                <div className="mt-6 flex justify-center">
                  <ButtonLink href="/check/new">check my first paper ✨</ButtonLink>
                </div>
              </div>
            ) : (
              <ul className="mt-4 grid gap-3">
                {rows.map((r) => {
                  const title = r.generated_papers?.title ?? r.exam_papers?.title ?? "paper";
                  const pct = r.status === "done" && r.total_marks ? Math.round((Number(r.awarded ?? 0) / r.total_marks) * 100) : null;
                  return (
                    <li key={r.id}>
                      <Link href={`/check/${r.id}`} className="flex flex-col gap-1 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-[var(--color-c2)] sm:flex-row sm:items-center sm:justify-between">
                        <span className="min-w-0">
                          <span className="label block text-white/45">
                            {STATUS[r.status]} · {formatDate(r.created_at)}
                          </span>
                          <span className="mt-1 block truncate font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">{r.label}</span>
                          <span className="block truncate text-sm text-white/55">{title}</span>
                        </span>
                        {pct !== null ? (
                          <span className="font-display text-3xl font-extrabold tracking-[-0.04em] text-[var(--color-c2)]">
                            {Number(r.awarded ?? 0)}/{r.total_marks} <span className="text-white/45">· {pct}%</span>
                          </span>
                        ) : (
                          <span className="text-sm font-semibold text-[var(--color-c6)]">open →</span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <p className="mt-8 max-w-2xl text-[13px] leading-relaxed text-white/45">
            photos are sent to our ai provider to be read and marked, then deleted right after marking (always within 7 days). details in the{" "}
            <Link href="/privacy" className="underline underline-offset-4">
              privacy policy
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
