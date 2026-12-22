import { assetUrl, type AssetRef } from "./assets";

/**
 * A question's picture shown right on the page. The crops are small vector PDFs, so they sit in an <object> (with the
 * viewer's own bars switched off); anything else is an image. The link inside is the fallback for browsers (some phones)
 * that can't show a PDF inline.
 */
export function CropPicture({ asset, title, className = "h-[360px] sm:h-[460px]" }: { asset: AssetRef; title: string; className?: string }) {
  const url = assetUrl(asset.path);
  const isPdf = (asset.mime ?? "").includes("pdf") || asset.path.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={title} loading="lazy" className="max-h-[520px] w-full rounded-xl bg-white object-contain" />;
  }
  return (
    <object
      data={`${url}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
      type="application/pdf"
      aria-label={title}
      className={`w-full rounded-xl bg-white ${className}`}
    >
      <a href={url} target="_blank" rel="noreferrer" className="block p-4 text-sm font-semibold text-black underline">
        open the picture ↗<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </object>
  );
}
