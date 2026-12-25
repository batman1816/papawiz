import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/features/legal/LegalPage";

export const metadata: Metadata = { title: "Copyright and takedown", description: "How rights holders ask PapaWiz to remove content." };

export default function CopyrightPage() {
  return (
    <LegalPage
      current="/copyright"
      sticker="books"
      title="copyright"
      kicker="the questions belong to the exam boards. here's how we use them, and how a rights holder can ask us to take something down."
    >
      <h2>who owns what</h2>
      <ul>
        <li>
          Past-paper questions, mark schemes and the papers they come from are copyright of their exam boards, including
          Cambridge University Press &amp; Assessment and Pearson Education Ltd. We do not claim ownership of them.
        </li>
        <li>
          &ldquo;Cambridge&rdquo;, &ldquo;Pearson&rdquo;, &ldquo;Edexcel&rdquo;, &ldquo;IGCSE&rdquo; and other names
          belong to their owners. We use them only to say which papers a question comes from.
        </li>
        <li>
          PapaWiz is independent and is not endorsed by or affiliated with any exam board.
        </li>
        <li>
          The PapaWiz software, design and our own text are ours. The 3D emoji are Microsoft Fluent Emoji, used under the
          MIT licence.
        </li>
      </ul>

      <h2>how we use past papers</h2>
      <p>
        PapaWiz helps students revise and teachers set practice tests. Every question keeps a record of the exact paper
        it came from, and the teacher copy of each paper lists those sources. Papers must not be sold or presented as
        official exam board papers (see our <Link href="/terms">terms</Link>). Questions written by AI, when that feature
        launches, will always be labelled as AI-generated and never mixed up with real past-paper questions.
      </p>

      <h2>takedown requests</h2>
      <p>
        If you own the rights in content on PapaWiz and want it removed, send a request through the{" "}
        <Link href="/contact">contact page</Link> with the topic &ldquo;copyright&rdquo;, including:
      </p>
      <ol>
        <li>who you are and who you represent;</li>
        <li>which content it is (for example the syllabus code, year, series and paper);</li>
        <li>how we can contact you;</li>
        <li>a statement that you own the rights or are allowed to act for the owner.</li>
      </ol>
      <p>
        We will take the content out of the question bank within 3 working days of a complete request and confirm by
        email. Papers that people already downloaded are outside our control.
      </p>
    </LegalPage>
  );
}
