import { z } from "zod";

const id = z.guid("that id doesn't look right. refresh the page.");
const note = z.string().trim().max(500, "notes can be up to 500 characters.");

export const decideRequestSchema = z.object({
  request_id: id,
  decision: z.enum(["approve", "reject"], { error: "choose approve or reject." }),
  note,
});

export const grantPremiumSchema = z.object({
  user_id: id,
  days: z.coerce
    .number({ error: "enter a number of days." })
    .int("whole days only.")
    .min(1, "at least 1 day.")
    .max(3660, "10 years (3660 days) max."),
  note,
});

export const messageStatusSchema = z.object({
  message_id: id,
  status: z.enum(["new", "read", "closed"], { error: "unknown status." }),
});

export const reviewQuestionSchema = z.object({
  question_id: id,
  decision: z.enum(["approve", "reject"], { error: "choose approve or reject." }),
});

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
