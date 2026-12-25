import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { hasEntitlement, isStaff, loadAccount, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { first, type SearchParams } from "@/lib/search-params";
import { PremiumLock } from "@/features/billing/PremiumLock";
import { CHECK_POINTS } from "@/features/marking/types";
import { Head } from "@/features/generator/Head";
import { formatDate } from "@/features/papers/format";
import { DeleteEverything } from "@/features/marking/DeleteEverything";
import { ResultView } from "@/features/marking/ResultView";
import { Runner } from "@/features/marking/Runner";
import { parseResult } from "@/services/ai/marking";

export const metadata: Metadata = { title: "Your check", robots: { index: false } };
/** The page runs marking one short server call at a time; each stays well under this. */
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = {
  id: string;
  label: string;
  status: "uploading" | "marking" | "done" | "failed" | "expired";
  result: unknown;
  error: string | null;
  photos_deleted_at: string | null;
  created_at: string;
  generated_papers: { title: string } | null;
  exam_papers: { title: string | null } | null;
};

export default async function CheckResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  const user = await requireUser(`/check/${id}`);
  const account = await loadAccount();
  if (!(hasEntitlement(account, "ai.grading") || isStaff(account))) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        <Head label="AI help" color="var(--color-c2)" title="check my paper" sticker="check" />
        <PremiumLock signedIn next={`/check/${id}`} points={CHECK_POINTS} />
      </div>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("marking_submissions")
    .select("id, label, status, result, error, photos_deleted_at, created_at, generated_papers(title), exam_papers(title)")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  // a failed read is not "no such check"
  if (error) throw new Error(error.message);
  if (!data) notFound();
  const row = data as unknown as Row;
  const paperTitle = row.generated_papers?.title ?? row.exam_papers?.title ?? null;
  const date = formatDate(row.created_at);

  if (row.status === "done") {
    const result = parseResult(row.result);
    return (
      <div className="mx-auto w-full max-w-4xl px-4 pb-24 md:px-6">
        <Head label="check my paper" color="var(--color-c2)" title={row.label} sticker="target" small />
        {result ? (
          <ResultView id={row.id} label={row.label} paperTitle={paperTitle} date={date} initial={result} photosKept={row.photos_deleted_at === null} />
        ) : (
          <div className="grid max-w-xl gap-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
            <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">we couldn&apos;t read the saved result</p>
            <p className="text-sm text-white/65">something is off with the saved marks. you can delete this check and run it again.</p>
            <DeleteEverything id={row.id} />
          </div>
        )}
      </div>
    );
  }

  const live = row.status !== "expired" && row.photos_deleted_at === null;
  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-24 md:px-6">
      <Head label="check my paper" color="var(--color-c2)" title={row.label} sticker="pencil" small>
        {paperTitle ?? "your paper"} · {date}
      </Head>
      {live ? (
        <Runner id={row.id} status={row.status as "uploading" | "marking" | "failed"} error={row.error} autoStart={first(sp.go) === "1" && row.status !== "failed"} />
      ) : (
        <div className="grid max-w-xl gap-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
          <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">this check can&apos;t be marked any more</p>
          <p className="text-sm text-white/65">the photos are only kept for a short while (7 days at most) and they&apos;re already gone. start a new check with your photos.</p>
          <div className="flex flex-wrap items-center gap-3">
            <ButtonLink href="/check/new">new check</ButtonLink>
            <DeleteEverything id={row.id} quiet />
          </div>
        </div>
      )}
      <p className="mt-10 text-[13px] text-white/45">
        <Link href="/check" className="underline underline-offset-4">
          all my checks
        </Link>
      </p>
    </div>
  );
}
