import Link from "next/link";
import { Container } from "@/components/ui/misc";
import { Wordmark } from "./Wordmark";

const columns = [
  {
    title: "Product",
    links: [
      { href: "/generate", label: "Build a paper" },
      { href: "/#subjects", label: "Subjects" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/login", label: "Sign in" },
      { href: "/signup", label: "Create account" },
      { href: "/papers", label: "My papers" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/contact", label: "Contact" },
      { href: "/terms", label: "Terms" },
      { href: "/privacy", label: "Privacy" },
      { href: "/refunds", label: "Refunds" },
      { href: "/copyright", label: "Copyright" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line bg-paper">
      <Container className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="max-w-xs">
          <Wordmark />
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Print-ready exam papers built from real Cambridge and Pearson Edexcel past-paper questions.
          </p>
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <p className="eyebrow">{col.title}</p>
            <ul className="mt-4 space-y-2.5">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-sm text-ink-2 hover:text-accent">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <Container className="flex flex-col gap-2 border-t border-line py-6 text-xs leading-relaxed text-muted md:flex-row md:justify-between">
        <p>© {new Date().getFullYear()} PapaWiz. Independent; not affiliated with Cambridge or Pearson Edexcel.</p>
        <p>Past-paper questions remain the copyright of their exam boards.</p>
      </Container>
    </footer>
  );
}
