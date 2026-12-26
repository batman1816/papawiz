import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { getViewerPaper } from "@/features/viewer/data";
import { Viewer } from "@/features/viewer/Viewer";
import { first, type SearchParams } from "@/lib/search-params";

type Props = { params: Promise<{ id: string }>; searchParams: SearchParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const paper = await getViewerPaper((await params).id);
  const robots = { index: false };
  if (!paper || paper === "failed") return { title: "Past paper", robots };
  const { label } = (paper.startOnScheme && paper.scheme) || paper.doc;
  return { title: `${paper.subject} ${paper.name} ${label}, ${paper.session} ${paper.year ?? ""}`.trim(), robots };
}

/** One original paper, as it is. The database only answers for files this reader may see. */
export default async function PaperFilePage({ params, searchParams }: Props) {
  const [{ id }, { page }] = await Promise.all([params, searchParams]);
  const paper = await getViewerPaper(id);
  if (paper === null) notFound();
  if (paper === "failed") {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16">
        <Notice tone="danger" role="alert">this paper couldn&apos;t be opened just now. refresh in a minute.</Notice>
        <ButtonLink href="/past-papers" variant="secondary" className="mt-4">back to past papers</ButtonLink>
      </div>
    );
  }
  return <Viewer key={id} paper={paper} startPage={/^[1-9]\d{0,2}$/.test(first(page) ?? "") ? Number(first(page)) : undefined} />;
}
