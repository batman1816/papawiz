import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { Head } from "@/features/generator/Head";
import { getSubjects } from "@/features/library/data";
import { SubjectFinder } from "@/features/library/SubjectFinder";
import { getAccount, getUser, isStaff } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Past papers",
  description: "Cambridge and Pearson Edexcel past papers by subject and year. Open or download the original PDFs, free.",
  alternates: { canonical: "/past-papers" },
};

/** Pick a subject. Open to everyone. */
export default async function PastPapersPage({ searchParams }: { searchParams: SearchParams }) {
  const [sp, subjects, user] = await Promise.all([searchParams, getSubjects(), getUser()]);
  // Older links used the subject's id.
  const old = subjects?.find((s) => s.id === first(sp.syllabus));
  if (old) redirect(`/past-papers/${old.code}`);
  const canAdd = user ? isStaff(await getAccount(), ["admin", "content_editor"]) : false;

  return (
    <div className="mx-auto min-h-[70svh] w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head
        label="past papers"
        color="var(--color-c1)"
        title="find a past paper"
        sticker="books"
        small
        actions={canAdd ? <ButtonLink href="/admin/papers" variant="secondary">add papers</ButtonLink> : null}
      >
        {subjects?.length === 0 ? null : "pick your subject, then the year."}
      </Head>
      {subjects === null ? (
        <Notice tone="danger" role="alert">we couldn&apos;t load the subjects just now. refresh in a minute.</Notice>
      ) : subjects.length === 0 ? (
        <div className="max-w-2xl rounded-2xl bg-white/[0.04] px-5 py-8 text-lg text-white/75">
          <p role="status">no papers here yet. the original PDFs are being added.</p>
          <p className="mt-2">you can still practise with real past-paper questions.</p>
          <ButtonLink href="/generate" className="mt-5">make a paper</ButtonLink>
        </div>
      ) : (
        <SubjectFinder subjects={subjects} initialQuery={first(sp.q)?.slice(0, 60) ?? ""} />
      )}
    </div>
  );
}
