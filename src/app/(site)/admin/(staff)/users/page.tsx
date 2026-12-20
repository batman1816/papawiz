import Link from "next/link";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader, AdminOnly } from "@/features/admin/AdminHeader";
import { grantPremiumAction, revokePremiumAction } from "@/features/admin/actions";
import { DurationFields } from "@/features/admin/DurationFields";
import { listUsers } from "@/features/admin/people";
import { friendlyDbError } from "@/lib/action-state";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDate } from "@/lib/format-date";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Users" };

const PAGE = 25;

export default async function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  const account = await requireStaff("/admin/users");
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 100);
  const page = Math.max(0, Math.min(1000, Number.parseInt(first(sp.page) ?? "0", 10) || 0));

  if (!isStaff(account, ["admin"])) {
    return (
      <>
        <AdminHeader section="users" title="users" />
        <AdminOnly what="the user list" />
      </>
    );
  }

  const supabase = await createClient();
  const { rows, error } = await listUsers(supabase, q || null, PAGE + 1, page * PAGE);
  const hasNext = rows.length > PAGE;
  const users = rows.slice(0, PAGE);
  const href = (p: number) => `/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), ...(p ? { page: String(p) } : {}) })}`;
  const now = Date.now();

  return (
    <>
      <AdminHeader section="users" title="users">
        search by email or name. grant premium by hand (any length, or lifetime). to give many people premium at once, use free premium.
      </AdminHeader>

      <form method="get" action="/admin/users" role="search" className="mt-8 flex gap-2">
        <label htmlFor="q" className="sr-only">
          search users
        </label>
        <Input id="q" name="q" type="search" defaultValue={q} placeholder="email or name…" className="max-w-md" />
        <button type="submit" className={buttonClass("white")}>
          search
        </button>
        {q ? (
          <ButtonLink href="/admin/users" variant="ghost">
            clear
          </ButtonLink>
        ) : null}
      </form>

      {error ? (
        <Notice tone="danger" role="alert" className="mt-6">
          {friendlyDbError(error, "couldn't load users just now. refresh in a minute.")}
        </Notice>
      ) : users.length === 0 ? (
        <p className="mt-6 rounded-3xl border border-dashed border-white/15 px-6 py-10 text-center text-white/60">
          {q ? `nobody matches “${q}”.` : "no users yet."}
        </p>
      ) : (
        <ul className="mt-6 grid gap-3 xl:grid-cols-2">
          {users.map((u) => {
            const premium = u.premium_lifetime || (u.premium_until && new Date(u.premium_until).getTime() > now);
            return (
              <li key={u.id} className="flex flex-col rounded-3xl border border-white/10 bg-[#0d0d0d] p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all font-semibold">{u.email ?? "(no email)"}</p>
                    <p className="text-sm text-white/55">{u.display_name || "no name set"}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {premium ? <Badge tone="accent">{u.premium_lifetime ? "premium · lifetime" : "premium"}</Badge> : <Badge>free</Badge>}
                    {premium && u.premium_label ? <Badge>{u.premium_label}</Badge> : null}
                    {!u.email_confirmed ? <Badge tone="warn">unconfirmed</Badge> : null}
                    {u.roles.map((r) => (
                      <Badge key={r} tone="success">
                        {r.replace("_", " ")}
                      </Badge>
                    ))}
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                  <Item k="joined" v={formatDate(u.created_at)} />
                  <Item k="last in" v={formatDate(u.last_sign_in_at)} />
                  <Item k="papers" v={String(u.papers)} />
                  <Item k="premium until" v={u.premium_lifetime ? "forever" : premium ? formatDate(u.premium_until) : "—"} />
                </dl>
                {u.providers?.length ? <p className="label mt-3 text-white/35">signs in with {u.providers.join(", ")}</p> : null}
                <details className="group mt-4 border-t border-white/10 pt-4">
                  <summary className="text-sm font-semibold text-c6">
                    <span className="group-open:hidden">+ grant premium</span>
                    <span className="hidden group-open:inline">− grant premium</span>
                  </summary>
                  <ActionForm action={grantPremiumAction} className="mt-3 flex flex-wrap items-end gap-3">
                    <input type="hidden" name="user_id" value={u.id} />
                    <DurationFields idPrefix={`g-${u.id}`} />
                    <div className="min-w-[160px] flex-1">
                      <label htmlFor={`gnote-${u.id}`} className="text-[13px] font-semibold">
                        why (optional)
                      </label>
                      <Input id={`gnote-${u.id}`} name="note" maxLength={500} placeholder="e.g. school deal" className="mt-1.5" />
                    </div>
                    <SubmitButton pendingLabel="granting…">grant</SubmitButton>
                    <p className="basis-full text-[13px] text-white/45">timed premium stacks after any premium they have. for many people at once, use free premium.</p>
                  </ActionForm>
                  {premium ? (
                    <ActionForm action={revokePremiumAction} className="mt-3">
                      <input type="hidden" name="user_id" value={u.id} />
                      <SubmitButton variant="ghost" size="sm" pendingLabel="removing…">
                        remove free / manual premium
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {page > 0 || hasNext ? (
        <nav aria-label="pages" className="mt-6 flex items-center justify-between">
          {page > 0 ? (
            <Link href={href(page - 1)} className={buttonClass("secondary", "sm")}>
              ← newer
            </Link>
          ) : (
            <span />
          )}
          <span className="label text-white/45">page {page + 1}</span>
          {hasNext ? (
            <Link href={href(page + 1)} className={buttonClass("secondary", "sm")}>
              older →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="label text-white/45">{k}</dt>
      <dd className="mt-0.5">{v}</dd>
    </div>
  );
}
