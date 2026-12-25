import type { Metadata } from "next";
import Link from "next/link";
import { AI_MONTHLY_CREDITS } from "@/features/billing/money";
import { LegalPage } from "@/features/legal/LegalPage";

export const metadata: Metadata = { title: "Terms of service", description: "The terms for using PapaWiz." };

export default function TermsPage() {
  return (
    <LegalPage
      current="/terms"
      sticker="memo"
      title="terms"
      kicker="the deal, in plain words. by making an account or using papawiz you agree to these terms. if you don't agree, please don't use the site."
    >
      <h2>1. who we are</h2>
      <p>
        PapaWiz (&ldquo;we&rdquo;, &ldquo;us&rdquo;) is an independent online tool at papawiz.vercel.app that builds
        exam papers from past-paper questions. We are not part of, endorsed by or affiliated with Cambridge
        University Press &amp; Assessment, Pearson Education or any other exam board. You can reach us through the{" "}
        <Link href="/contact">contact page</Link>.
      </p>

      <h2>2. your account</h2>
      <ul>
        <li>You need an account to build and download papers. Give us a real email address and keep your password to yourself.</li>
        <li>If you are under 18, use PapaWiz with the permission of a parent, guardian or teacher.</li>
        <li>One account is for one person. You are responsible for what happens in your account.</li>
        <li>You can stop using PapaWiz at any time. To delete your account and data, message us.</li>
      </ul>

      <h2>3. what you can do with your papers</h2>
      <p>
        You can build, print and share papers for studying, teaching, tutoring and classroom tests, including with
        your own students or classmates. You may not:
      </p>
      <ul>
        <li>sell papers or questions from PapaWiz, or put them behind a paywall of your own;</li>
        <li>copy the question bank in bulk, scrape the site or use bots to download papers;</li>
        <li>edit out or hide the PapaWiz watermark on free papers;</li>
        <li>present papers as official exam board papers, or use them to mislead anyone about where they came from.</li>
      </ul>

      <h2>4. past-paper questions</h2>
      <p>
        The questions come from published past papers. Their copyright stays with the exam boards; we use them for
        education and show where each question came from. Questions are cut out of the original papers by software
        and checked by rules, so mistakes can happen: a question can be cropped badly, matched to the wrong topic or
        have a wrong difficulty. Please look over a paper before you use it in a real test, and tell us about anything
        wrong. If you own rights in any of this content, see our <Link href="/copyright">copyright page</Link>.
      </p>

      <h2>5. free and premium</h2>
      <ul>
        <li>
          <strong>Free:</strong> build and download as many papers as you like. Free PDFs carry a PapaWiz watermark.
        </li>
        <li>
          <strong>Premium:</strong> the extra features listed on the <Link href="/pricing">pricing page</Link> for the
          time you pay for (a month or a year). Prices are in Bangladeshi taka (BDT).
        </li>
        <li>
          You pay by bKash, Nagad or bank transfer and send us the transaction ID. We check the payment and switch
          Premium on, usually within one day. Premium starts when we switch it on (or when your current Premium ends,
          if you extend early).
        </li>
        <li>Premium does not renew by itself. When it ends, your account goes back to Free and your papers stay.</li>
        <li>We may change prices for the future. A change never affects a period you have already paid for.</li>
        <li>
          Premium includes {AI_MONTHLY_CREDITS} AI credits a month. The AI runs on a shared free service, so it also has a
          daily limit for the whole site and is not unlimited. Refunds are covered by our{" "}
          <Link href="/refunds">refund policy</Link>.
        </li>
      </ul>

      <h2>6. fair use</h2>
      <p>
        Don&apos;t try to break, overload or get around the security of PapaWiz, don&apos;t access other people&apos;s
        accounts or papers, and don&apos;t use PapaWiz for anything illegal. We may suspend accounts that do, or that
        break these terms, and we will tell you why when we can.
      </p>

      <h2>7. the service</h2>
      <p>
        We work hard to keep PapaWiz running and accurate, but it is provided &ldquo;as is&rdquo;: there may be
        downtime, bugs and changes, and we can add, change or remove features. We will not be responsible for losses
        caused by using or not being able to use PapaWiz, and our total responsibility to you is limited to what you
        paid us in the 12 months before the problem. Nothing in these terms limits rights you have by law that cannot
        be limited.
      </p>

      <h2>8. changes to these terms</h2>
      <p>
        If we change these terms we will update the date at the top of this page, and for important changes we will
        tell signed-in users. Using PapaWiz after a change means you accept the new terms.
      </p>

      <h2>9. law</h2>
      <p>These terms are governed by the laws of Bangladesh.</p>
    </LegalPage>
  );
}
