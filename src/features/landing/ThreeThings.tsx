import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Section } from "./Section";

const sheet = "rounded-xl bg-[#fbfaf6] text-[#111]";

/** Years and sessions of one subject, the way the past papers page lets you choose them. */
function YearsPicture({ years }: { years: number[] }) {
  return (
    <div className={cn(sheet, "p-4")}>
      <p className="font-bold">Physics · choose a year</p>
      <div className="mt-3 grid grid-cols-5 gap-1.5 text-center text-sm font-semibold tabular-nums">
        {years.map((y, i) => (
          <span key={y} className={cn("rounded-lg py-2", i === years.length - 1 ? "bg-[#111] text-white" : "bg-black/[0.07]")}>
            {y}
          </span>
        ))}
      </div>
      <p className="mt-3 flex justify-between border-t border-black/15 pt-2.5 text-sm">
        <span>May/June, paper 2</span>
        <span className="font-semibold">open</span>
      </p>
    </div>
  );
}

function PaperPicture() {
  const rows = [
    ["1", "Factorise fully 6x² − 15x.", "3"],
    ["2", "Find P(both red).", "3"],
    ["3", "Calculate the length PR.", "5"],
  ];
  return (
    <div className={cn(sheet, "p-4")}>
      <p className="flex justify-between border-b-2 border-black pb-2 font-bold">
        <span>Mathematics</span>
        <span>40 marks</span>
      </p>
      {rows.map(([n, q, m]) => (
        <p key={n} className="flex gap-3 border-b border-black/10 py-2 text-sm last:border-0 last:pb-0">
          <span className="font-bold">{n}</span>
          <span className="flex-1">{q}</span>
          <span className="tabular-nums">[{m}]</span>
        </p>
      ))}
    </div>
  );
}

function MarkedPicture() {
  return (
    <div className={cn(sheet, "p-4")}>
      <p className="flex justify-between text-sm">
        <span>Solve 4x + 9 = 37.</span>
        <span>[2]</span>
      </p>
      <p className="mt-2 flex items-center justify-between rounded-lg bg-black/[0.05] px-3 py-1.5 font-semibold">
        4x = 28 <span className="text-[#0b7a3e]">✓ 1 mark</span>
      </p>
      <p className="mt-1.5 flex items-center justify-between rounded-lg bg-black/[0.05] px-3 py-1.5 font-semibold">
        x = 8 <span className="text-[#c01f1f]">✗ 0 marks</span>
      </p>
      <p className="mt-2 text-sm">Fix it: 28 ÷ 4 is 7, not 8.</p>
    </div>
  );
}

function Thing({ tone, title, text, href, cta, tag, picture }: { tone: string; title: string; text: string; href: string; cta: string; tag: string; picture: ReactNode }) {
  return (
    <li className={cn("flex flex-col rounded-3xl p-5 text-black sm:p-6", tone)}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="mega text-[clamp(2.4rem,3.3vw,3.4rem)] normal-case! leading-[0.9]">{title}</h3>
        <span className="shrink-0 rounded-full border-[1.5px] border-black px-2.5 py-0.5 text-[13px] font-bold">{tag}</span>
      </div>
      <p className="mt-3 text-[17px] leading-snug md:max-lg:mb-6">{text}</p>
      <div aria-hidden="true" className="my-5 select-none md:max-lg:hidden">
        {picture}
      </div>
      <Link
        href={href}
        className="mt-auto inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-black px-6 font-bold text-white transition-transform hover:-translate-y-0.5 focus-visible:outline-white"
      >
        {cta}
      </Link>
    </li>
  );
}

export function ThreeThings({ years }: { years: number[] }) {
  return (
    <Section id="what" title="three things you can do">
      <ul className="grid gap-4 md:grid-cols-3">
        <Thing
          tone="bg-c1"
          title="past papers"
          tag="free"
          text="Pick your subject, pick a year, and open the real paper."
          picture={<YearsPicture years={years.length >= 3 ? years.slice(-5) : [2021, 2022, 2023, 2024, 2025]} />}
          href="/past-papers"
          cta="find past papers"
        />
        <Thing
          tone="bg-c2"
          title="make a paper"
          tag="free"
          text="Choose topics, marks and difficulty. Get a PDF to print, with its mark scheme."
          picture={<PaperPicture />}
          href="/generate"
          cta="make a paper"
        />
        <Thing
          tone="bg-c4"
          title="AI help"
          tag="premium"
          text="It checks your answers from photos, writes worked solutions and makes similar questions."
          picture={<MarkedPicture />}
          href="/ai"
          cta="see AI help"
        />
      </ul>
    </Section>
  );
}
