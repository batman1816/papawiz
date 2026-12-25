import { z } from "zod";

export const CONTACT_TOPICS = ["general", "billing", "content", "copyright", "bug", "other"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const TOPIC_LABELS: Record<ContactTopic, string> = {
  general: "general question",
  billing: "premium or a payment",
  content: "a question looks wrong",
  copyright: "copyright",
  bug: "something's broken",
  other: "something else",
};

/** What to write, shown under the message box for the chosen topic. */
export const TOPIC_HINTS: Record<ContactTopic, string> = {
  general: "to delete your account, write from the email address on the account.",
  billing: "already paid? add the transaction ID.",
  content: "🧐 tell us the subject, paper and question number.",
  copyright: "tell us who you are, what it is and where you saw it.",
  bug: "🐛 tell us what you pressed and what happened.",
  other: "",
};

/** Already typed for people who press "message us" to get premium while online payment isn't ready. */
export const PREMIUM_MESSAGE = "I'd like to get premium. How do I pay?";

/** Mirrors the checks on contact_messages. */
export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "tell us your name.")
    .max(100, "keep your name under 100 characters.")
    .refine((s) => !/[\r\n]/.test(s), "keep your name on one line."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: "that email doesn't look right. we need it to reply." }).max(254, "that email is too long.")),
  topic: z.enum(CONTACT_TOPICS, { error: "pick a topic." }),
  message: z
    .string()
    .trim()
    .min(10, "say a little more (10 characters at least).")
    .max(5000, "that's over 5,000 characters. trim it a bit, or send two messages."),
});

export const CONTACT_FIELDS = ["name", "email", "topic", "message"] as const;

export function isTopic(v: unknown): v is ContactTopic {
  return typeof v === "string" && (CONTACT_TOPICS as readonly string[]).includes(v);
}
