type DbError = { code?: string; message?: string } | null | undefined;

/** Messages our own functions raise on purpose: clear, short and safe to show. */
const PLAIN = new Set([
  "you already reported this question",
  "you can send 40 reports a day",
  "the note is too long",
  "pick what is wrong",
  "marks must be whole numbers from 0 to 100",
  "the question must be worth 1 to 100 marks",
  "that part is not markable",
  "no open reports there",
  "too many at once: narrow the filter",
  "that batch is too old or gone",
  "that batch was already undone",
  "nothing to change",
]);

/** One friendly sentence for a database error. `fallback` says what we were trying to do. */
export function reportErrorText(error: DbError, fallback = "something went wrong on our side. try again in a minute."): string {
  if (!error) return fallback;
  const msg = (error.message ?? "").trim();
  switch (error.code) {
    case "23505":
      return "you already reported this one. we're looking at it 🙏";
    case "53400":
      return "that's 40 reports in a day, the most we take. try again tomorrow.";
    case "P0002":
      return msg === "no open reports there" ? "someone already dealt with those reports. refresh the page." : "we can't find that question anymore.";
    case "RVCNT":
      return `the list changed while you looked (${msg.replace(/^the list changed: /, "")}). reload and check the number again.`;
    case "42501":
      return msg === "sign in first" ? "your session ran out. sign in again and retry." : "that's for the papawiz team only.";
    case "22023":
      return PLAIN.has(msg) ? `${msg}.` : "check what you entered and try again.";
    default:
      return msg === "sign in first" || error.code === "PGRST301" ? "your session ran out. sign in again and retry." : fallback;
  }
}
