import "server-only";
import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/server";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { PICTURE_PATH } from "./address";
import { findPicture, type Place } from "./find";

/** Next keeps at most 2 MB for one entry, and the picture is kept as text, a third longer. */
const MAX_CACHED = 1_400_000;

async function placeOf(id: string): Promise<Place | null> {
  const { data, error } = await createPublicClient().rpc("picture_place", { p_id: id });
  if (error) throw new Error(error.message);
  return (data as Place | null) ?? null;
}

const load = (path: string, place: Place | null) => findPicture(path, place, { old: `${SUPABASE_URL}/storage/v1/object/public/question-assets/${path}` });

/** A picture never changes: a new one gets a new path. So it is read from where it is stored once, and kept. */
const kept = unstable_cache(
  async (path: string, place: Place | null) => {
    const bytes = await load(path, place);
    if (!bytes) throw new Error("picture not found"); // thrown, so that a failure is never kept
    return Buffer.from(bytes).toString("base64");
  },
  ["picture-v1"],
  { revalidate: false, tags: ["pictures"] },
);

/** The bytes of a picture, or null when it isn't there or can't be reached now. */
export async function readPicture(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const id = PICTURE_PATH.exec(path)?.[1];
  if (!id) return null;
  try {
    const place = await placeOf(id).catch(() => null); // no answer from the database: the old place still works
    if (place && place.size > MAX_CACHED) return await load(path, place);
    return new Uint8Array(Buffer.from(await kept(path, place), "base64"));
  } catch {
    return null;
  }
}
