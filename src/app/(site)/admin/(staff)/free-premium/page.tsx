import { Textarea, Input } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader, AdminOnly } from "@/features/admin/AdminHeader";
import { invitePremiumAction, revokeInviteAction, revokePremiumAction } from "@/features/admin/actions";
import { DurationFields } from "@/features/admin/DurationFields";
import { friendlyDbError } from "@/lib/action-state";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDate } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Free premium" };

type Grant = { user_id: string; email: string; display_name: string | null; label: string | null; since: string | null; until: string | null; lifetime: boolean };
type Invite = { id: string; email: string; days: number | null; label: string | null; created_at: string };

export default async function FreePremiumPage() {
  const account = await requireStaff("/admin/free-premium");
  if (!isStaff(account, ["admin"])) {
    return (
      <>
        <AdminHeader section="free premium" title="free premium" />
        <AdminOnly what="free premium" />
      </>
    );
  }

  const supabase = await createClient();
  const [grants, invites] = await Promise.all([
    supabase.rpc("admin_list_grants"),
    supabase
      .from("premium_invites")
      .select("id, email, days, label, created_at")
      .is("claimed_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .limit(500),
  ]);
  const grantRows = (grants.data ?? []) as Grant[];
  const inviteRows = (invites.data ?? []) as Invite[];
  const loadError = grants.error ?? invites.error;

  return (
    <>
      <AdminHeader section="free premium" title="free premium">
        give premium for free: your students, a school, or a trial. paste emails, pick how long. people already on
        papawiz get it right away; everyone else gets it when they sign up and confirm that email.
      </AdminHeader>

      <section aria-labelledby="give" className="mt-8 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-6">
        <h2 id="give" className="font-display text-2xl font-bold lowercase">
          🎁 give premium
        </h2>
        <ActionForm action={invitePremiumAction} className="mt-4 flex flex-wrap items-end gap-3">
          <div className="basis-full">
            <label htmlFor="inv-emails" className="text-[13px] font-semibold">
              email addresses
            </label>
            <Textarea id="inv-emails" name="emails" required placeholder={"one per line, or separated by commas\nstudent1@gmail.com\nstudent2@gmail.com"} className="mt-1.5" />
          </div>
          <DurationFields idPrefix="inv" defaultDuration="365" />
          <div className="min-w-[160px] flex-1">
            <label htmlFor="inv-note" className="text-[13px] font-semibold">
              note (optional, only admins see it)
            </label>
            <Input id="inv-note" name="note" maxLength={500} placeholder="e.g. paid in cash" className="mt-1.5" />
          </div>
          <SubmitButton pendingLabel="giving…">give premium</SubmitButton>
          <p className="basis-full text-[13px] text-white/45">
            &ldquo;custom days&rdquo; is only used when you pick &ldquo;custom number of days&rdquo;. timed premium stacks after any premium they already have.
          </p>
        </ActionForm>
      </section>

      {loadError ? (
        <Notice tone="danger" role="alert" className="mt-6">
          {friendlyDbError(loadError, "couldn't load the lists just now. refresh in a minute.")}
        </Notice>
      ) : null}

      <section aria-labelledby="has" className="mt-10">
        <h2 id="has" className="font-display text-2xl font-bold lowercase">
          has free premium now <span className="text-white/40">({grantRows.length})</span>
        </h2>
        {grantRows.length === 0 ? (
          <p className="mt-4 text-white/55">nobody yet.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
            {grantRows.map((g, i) => (
              <li key={`${g.user_id}-${i}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 px-4 py-3">
                <div className="min-w-0">
                  <p className="break-all font-semibold">{g.email}</p>
                  <p className="text-sm text-white/55">
                    {g.display_name || "no name"} · {g.lifetime ? "forever" : `until ${formatDate(g.until)}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {g.lifetime ? <Badge tone="accent">lifetime</Badge> : null}
                  {g.label ? <Badge>{g.label}</Badge> : null}
                  <ActionForm action={revokePremiumAction}>
                    <input type="hidden" name="user_id" value={g.user_id} />
                    <SubmitButton variant="ghost" size="sm" pendingLabel="removing…">
                      remove premium
                    </SubmitButton>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="waiting" className="mt-10">
        <h2 id="waiting" className="font-display text-2xl font-bold lowercase">
          waiting for sign-up <span className="text-white/40">({inviteRows.length})</span>
        </h2>
        {inviteRows.length === 0 ? (
          <p className="mt-4 text-white/55">no open invites.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
            {inviteRows.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 px-4 py-3">
                <div className="min-w-0">
                  <p className="break-all font-semibold">{v.email}</p>
                  <p className="text-sm text-white/55">
                    {v.days === null ? "lifetime" : `${v.days} days`} · invited {formatDate(v.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {v.label ? <Badge>{v.label}</Badge> : null}
                  <ActionForm action={revokeInviteAction}>
                    <input type="hidden" name="invite_id" value={v.id} />
                    <SubmitButton variant="ghost" size="sm" pendingLabel="cancelling…">
                      cancel invite
                    </SubmitButton>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
