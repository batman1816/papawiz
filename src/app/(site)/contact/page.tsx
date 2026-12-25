import type { Metadata } from "next";
import Link from "next/link";
import { MegaHeader } from "@/components/ui/mega-header";
import { ContactForm } from "@/features/contact/ContactForm";
import { PREMIUM_MESSAGE, isTopic } from "@/features/contact/schemas";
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
    <div className="mx-auto w-full max-w-6xl px-4 py-12 md:px-6 md:py-16">
      <MegaHeader label="say hi 👋" title="contact" sticker="memo" tone="c2">
        write to us about anything. a real person reads it (yes, really) and replies by email.
      </MegaHeader>

      <section className="relative mt-8 max-w-3xl rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 sm:p-8" aria-label="contact form">
        <ContactForm
          name={account?.profile?.display_name ?? undefined}
          email={account?.email ?? user?.email ?? undefined}
          topic={isTopic(topic) ? topic : undefined}
          message={first(sp.about) === "premium" ? PREMIUM_MESSAGE : undefined}
        />
      </section>
      <p className="mt-6 max-w-3xl text-[15px] text-white/65">
        own something on papawiz and want it taken down? the{" "}
        <Link href="/copyright" className="inline-block py-2 text-c6 underline underline-offset-4">
          copyright page
        </Link>{" "}
        lists what to send us.
      </p>
    </div>
  );
}
