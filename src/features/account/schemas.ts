import { z } from "zod";
import { COUNTRY_CODES } from "./countries";

const oneLine = (s: string) => !/[\r\n\t]/.test(s);

/** Empty text means "clear it" (stored as null). */
export const profileSchema = z.object({
  display_name: z
    .string()
    .trim()
    .max(60, "keep your name under 60 characters.")
    .refine(oneLine, "keep it on one line."),
  institution: z
    .string()
    .trim()
    .max(100, "keep it under 100 characters (it has to fit on the paper).")
    .refine(oneLine, "keep it on one line."),
  country_code: z
    .string()
    .trim()
    .toUpperCase()
    .refine((c) => c === "" || COUNTRY_CODES.has(c), "pick a country from the list."),
});

export type ProfileInput = z.infer<typeof profileSchema>;
export const PROFILE_FIELDS = ["display_name", "institution", "country_code"] as const;
