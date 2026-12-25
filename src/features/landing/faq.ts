import { AI_MONTHLY_CREDITS, taka } from "@/features/billing/money";
import type { Prices } from "@/lib/public-data";

export type FaqItem = { q: string; a: string };

/** Plain text on purpose: the page and the structured data for search engines use exactly the same words. */
export function homeFaq({ prices, facts }: { prices: Prices; facts: { subjects: number; from: number; to: number } | null }): FaqItem[] {
  return [
    {
      q: "Is free actually free?",
      a: "Yes. Looking through past papers and making your own papers is free, with no card and no daily limit. The only catch is a small papawiz watermark on free PDFs. Premium is optional.",
    },
    {
      q: "Which boards and subjects do you have?",
      a: `Cambridge O Level, IGCSE and AS & A Level, and Pearson Edexcel International GCSE and International A Level.${
        facts ? ` That is ${facts.subjects} subjects with questions right now, from ${facts.from} to ${facts.to}.` : ""
      } A paper only uses questions that fit the subject code you picked, so you don't revise stuff that isn't even on your syllabus. Some subjects have far more questions than others, and we keep adding to them.`,
    },
    {
      q: "Are these official papers?",
      a: "No. The questions come from real past papers, but papawiz is independent. Cambridge and Pearson Edexcel did not make it, check it or endorse it.",
    },
    {
      q: "Do I need an account?",
      a: "Not to look through past papers. You need a free account to make a paper, so we can save it for you.",
    },
    {
      q: "What does premium add?",
      a: `PDFs without our watermark, your school's name and logo on papers, and AI help: it checks your answers from photos, writes worked solutions and makes similar questions. It costs ${taka(prices.premium.monthly)} a month or ${taka(
        prices.premium.yearly,
      )} a year and includes ${AI_MONTHLY_CREDITS} AI credits a month. The AI also has a daily limit for the whole site, and it can be wrong, so check what it says.`,
    },
    {
      q: "Are my papers private?",
      a: "Yes. The papers you make are saved to your account, and other students cannot see them. Photos you send for checking are deleted within 7 days.",
    },
  ];
}
