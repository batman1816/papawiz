/**
 * Uploading the shrunk photos straight to the private 'student-work' bucket from the browser.
 * Path: <user id>/<submission id>/<page 1..12>.jpg. The storage rules only allow this while the check is 'uploading'.
 * Kept free of the Supabase client type so it can be tested with a fake.
 */

export type UploadError = { message: string; statusCode?: string | number } | null;

export interface UploadStorage {
  upload(path: string, body: Blob, options: { contentType: string; upsert: boolean }): Promise<{ error: UploadError }>;
  remove(paths: string[]): Promise<{ error: UploadError }>;
}

export const pagePath = (userId: string, submissionId: string, page: number) => `${userId}/${submissionId}/${page}.jpg`;

const isDuplicate = (e: NonNullable<UploadError>) => String(e.statusCode) === "409" || /already exists|duplicate/i.test(e.message);

/** A short, plain reason a person can act on. */
export function friendlyUploadError(message: string): string {
  if (/too large|exceeded|payload|size/i.test(message)) return "that page is too big to upload. remove it and add a smaller photo.";
  if (/row-level security|not allowed|unauthori|forbidden|403|401|jwt/i.test(message)) return "we weren't allowed to save that page. sign in again, then retry.";
  if (/network|fetch|failed to|timeout|offline/i.test(message)) return "your connection dropped. check it and retry.";
  return "this page didn't upload. retry it.";
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Uploads one page. null when it worked, else the reason. A page that is already there (an earlier try) is replaced. */
export async function uploadPage(storage: UploadStorage, path: string, blob: Blob, opts: { retryDelayMs?: number } = {}): Promise<string | null> {
  const put = () => storage.upload(path, blob, { contentType: "image/jpeg", upsert: false });
  let first;
  try {
    first = await put();
  } catch (e) {
    first = { error: { message: e instanceof Error ? e.message : "network error" } };
  }
  if (!first.error) return null;

  if (isDuplicate(first.error)) {
    const removed = await storage.remove([path]).catch((e: unknown) => ({ error: { message: e instanceof Error ? e.message : "network error" } }));
    if (removed.error) return friendlyUploadError(removed.error.message);
  } else {
    await wait(opts.retryDelayMs ?? 700);
  }
  let second;
  try {
    second = await put();
  } catch (e) {
    second = { error: { message: e instanceof Error ? e.message : "network error" } };
  }
  return second.error ? friendlyUploadError(second.error.message) : null;
}

export type PageResult = { index: number; error: string | null };

/** Uploads the given pages (0-based `indices` into `blobs`) three at a time. Reports each page as it finishes. */
export async function uploadPages(
  storage: UploadStorage,
  userId: string,
  submissionId: string,
  blobs: readonly Blob[],
  indices: readonly number[],
  onResult: (r: PageResult) => void,
  opts: { concurrency?: number; retryDelayMs?: number } = {},
): Promise<PageResult[]> {
  const queue = [...indices];
  const results: PageResult[] = [];
  const worker = async () => {
    for (;;) {
      const index = queue.shift();
      if (index === undefined) return;
      const error = await uploadPage(storage, pagePath(userId, submissionId, index + 1), blobs[index]!, opts);
      const r = { index, error };
      results.push(r);
      onResult(r);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 3, Math.max(queue.length, 1)) }, worker));
  return results.sort((a, b) => a.index - b.index);
}
