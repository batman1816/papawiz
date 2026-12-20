import { z } from "zod";

const noLineBreaks = (s: string) => !/[\r\n]/.test(s);

/** The premium request form. Mirrors the checks on subscription_requests. */
export const upgradeSchema = z.object({
  period: z.enum(["monthly", "yearly"], { error: "pick monthly or yearly." }),
  method: z.string().regex(/^[a-z_]{2,20}$/, "pick how you paid."),
  transaction_ref: z
    .string()
    .trim()
    .min(4, "the transaction ID is at least 4 characters. check your SMS or app.")
    .max(64, "that's too long for a transaction ID (64 characters max).")
    .refine(noLineBreaks, "keep the transaction ID on one line."),
  payer_account: z
    .string()
    .trim()
    .max(40, "keep it under 40 characters (just the number or account).")
    .refine(noLineBreaks, "keep it on one line."),
  note: z.string().trim().max(500, "notes can be up to 500 characters."),
});

export type UpgradeInput = z.infer<typeof upgradeSchema>;

export const UPGRADE_FIELDS = ["period", "method", "transaction_ref", "payer_account", "note"] as const;

export const requestIdSchema = z.guid("that request id doesn't look right.");
