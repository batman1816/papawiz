import Link from "next/link";
import { MAIN_NAV } from "./nav";
import { Wordmark } from "./Wordmark";

const SMALL = [
  { href: "/contact", label: "contact" },
  { href: "/terms", label: "terms" },
  { href: "/privacy", label: "privacy" },
  { href: "/refunds", label: "refunds" },
  { href: "/copyright", label: "copyright" },
];

const link = "inline-flex min-h-11 items-center transition-colors hover:text-white";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-white/10 bg-black">
      <div className="mx-auto max-w-[1600px] px-4 py-8 md:px-6">
        <nav aria-label="Footer" className="flex flex-col gap-x-10 gap-y-3 lg:flex-row lg:items-center">
          <Wordmark className="mr-auto" />
          <ul className="flex flex-wrap gap-x-6 text-[15px] font-semibold text-white/85">
            {MAIN_NAV.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={link}>{l.label}</Link>
              </li>
            ))}
          </ul>
          <ul className="flex flex-wrap gap-x-6 text-[15px] text-white/60">
            <li className="inline-flex min-h-11 items-center text-white/45 max-xl:hidden">the boring stuff:</li>
            {SMALL.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={link}>{l.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="mt-4 max-w-4xl text-[13px] leading-relaxed text-white/60">
          © {new Date().getFullYear()} papawiz. independent, and not made or endorsed by Cambridge or Pearson Edexcel. past-paper questions belong to their exam
          boards.{" "}
          <a className="underline underline-offset-2 hover:text-white" href="https://github.com/microsoft/fluentui-emoji" target="_blank" rel="noreferrer">
            stickers: Microsoft Fluent Emoji (MIT)
          </a>
          .
        </p>
      </div>
    </footer>
  );
}
