import type { Metadata } from "next";
import Link from "next/link";
import { MegaHeader } from "@/components/ui/mega-header";
import { ContactForm } from "@/features/contact/ContactForm";
import { isTopic } from "@/features/contact/schemas";
import { getAccount, getUser } from "@/lib/auth";
import { first, type SearchParams } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Contact",
  description: "Questions, billing, a question that looks wrong, or a bug: message the PapaWiz team.",
};

export default async function ContactPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await getUser();
  const account = user ? await getAccount() : null;
  const topic = first(sp.topic);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-20">
      <MegaHeader label="say hi 👋" title="contact" sticker="memo" tone="c2">
        questions, billing stuff, a question that looks off, or a bug. a real person reads every message.
      </MegaHeader>

      <div className="mt-12 grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <section className="relative rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 sm:p-8" aria-label="contact form">
          <ContactForm
            name={account?.profile?.display_name ?? undefined}
            email={account?.email ?? user?.email ?? undefined}
            topic={isTopic(topic) ? topic : undefined}
          />
        </section>

        <aside className="space-y-4">
          <div className="rounded-3xl border border-c3/40 bg-c3/10 p-6">
            <p className="label text-c3">rights holders</p>
            <h2 className="mt-2 font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">copyright takedown</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/70">
              own content on papawiz and want it removed? use the{" "}
              <Link href="/copyright" className="text-c6 underline underline-offset-4">
                copyright page
              </Link>{" "}
              so we get everything we need to act fast.
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
            <p className="label text-c1">quick tips</p>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-white/70">
              <li>💸 paid for premium? include the transaction ID.</li>
              <li>🧐 a question looks wrong? tell us the subject, paper and question number.</li>
              <li>🐛 bug? say what you clicked and what happened.</li>
              <li>🗑️ delete your account? write from the email on the account.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
