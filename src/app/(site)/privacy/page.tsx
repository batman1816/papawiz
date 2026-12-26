import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/features/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy policy", description: "What PapaWiz stores about you, why, and how to have it deleted." };

export default function PrivacyPage() {
  return (
    <LegalPage
      current="/privacy"
      sticker="lock"
      title="privacy"
      kicker="short version: we keep what we need to run papawiz, we don't sell it, we don't show ads, and there are no tracking cookies."
    >
      <h2>what we collect</h2>
      <ul>
        <li>
          <strong>Your account:</strong> email address, name, and a password (stored only as a secure hash by our sign-in
          provider). If you sign in with Google, we get your name and email address from Google.
        </li>
        <li>
          <strong>Your profile:</strong> the institution and country you choose to add.
        </li>
        <li>
          <strong>Your papers:</strong> the papers you build, their settings, and which questions you have already used
          (so we can avoid repeats when you ask).
        </li>
        <li>
          <strong>Past papers:</strong> which past papers you tick as done or save for later, what you draw and write on them (only you can see it;
          while you have no internet it waits on your own device), your mocks (when you started, how long you took and the mark you give
          yourself), and the problems you report in a paper. Our team sees the report, not who sent it.
        </li>
        <li>
          <strong>Premium requests:</strong> plan, payment method, transaction ID, the number or account you paid from,
          the amount and any note you add.
        </li>
        <li>
          <strong>Messages:</strong> what you send through the contact form, with your name and email address.
        </li>
        <li>
          <strong>Technical logs:</strong> our hosting providers keep short-lived logs (such as IP address, browser and
          time of a request) to keep the service secure and working.
        </li>
      </ul>

      <h2>what we use it for</h2>
      <ul>
        <li>to sign you in and keep your papers in your account;</li>
        <li>to build papers and avoid questions you have already used;</li>
        <li>to check payments and switch Premium on;</li>
        <li>to answer your messages and send account emails (confirmation and password reset);</li>
        <li>to keep PapaWiz secure and fix problems.</li>
      </ul>
      <p>We don&apos;t sell your data, we don&apos;t use it for advertising, and we don&apos;t share it except as below.</p>

      <h2>who handles it for us</h2>
      <ul>
        <li>
          <strong>Supabase</strong> stores our database and runs sign-in. Our database is in the Mumbai (India) region.
        </li>
        <li>
          <strong>Vercel</strong> hosts the website.
        </li>
        <li>
          <strong>Google</strong>, only if you choose to sign in with Google.
        </li>
        <li>Our email provider, to send account emails.</li>
        <li>
          <strong>Our AI provider</strong>, only when you use an AI feature (see the two sections below). It sees the text
          or photos you send for that job.
        </li>
      </ul>
      <p>We may also share information if the law requires it.</p>

      <h2>AI features</h2>
      <p>
        Premium has AI tools: worked solutions, AI-made questions and mark schemes. When you use one, the text of the
        question being worked on (and the instructions we add) is sent to our AI provider so it can write the answer.
        The provider runs a free AI service, so please don&apos;t type personal details into any AI box. We save what
        the AI writes in our database so it can be shown again. AI can be wrong, so always check it. PapaWiz does not
        train its own AI model on your data.
      </p>

      <h2>photo checking of solved papers</h2>
      <ul>
        <li>
          If you use &ldquo;check my solved paper&rdquo;, the photos you upload of the solved paper are sent to our AI
          provider so it can read the answers and mark them.
        </li>
        <li>
          The provider&apos;s free service may use what it receives to improve its own AI. PapaWiz does not train its
          own model on your photos.
        </li>
        <li>
          Photos are deleted from our storage right after marking, and always within 7 days, even if marking fails or
          you walk away.
        </li>
        <li>
          The marks and feedback stay in your account until you delete them (or ask us to delete your account).
        </li>
        <li>
          Please only upload your own work. If you are under 18, a parent, guardian or teacher has to agree before you
          use this feature. We ask you to confirm that before every upload.
        </li>
      </ul>

      <h2>cookies</h2>
      <p>
        We only use the cookies needed to keep you signed in. There are no analytics, advertising or tracking cookies.
      </p>

      <h2>how long we keep it</h2>
      <p>
        We keep your account and papers until you ask us to delete them (photos of solved papers are the exception: they go
        within 7 days, see above). Records of payments may be kept longer when we
        need them for our accounts. Contact messages are deleted when they are no longer needed.
      </p>

      <h2>your choices</h2>
      <p>
        You can see and change your profile on your account page. To get a copy of your data, correct it, or delete
        your account, write to us through the <Link href="/contact">contact page</Link> from the email address on your
        account. We will reply within 30 days.
      </p>

      <h2>children</h2>
      <p>
        PapaWiz is made for students and teachers. If you are under 13, please ask a parent or guardian before making an
        account. If you are under 18, you need a parent, guardian or teacher to agree before you upload photos for AI
        checking.
      </p>

      <h2>security</h2>
      <p>
        Connections are encrypted, and the database only lets each person see their own papers and requests. No system
        is perfectly secure, so please use a strong password that you don&apos;t use anywhere else.
      </p>

      <h2>changes</h2>
      <p>If we change this policy we will update the date at the top of this page.</p>
    </LegalPage>
  );
}
