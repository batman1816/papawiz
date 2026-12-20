import "server-only";
import type { createClient } from "@/lib/supabase/server";

export type AdminUserRow = {
  id: string;
  email: string | null;
  display_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed: boolean;
  providers: string[] | null;
  roles: string[];
  premium_until: string | null;
  papers: number;
  premium_lifetime: boolean;
  premium_label: string | null;
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** admin_list_users page. Throws nothing: returns the database error instead. */
export async function listUsers(supabase: Supabase, search: string | null, limit: number, offset: number) {
  const { data, error } = await supabase.rpc("admin_list_users", { p_search: search, p_limit: limit, p_offset: offset });
  return { rows: (data ?? []) as AdminUserRow[], error };
}

/** id -> "name · email" for the most recent users (enough for a small team's request list). */
export async function userLabels(supabase: Supabase, ids: string[]): Promise<Map<string, { email: string | null; name: string | null }>> {
  const out = new Map<string, { email: string | null; name: string | null }>();
  if (ids.length === 0) return out;
  const { rows } = await listUsers(supabase, null, 200, 0);
  for (const r of rows) out.set(r.id, { email: r.email, name: r.display_name });
  return out;
}
