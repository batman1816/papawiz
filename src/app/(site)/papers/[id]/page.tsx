import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getAccount, hasEntitlement, isStaff, requireUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";
import { listMyTemplates } from "@/features/branding/actions";
import { Head } from "@/features/generator/Head";
import { Editor } from "@/features/papers/Editor";
import { loadPaperView } from "@/features/papers/view";

/** Generating AI solutions and remaking questions run from this page (server actions), up to ~4 minutes per call. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Paper" };

export default async function PaperPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.guid().safeParse(id).success) notFound();
  const user = await requireUser(`/papers/${id}`);
  const supabase = await createClient();
  const [view, account] = await Promise.all([loadPaperView(supabase, id, user.id), getAccount()]);
  const templates = hasEntitlement(account, "templates.save") ? await listMyTemplates() : null;
  if (!view) notFound();
  // the database checks premium again when the AI is asked; this only decides whether to show the button
  const canRemake = hasEntitlement(account, "ai.generate") || isStaff(account);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head
        label={
          <>
            <Link href="/papers" className="inline-flex min-h-11 items-center hover:underline">← my papers</Link>
            <span className="block">{view.syllabus ? `${view.syllabus.board} · ${view.syllabus.code} ${view.syllabus.subject.toLowerCase()}` : "paper"}</span>
          </>
        }
        color="var(--color-c6)"
        title={view.title}
        small
        sticker={first(sp.new) ? "party" : "printer"}
      />
      <Editor initial={view} isNew={Boolean(first(sp.new))} canRemake={canRemake} templates={templates} />
    </div>
  );
}
