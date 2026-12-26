/** The rules and the clock of a mock exam. Pure, so it can be tested. Times are milliseconds since 1970. */
export type EndReason = "finished" | "time_up" | "left_fullscreen";

/** A mock as the database describes it. */
export type MockRow = {
  id: string; paper_key: string; started_at: string; minutes: number; total_marks: number; ended_at: string | null; end_reason: EndReason | null; mark: number | null;
  /** The server's clock when it answered. A plain row from the table has none. */
  now?: string;
};
export type Mock = {
  id: string;
  /** The paper it belongs to. */
  key: string;
  start: number;
  /** When its time is over. */
  end: number;
  minutes: number;
  marks: number;
  /** Null while it runs. */
  ended: number | null;
  reason: EndReason | null;
  /** What the student gave themselves. */
  mark: number | null;
  /** The server's clock when it told us this. */
  now: number;
};

export function toMock(row: MockRow, now = Date.now()): Mock {
  const start = Date.parse(row.started_at);
  return {
    id: row.id, key: row.paper_key, start, end: start + row.minutes * 60_000, minutes: row.minutes, marks: row.total_marks,
    ended: row.ended_at ? Date.parse(row.ended_at) : null, reason: row.end_reason, mark: row.mark, now: row.now ? Date.parse(row.now) : now,
  };
}

/** What both clocks of the device said at the moment the server told us its time. */
export type Sync = { server: number; date: number; perf: number };

/**
 * The server's time now. A device has two clocks that go wrong in different ways: `performance.now()` can stand still while a
 * laptop sleeps, and `Date.now()` jumps when someone changes the clock. The one that moved most counts until we asked the server again.
 */
export const serverNow = (sync: Sync, date: number, perf: number) => sync.server + Math.max(perf - sync.perf, date - sync.date);

/** The two clocks disagree: time to ask the server. */
export const drifted = (sync: Sync, date: number, perf: number) => Math.abs(date - sync.date - (perf - sync.perf)) > 2000;

const two = (n: number) => String(n).padStart(2, "0");

/** "1:29:05" or "29:05", from whole seconds. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}

/** "2h 30m", "45m" */
export function lengthText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : "", m || !h ? `${m}m` : ""].filter(Boolean).join(" ");
}

/** How long the student worked: "1h 12m", "12m 5s", "38s". */
export function timeUsed({ start, ended, end }: Pick<Mock, "start" | "ended" | "end">): string {
  const s = Math.max(0, Math.round(((ended ?? end) - start) / 1000));
  if (s < 60) return `${s}s`;
  if (s >= 3600) return lengthText(Math.floor(s / 60));
  return `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ""}`;
}
