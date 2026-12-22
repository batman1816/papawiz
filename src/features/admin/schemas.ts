import { z } from "zod";
import { typedNumberMatches } from "@/features/reports/review";

const id = z.guid("that id doesn't look right. refresh the page.");
const note = z.string().trim().max(500, "notes can be up to 500 characters.");

export const decideRequestSchema = z.object({
  request_id: id,
  decision: z.enum(["approve", "reject"], { error: "choose approve or reject." }),
  note,
});

export const DURATIONS = [
  { value: "7", label: "7-day trial" },
  { value: "14", label: "14-day trial" },
  { value: "30", label: "1 month" },
  { value: "90", label: "3 months" },
  { value: "180", label: "6 months" },
  { value: "365", label: "1 year" },
  { value: "lifetime", label: "lifetime (never ends)" },
  { value: "custom", label: "custom number of days" },
] as const;

const label = z.string().trim().max(80, "labels can be up to 80 characters.");

const durationFields = {
  duration: z.enum(DURATIONS.map((d) => d.value) as [string, ...string[]], { error: "choose how long." }),
  custom_days: z.string().trim().optional(),
};

/** "lifetime" -> null; a preset or custom number of days -> that number. */
function resolveDays(d: { duration: string; custom_days?: string | undefined }, ctx: z.RefinementCtx): number | null {
  if (d.duration === "lifetime") return null;
  const raw = d.duration === "custom" ? (d.custom_days ?? "") : d.duration;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 3660) {
    ctx.addIssue({ code: "custom", message: "days must be a whole number from 1 to 3660.", path: ["custom_days"] });
    return null;
  }
  return n;
}

export const grantPremiumSchema = z
  .object({ user_id: id, ...durationFields, label, note })
  .transform((d, ctx) => ({ user_id: d.user_id, days: resolveDays(d, ctx), label: d.label, note: d.note }));

export function parseEmails(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

export const invitePremiumSchema = z
  .object({ emails: z.string().max(40000, "that list is too long."), ...durationFields, label, note })
  .transform((d, ctx) => {
    const emails = parseEmails(d.emails);
    if (emails.length === 0) ctx.addIssue({ code: "custom", message: "add at least one email address.", path: ["emails"] });
    if (emails.length > 500) ctx.addIssue({ code: "custom", message: "500 emails at a time, max.", path: ["emails"] });
    return { emails, days: resolveDays(d, ctx), label: d.label, note: d.note };
  });

export const revokePremiumSchema = z.object({ user_id: id });
export const revokeInviteSchema = z.object({ invite_id: id });

export const messageStatusSchema = z.object({
  message_id: id,
  status: z.enum(["new", "read", "closed"], { error: "unknown status." }),
});

export const restoreQuestionSchema = z.object({ question_id: id });

/**
 * Approve or reject every question in the current review filter. `expected` is the number the person saw; past 100 they
 * must also type it. The database checks `expected` again, so a list that moved changes nothing.
 */
export const bulkReviewSchema = z
  .object({
    action: z.enum(["approve", "reject"], { error: "choose approve or reject." }),
    board: z.guid().optional(),
    subject: z.guid().optional(),
    paper: z.guid().optional(),
    reason: z.string().regex(/^[a-z0-9_]{1,60}$/, "that reason doesn't look right.").optional(),
    expected: z.coerce.number({ error: "something's off with the count. reload the page." }).int().min(1, "there's nothing to change in this filter.").max(5000, "5,000 at a time at most: narrow the filter first."),
    typed: z.string().trim().max(12).optional(),
    label: z.string().trim().max(300).default(""),
  })
  .superRefine((d, ctx) => {
    if (d.expected > 100 && !typedNumberMatches(d.typed ?? "", d.expected)) {
      ctx.addIssue({ code: "custom", path: ["typed"], message: `type ${d.expected} to confirm. that many questions change at once.` });
    }
  });

export const reviewOneSchema = z.object({
  question_id: id,
  decision: z.enum(["approve", "reject"], { error: "choose approve or reject." }),
});

export const undoBatchSchema = z.object({ batch_id: id });

export const reviewItemSchema = z.object({
  item_id: id,
  outcome: z.enum(["resolved", "dismissed"], { error: "choose resolve or dismiss." }),
});

export const claimSchema = z.object({
  code: z.string().trim().min(4, "enter the code you were given.").max(200, "that code is too long."),
});

// ---- settings ----------------------------------------------------------------------------

const amount = (what: string, max: number) =>
  z.coerce
    .number({ error: `enter the ${what} price as a number.` })
    .int(`whole taka only for the ${what} price.`)
    .min(1, `the ${what} price must be at least 1.`)
    .max(max, `the ${what} price looks too big.`);

export const pricesSchema = z
  .object({
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "currency is a 3-letter code like BDT."),
    monthly: amount("monthly", 100_000),
    yearly: amount("yearly", 1_000_000),
    confirmed_by_owner: z.boolean(),
  })
  .refine((p) => p.yearly >= p.monthly, { message: "the yearly price can't be less than the monthly price.", path: ["yearly"] });

export const paymentMethodSchema = z.object({
  id: z.string().trim().regex(/^[a-z_]{2,20}$/, "id must be 2-20 lowercase letters or _ (like bkash)."),
  name: z.string().trim().min(1, "name is missing.").max(40, "name is too long (40 max)."),
  account: z.string().trim().max(60, "account is too long (60 max)."),
  kind: z.string().trim().max(40, "kind is too long (40 max)."),
});

export const paymentSchema = z
  .object({
    methods: z.array(paymentMethodSchema).max(8, "8 payment methods max."),
    instructions: z.string().trim().max(1000, "instructions can be up to 1000 characters."),
  })
  .refine((p) => new Set(p.methods.map((m) => m.id)).size === p.methods.length, {
    message: "two methods have the same id. each id must be different.",
    path: ["methods"],
  });

export const noticeSchema = z.object({
  text: z
    .string()
    .trim()
    .max(300, "keep the notice under 300 characters.")
    .refine((s) => !/[\r\n]/.test(s), "keep the notice on one line."),
});

/** Payment method rows from parallel form fields; fully blank rows are dropped. */
export function methodRowsFromForm(form: FormData) {
  const col = (k: string) => form.getAll(k).map((v) => (typeof v === "string" ? v : ""));
  const ids = col("method_id");
  const names = col("method_name");
  const accounts = col("method_account");
  const kinds = col("method_kind");
  const n = Math.max(ids.length, names.length, accounts.length, kinds.length);
  const rows: { id: string; name: string; account: string; kind: string }[] = [];
  for (let i = 0; i < n; i += 1) {
    const row = { id: ids[i] ?? "", name: names[i] ?? "", account: accounts[i] ?? "", kind: kinds[i] ?? "" };
    if (Object.values(row).every((v) => v.trim() === "")) continue;
    rows.push(row);
  }
  return rows;
}

/** One readable line per problem, e.g. "method 2: id must be ...". */
export function settingsIssues(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const [first, index] = issue.path;
    if (first === "methods" && typeof index === "number") return `method ${index + 1}: ${issue.message}`;
    return issue.message;
  });
  return Array.from(new Set(lines)).join(" ");
}
