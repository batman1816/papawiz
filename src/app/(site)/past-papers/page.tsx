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
  description: "Cambridge and Pearson Edexcel past papers by subject and year. Practise any paper online or print it, free.",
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
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head
        label="past papers"
        color="var(--color-c1)"
        title="find a past paper"
        sticker="books"
        small
        actions={canAdd ? <ButtonLink href="/admin/papers" variant="secondary">add papers</ButtonLink> : null}
      >
        pick your subject, then the year.
      </Head>
      {subjects === null ? (
        <Notice tone="danger" role="alert">we couldn&apos;t load the subjects just now. refresh in a minute.</Notice>
      ) : (
        <SubjectFinder subjects={subjects} initialQuery={first(sp.q)?.slice(0, 60) ?? ""} />
      )}
    </div>
  );
}
