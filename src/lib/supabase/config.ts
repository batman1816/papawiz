/**
 * Public Supabase settings. Both values are meant to be public: the database is protected by
 * row level security, not by hiding these. The environment variables win when set.
 */
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://brliiodjtrvjqpzlstxd.supabase.co";

export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_7S-u-0D9KJ9weZlp08M9NA_A9xl9QGk";
