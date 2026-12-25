/**
 * Works out what a past paper PDF is from its name and the folders it sits in.
 * Handles board names (0580_s23_qp_42.pdf, 4ma1-1h-que-20230519.pdf), and names people type ("WBS11 January 2024.pdf").
 * Pure, so the browser, the server and the tests share it. It never guesses: what it can't read stays null.
 */
export type FileKind = "question_paper" | "mark_scheme" | "insert" | "examiner_report" | "grade_thresholds" | "other";
export type Series = "Jan" | "Feb/Mar" | "May/Jun" | "Oct/Nov";
export type ParsedName = { code: string | null; year: number | null; series: Series | null; kind: FileKind; paper: string | null; variant: string | null };

export const SERIES: readonly Series[] = ["Jan", "Feb/Mar", "May/Jun", "Oct/Nov"];
export const KIND_LABEL: Record<FileKind, string> = {
  question_paper: "question paper",
  mark_scheme: "mark scheme",
  insert: "insert / booklet",
  examiner_report: "examiner report",
  grade_thresholds: "grade boundaries",
  other: "other",
};

/** Edexcel International A Level units, by the letters after the W, to our syllabus code. */
const UNIT_SYLLABUS: Record<string, string> = {
  AC: "YAC11", BI: "YBI11", BS: "YBS11", CH: "YCH11", EC: "YEC11", FR: "YFR01", IT: "YIT11", LA: "YLA11",
  MA: "YMA01", FM: "YMA01", ME: "YMA01", ST: "YMA01", DM: "YMA01", PH: "YPH11", PS: "YPS01", SP: "YSP01",
};

const CAIE_KIND: Record<string, FileKind> = { qp: "question_paper", ms: "mark_scheme", in: "insert", sf: "insert", pm: "insert", er: "examiner_report", gt: "grade_thresholds" };
const CAIE_SERIES: Record<string, Series> = { s: "May/Jun", w: "Oct/Nov", m: "Feb/Mar" };

const fullYear = (yy: string) => 2000 + Number(yy);

function kindOf(text: string): FileKind | null {
  if (/\b(ms|msc|rms|mark ?schemes?|markscheme|marking ?scheme|answers?)\b/i.test(text)) return "mark_scheme";
  if (/\b(source ?booklets?|booklets?|inserts?|extracts?|pre ?release|resource|data ?booklet)\b/i.test(text)) return "insert";
  if (/\b(examiners?'? ?reports?|er|pef)\b/i.test(text)) return "examiner_report";
  if (/\b(grade ?(boundaries|thresholds)|gt)\b/i.test(text)) return "grade_thresholds";
  if (/\b(qp|que|question ?papers?)\b/i.test(text)) return "question_paper";
  return null;
}

function seriesOf(text: string): Series | null {
  if (/\b(may|june?)\b|\bsummer\b/i.test(text)) return "May/Jun";
  if (/\b(oct(ober)?|nov(ember)?|winter)\b/i.test(text)) return "Oct/Nov";
  if (/\b(feb(ruary)?|mar(ch)?)\b/i.test(text)) return "Feb/Mar";
  if (/\bjan(uary)?\b/i.test(text)) return "Jan";
  return null;
}

/** The exam a date in an Edexcel file name belongs to. Mark schemes carry the results date, which comes later. */
function examOf(date: string, kind: FileKind): { year: number; series: Series } | null {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6));
  if (year < 1990 || month < 1 || month > 12) return null;
  if (kind === "mark_scheme" || kind === "examiner_report") {
    if (month === 1) return { year: year - 1, series: "Oct/Nov" };
    if (month <= 4) return { year, series: "Jan" };
    if (month <= 9) return { year, series: "May/Jun" };
    return { year, series: "Oct/Nov" };
  }
  if (month <= 2) return { year, series: "Jan" };
  if (month <= 8) return { year, series: "May/Jun" };
  return { year, series: "Oct/Nov" };
}

/** "0?1HR" → paper 1H, variant R. */
function splitPaper(raw: string): { paper: string; variant: string | null } | null {
  const m = /^0?([1-9])([A-QS-Z]?)(R?)$/i.exec(raw);
  return m ? { paper: `${m[1]}${m[2]!.toUpperCase()}`, variant: m[3] ? "R" : null } : null;
}

export function parsePaperName(fileName: string, folders: readonly string[] = []): ParsedName {
  const base = fileName.replace(/\.pdf$/i, "").trim();

  // Cambridge: 0580_s23_qp_42
  const c = /(?:^|[^0-9])(\d{4})[ _-]([swm])(\d{2})[ _-](qp|ms|in|sf|pm|er|gt)(?:[ _-]?(\d)(\d)?)?(?![0-9])/i.exec(base);
  if (c) {
    return { code: c[1]!, year: fullYear(c[3]!), series: CAIE_SERIES[c[2]!.toLowerCase()]!, kind: CAIE_KIND[c[4]!.toLowerCase()]!, paper: c[5] ?? null, variant: c[6] ?? null };
  }

  const words = (s: string) => s.replace(/[_\-–—.()[\]/,]+/g, " ").replace(/\s+/g, " ");
  const name = words(base);
  const path = folders.map(words);
  // Nearest folder first: "WBS11 / 2024 / January / paper.pdf".
  const places = [name, ...[...path].reverse()];
  const look = <T,>(f: (s: string) => T | null): T | null => {
    for (const p of places) {
      const v = f(p);
      if (v !== null) return v;
    }
    return null;
  };

  const kind = look(kindOf) ?? "question_paper";
  const out: ParsedName = { code: null, year: null, series: null, kind, paper: null, variant: null };

  // Edexcel International A Level unit: WMA11, WBS11/01, WMA11 01A
  const unit = look((s) => {
    const m = /\bW([A-Z]{2})(\d{2})\b(?: 0?1([ARU])?\b)?/i.exec(s);
    return m && UNIT_SYLLABUS[m[1]!.toUpperCase()] ? m : null;
  });
  // Edexcel International GCSE: 4MA1 1H, 4ch1 1cr, 4EA1 01R
  const gcse = unit ? null : look((s) => /\b(4[A-Z]{2}[01])\b(?: (0?[1-9][A-Z]{0,2})\b)?/i.exec(s));
  if (unit) {
    out.code = UNIT_SYLLABUS[unit[1]!.toUpperCase()]!;
    out.paper = `W${unit[1]!.toUpperCase()}${unit[2]}`;
    out.variant = unit[3]?.toUpperCase() ?? null;
  } else if (gcse) {
    out.code = gcse[1]!.toUpperCase();
    const p = gcse[2] ? splitPaper(gcse[2]) : null;
    if (p) Object.assign(out, p);
  } else {
    // A Cambridge code on its own, but never a year.
    out.code = look((s) => [...s.matchAll(/\b(\d{4})\b/g)].map((m) => m[1]!).find((n) => !/^(19[89]\d|20[0-4]\d)$/.test(n)) ?? null);
  }

  const date = /\b(20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\b/.exec(name)?.[1];
  const exam = date ? examOf(date, kind) : null;
  if (exam) Object.assign(out, exam);
  else {
    out.year = look((s) => {
      const y = [...s.matchAll(/\b(20[0-4]\d)\b/g)].map((m) => Number(m[1])).find((n) => String(n) !== out.code);
      return y ?? null;
    });
    out.series = look(seriesOf);
  }

  if (!out.paper) {
    const m = /\b(?:paper|p|unit) ?0?([1-9])([0-9A-Z])?(R)?\b/i.exec(name);
    if (m) {
      const cambridge = /^\d{4}$/.test(out.code ?? "");
      out.paper = cambridge || !m[2] || /\d/.test(m[2]) || /r/i.test(m[2]) ? m[1]! : `${m[1]}${m[2].toUpperCase()}`;
      if (cambridge && m[2] && /\d/.test(m[2])) out.variant = m[2];
      else if (!cambridge && (m[3] || /^r$/i.test(m[2] ?? ""))) out.variant = "R";
    }
    const v = /\b(?:v|variant) ?([1-9])\b/i.exec(name);
    if (v && !out.variant) out.variant = v[1]!;
  }
  return out;
}

/** What still has to be filled in before students can see it. */
export function missingDetails(p: { syllabus_id?: string | null; year: number | null; series: string | null }): string[] {
  return [!p.syllabus_id ? "subject" : null, !p.year ? "year" : null, !p.series ? "session" : null].filter((x): x is string => x !== null);
}
