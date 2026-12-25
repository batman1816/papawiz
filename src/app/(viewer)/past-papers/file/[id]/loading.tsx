/** The bar's shape and a page's shape, while the paper is looked up. */
export default function Loading() {
  return (
    <div role="status" aria-label="opening the paper" className="flex min-h-0 flex-1 flex-col">
      <div className="h-16 shrink-0 border-b border-white/10" />
      <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-[#1a1a1c] p-4">
        <div className="aspect-[1/1.414] w-full max-w-5xl self-start bg-white/10 motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
