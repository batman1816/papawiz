import Link from "next/link";
import { Badge, Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader } from "@/features/admin/AdminHeader";
import { setMessageStatusAction } from "@/features/admin/actions";
import { TOPIC_LABELS, isTopic } from "@/features/contact/schemas";
import { isStaff, requireStaff } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format-date";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Messages" };

type MessageRow = {
  id: string;
  user_id: string | null;
  name: string;
  email: string;
  topic: string;
  message: string;
  status: "new" | "read" | "closed";
  created_at: string;
};

const FILTERS = ["new", "read", "closed", "all"] as const;
type Filter = (typeof FILTERS)[number];

const NEXT_STEPS: Record<MessageRow["status"], { status: MessageRow["status"]; label: string }[]> = {
  new: [
    { status: "read", label: "mark read" },
    { status: "closed", label: "close" },
  ],
  read: [
    { status: "closed", label: "close" },
    { status: "new", label: "mark new" },
  ],
  closed: [{ status: "new", label: "reopen" }],
};

export default async function AdminMessagesPage({ searchParams }: { searchParams: SearchParams }) {
  const account = await requireStaff("/admin/messages");
  const sp = await searchParams;
  const raw = first(sp.status);
  const filter: Filter = FILTERS.includes(raw as Filter) ? (raw as Filter) : "new";

  const supabase = await createClient();
  let query = supabase
    .from("contact_messages")
    .select("id,user_id,name,email,topic,message,status,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (filter !== "all") query = query.eq("status", filter);
  const { data, error } = await query;
  const messages = (data ?? []) as MessageRow[];
  const isAdmin = isStaff(account, ["admin"]);

  return (
    <>
      <AdminHeader section="messages" title="messages">
        press the email address to reply{isAdmin ? ", then close the message" : ""}.
      </AdminHeader>

      <nav aria-label="filter messages" className="mt-8 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={f === "new" ? "/admin/messages" : `/admin/messages?status=${f}`}
            aria-current={filter === f ? "page" : undefined}
            className={cn(
              "rounded-full border inline-flex min-h-10 items-center px-4 text-sm font-semibold transition-colors",
              filter === f ? "border-white bg-white text-black" : "border-white/15 text-white/70 hover:bg-white/5 hover:text-white",
            )}
          >
            {f}
          </Link>
        ))}
      </nav>

      {error ? (
        <Notice tone="danger" role="alert" className="mt-6">
          couldn&apos;t load messages just now. refresh in a minute.
        </Notice>
      ) : messages.length === 0 ? (
        <p className="mt-6 rounded-3xl border border-dashed border-white/15 px-6 py-10 text-center text-white/60">
          {filter === "new" ? "no new messages." : `no ${filter === "all" ? "" : `${filter} `}messages.`}
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {messages.map((m) => (
            <li key={m.id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{m.name}</p>
                  <a href={`mailto:${m.email}`} className="inline-block break-all py-2 text-sm text-c6 underline-offset-4 hover:underline">
                    {m.email}
                  </a>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={m.topic === "copyright" ? "danger" : m.topic === "billing" ? "accent" : "neutral"}>
                    {isTopic(m.topic) ? TOPIC_LABELS[m.topic] : m.topic}
                  </Badge>
                  <Badge tone={m.status === "new" ? "warn" : m.status === "read" ? "neutral" : "success"}>{m.status}</Badge>
                  {m.user_id ? <Badge>signed in</Badge> : null}
                </div>
              </div>
              <p className="mt-4 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-white/85">{m.message}</p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                <p className="text-[13px] text-white/45">{formatDateTime(m.created_at)}</p>
                {isAdmin ? <ActionForm action={setMessageStatusAction} className="flex flex-wrap items-center justify-end gap-2">
                  <input type="hidden" name="message_id" value={m.id} />
                  {NEXT_STEPS[m.status].map((s) => (
                    <SubmitButton key={s.status} name="status" value={s.status} variant="secondary" size="sm" pendingLabel="saving…">
                      {s.label}
                    </SubmitButton>
                  ))}
                </ActionForm> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
