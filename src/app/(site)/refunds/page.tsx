import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/features/legal/LegalPage";

export const metadata: Metadata = { title: "Refund policy", description: "When PapaWiz Premium payments are refunded and how to ask." };

export default function RefundsPage() {
  return (
    <LegalPage
      current="/refunds"
      sticker="money"
      title="refunds"
      kicker="building papers is free, so you only pay if you want premium. if something goes wrong with a payment, we make it right."
    >
      <h2>if we can't switch premium on</h2>
      <p>
        If we can&apos;t find or confirm your payment, we will contact you. If it still can&apos;t be confirmed, or we
        can&apos;t provide Premium for any reason, you get your money back in full.
      </p>

      <h2>changed your mind?</h2>
      <p>
        Ask within <strong>7 days</strong> of your Premium being switched on and we will refund the full amount. This
        applies to your first Premium payment.
      </p>

      <h2>paid twice or paid the wrong amount?</h2>
      <p>Duplicate payments and overpayments are always refunded, or added as extra Premium time if you prefer.</p>

      <h2>after 7 days</h2>
      <p>
        We don&apos;t refund the unused part of a month or year after the first 7 days, except when PapaWiz was
        unavailable for a long time or the law requires it. Premium simply runs until its end date and does not renew by
        itself.
      </p>

      <h2>how to ask</h2>
      <ol>
        <li>
          Write to us on the <Link href="/contact">contact page</Link> with the topic &ldquo;billing&rdquo;, from the
          email address on your account.
        </li>
        <li>Include the transaction ID and the date you paid.</li>
        <li>
          We send the money back to the same bKash or Nagad number, or bank account, you paid from, within 7 working days
          of agreeing the refund. Premium ends when the refund is made.
        </li>
      </ol>
    </LegalPage>
  );
}
