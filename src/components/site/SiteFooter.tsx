import Link from "next/link";
import { Wordmark } from "./Wordmark";

const columns = [
  {
    title: "product",
    links: [
      { href: "/generate", label: "build a paper" },
      { href: "/past-papers", label: "past papers" },
      { href: "/#boards", label: "subjects" },
      { href: "/pricing", label: "pricing" },
    ],
  },
  {
    title: "you",
    links: [
      { href: "/login", label: "sign in" },
      { href: "/signup", label: "create account" },
      { href: "/papers", label: "my papers" },
      { href: "/account", label: "account" },
    ],
  },
  {
    title: "the boring stuff",
    links: [
      { href: "/contact", label: "contact" },
      { href: "/terms", label: "terms" },
      { href: "/privacy", label: "privacy" },
      { href: "/refunds", label: "refunds" },
      { href: "/copyright", label: "copyright" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-white/10 bg-black">
      <div className="mx-auto grid max-w-[1600px] gap-10 px-4 py-14 sm:grid-cols-2 md:px-6 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="max-w-xs">
          <Wordmark />
          <p className="mt-4 text-sm leading-relaxed text-white/55">
            real exam papers from real cambridge + edexcel past-paper questions. free, unlimited, no cap.
          </p>
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <p className="label text-white/40">{col.title}</p>
            <ul className="mt-4 space-y-2.5">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-block py-1.5 text-sm text-white/75 transition-colors hover:text-c6">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="label mx-auto flex max-w-[1600px] flex-col gap-2 border-t border-white/10 px-4 py-6 text-white/40 md:flex-row md:justify-between md:px-6">
        <p>© {new Date().getFullYear()} papawiz · not affiliated with cambridge or pearson edexcel</p>
        <p>
          past-paper questions © their exam boards ·{" "}
          <a className="hover:text-white" href="https://github.com/microsoft/fluentui-emoji" target="_blank" rel="noreferrer">
            3d emoji: microsoft fluent emoji (mit)
          </a>
        </p>
      </div>
    </footer>
  );
}
