import { SITE } from "@/lib/site";
import type { FaqItem } from "./faq";

/** Who runs the site, the site itself, and the questions shown on the page. Nothing here that the page does not say. */
export function homeJsonLd(faq: FaqItem[]): string {
  const org = `${SITE.url}/#organization`;
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": org, name: SITE.name, url: SITE.url, logo: `${SITE.url}/icon.svg` },
      { "@type": "WebSite", "@id": `${SITE.url}/#website`, name: SITE.name, url: SITE.url, description: SITE.description, inLanguage: "en", publisher: { "@id": org } },
      {
        "@type": "FAQPage",
        "@id": `${SITE.url}/#faq`,
        mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    ],
  };
  // "<" is escaped so no text can ever close the script tag
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
