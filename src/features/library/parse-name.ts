/**
 * Works out what a past paper PDF is from its name and the folders it sits in.
 * Handles board names (0580_s23_qp_42.pdf, 4ma1-1h-que-20230519.pdf), names people type ("WBS11 January 2024.pdf"), and folders
 * that hold the rest ("Edexcel IGCSE Physics / 2023 / June / Paper 1P QP.pdf").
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

/** The one answer, or null when there is none or more than one. */
function only<T>(all: Iterable<T>): T | null {
  const set = new Set(all);
  return set.size === 1 ? [...set][0]! : null;
}

// ---------------------------------------------------------------------------------------------
// Tidying a name

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|may|june?|oct(?:ober)?|nov(?:ember)?";
const MONTH_AFTER = new RegExp(`(\\d)(?=(?:${MONTH})\\b)`, "gi");
const MONTH_BEFORE = new RegExp(`\\b(${MONTH})(?=\\d)`, "gi");
const words = (s: string) =>
  s.replace(/['’`]/g, "").replace(/([a-z])(?=[A-Z])/g, "$1 ").replace(/[_\-–—.()[\]{}/,+&]+/g, " ").replace(MONTH_AFTER, "$1 ").replace(MONTH_BEFORE, "$1 ").replace(/\s+/g, " ").trim();

/** The name without its ending and without what a computer adds to a second copy: "x (1).pdf", "Copy of x.pdf", "x - Copy.pdf". */
export function tidyName(fileName: string): string {
  let name = fileName.trim();
  for (let before = ""; before !== name; ) {
    before = name;
    name = name.replace(/\.pdf$/i, "").replace(/^copy of /i, "").replace(/ ?\([1-9]\d?\)$/, "").replace(/[ _-]+copy$/i, "").trim();
  }
  return name || fileName;
}

// ---------------------------------------------------------------------------------------------
// What kind of file it is

const KIND_WORDS: ReadonlyArray<[FileKind, RegExp]> = [
  ["mark_scheme", /\b(mss?|msc|rms|mark ?schemes?|marking ?schemes?|answers?)\b/i],
  ["insert", /\b(booklets?|inserts?|extracts?|pre ?release|resource)\b/i],
  ["examiner_report", /\b(examiners? ?(reports?|feedback)|reports? on the exam\w*|er|pef|per(?= 20\d{6}\b))\b/i],
  ["grade_thresholds", /\b(grade ?(boundar(y|ies)|thresholds?)|gt)\b/i],
  ["question_paper", /\b(qps?|que|question ?papers?)\b/i],
];
/** Not a paper someone sat in that session. */
const NOT_A_PAPER = /\b(specimen|sample assessment|sams|specification(?! [ab]\b)|model answers?|worked solutions?|exemplars?|formula\w* (?:sheet|book\w*|list)|transcripts?|timetable)\b/i;

const kindsIn = (s: string): FileKind[] => {
  const t = s.replace(/\b(?:question (?:paper )?(?:and )?)?answer ?book(?:let)?s?\b/gi, " que ");
  return KIND_WORDS.filter(([, re]) => re.test(t)).map(([k]) => k);
};

/** A folder with "papers and mark schemes" says nothing about one file in it. */
const kindOfFolder = (s: string) => only([...kindsIn(s), ...(/\b(?:past|exam) ?papers?\b/i.test(s) ? (["question_paper"] as const) : [])]);

function kindOf(name: string, folders: readonly string[]): FileKind {
  if (NOT_A_PAPER.test(name)) return "other";
  const own = kindsIn(name);
  if (own.length > 0) return only(own) ?? "other"; // a question paper and its mark scheme in one file
  return folders.map(kindOfFolder).find((k) => k !== null) ?? "question_paper";
}

// ---------------------------------------------------------------------------------------------
// Year and session

function seriesOf(text: string): Series | null {
  return only(
    ([
      ["May/Jun", /\b(may|june?|summer)\b/i],
      ["Oct/Nov", /\b(oct(ober)?|nov(ember)?|autumn)\b/i],
      ["Feb/Mar", /\b(feb(ruary)?|mar(ch)?)\b/i],
      ["Jan", /\bjan(uary)?\b/i],
    ] as Array<[Series, RegExp]>).filter(([, re]) => re.test(text)).map(([s]) => s),
  );
}

/** One year, or null: "2019 to 2024" and the school year "2023-24" don't say which. */
function yearOf(raw: string, text: string, code: string | null): number | null {
  const school = /\b20(\d\d) ?[-–/] ?(?:20)?(\d\d)\b/.exec(raw);
  if (school && Number(school[2]) === Number(school[1]) + 1) return null;
  return only([...text.matchAll(/\b(20[0-3]\d)\b/g)].map((m) => m[1]!).filter((y) => y !== code).map(Number));
}

const SHORT_YEAR = new RegExp(`\\b(?:${MONTH}|summer|autumn|winter) (\\d{2})\\b`, "gi");
const fullYear = (yy: string) => 2000 + Number(yy);

const LAST_EXAMS: Record<Series, number> = { Jan: 1, "Feb/Mar": 3, "May/Jun": 6, "Oct/Nov": 11 };
type Session = { year: number | null; series: Series | null };

/**
 * The exam a date in an Edexcel file name belongs to. Mark schemes carry the results date, which comes later and is not always
 * on time: a session named in the path wins when it ended up to three months before.
 */
function examOf(date: string, kind: FileKind, path: Session): Session | null {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6));
  if (kind === "mark_scheme" || kind === "examiner_report") {
    const late = path.year && path.series ? (year - path.year) * 12 + month - LAST_EXAMS[path.series] : -1;
    if (late >= 0 && late <= 3) return path;
    if (month === 1) return { year: year - 1, series: "Oct/Nov" };
    if (month <= 4) return { year, series: "Jan" };
    if (month <= 9) return { year, series: "May/Jun" };
    return { year, series: "Oct/Nov" };
  }
  if (month <= 2) return { year, series: "Jan" };
  if (month <= 4) return null; // no exams then, so the path has to say it
  if (month <= 8) return { year, series: "May/Jun" };
  return { year, series: "Oct/Nov" };
}

// ---------------------------------------------------------------------------------------------
// The subject, from a code

/**
 * Edexcel International A Level units, by the two letters and the first digit after the W, to our syllabus code.
 * WPH01, WMA01 and the like are the units of the specification before it: same subject, and their names tell them apart.
 */
const UNIT_SYLLABUS: Record<string, string> = {
  AC1: "YAC11", BI1: "YBI11", BS1: "YBS11", CH1: "YCH11", EC1: "YEC11", FR0: "YFR01", IT1: "YIT11", LA1: "YLA11", PH1: "YPH11",
  PS0: "YPS01", SP0: "YSP01", MA1: "YMA01", FM0: "YMA01", ME0: "YMA01", ST0: "YMA01", DM1: "YMA01",
  AC0: "YAC11", BI0: "YBI11", BS0: "YBS11", CH0: "YCH11", EC0: "YEC11", LA0: "YLA11", PH0: "YPH11", MA0: "YMA01", DM0: "YMA01",
};
/**
 * The International GCSE specification before ours, same subject. Its papers stand with ours, marked with their own code as the
 * variant: "Paper 1P (4PH0)". The two were examined side by side for a while, and grade boundaries are never shared.
 */
const EARLIER: Record<string, string> = {
  "4AC0": "4AC1", "4BI0": "4BI1", "4BS0": "4BS1", "4CH0": "4CH1", "4CM0": "4CM1", "4EA0": "4EA1", "4EB0": "4EB1", "4EC0": "4EC1", "4ET0": "4ET1",
  "4HB0": "4HB1", "4IT0": "4IT1", "4MA0": "4MA1", "4MB0": "4MB1", "4PH0": "4PH1", "4PM0": "4PM1",
};
/**
 * The UK units that schools abroad sat before there was an International A Level (last exams in 2018). They stand with the subject
 * under their own code: "6PH01", and for maths with the name everybody uses, "C4 (6666)".
 */
const UK_UNIT = /\b6(AC|BI|BS|CH|EC|PH|PS)(0[1-8])\b/gi;
const UK_SYLLABUS: Record<string, string> = { AC: "YAC11", BI: "YBI11", BS: "YBS11", CH: "YCH11", EC: "YEC11", PH: "YPH11", PS: "YPS01" };
export const UK_MATHS: Record<string, string> = {
  "6663": "C1", "6664": "C2", "6665": "C3", "6666": "C4", "6667": "FP1", "6668": "FP2", "6669": "FP3", "6671": "P1", "6672": "P2", "6673": "P3", "6674": "FP1", "6675": "FP2", "6676": "FP3",
  "6677": "M1", "6678": "M2", "6679": "M3", "6680": "M4", "6681": "M5", "6682": "M6", "6683": "S1", "6684": "S2", "6685": "S3", "6686": "S4", "6687": "S5", "6688": "S6", "6689": "D1", "6690": "D2", "6691": "S3",
};
const UK_LAST = 2018;
/** The award codes on Pearson's pages, AS (X) and A level (Y). We keep all maths units under one. */
const AWARD = /\b[XY](AC11|BI11|BS11|CH11|EC11|FR01|IT11|LA11?|PH11|PS01|SP01|MA01|FM01|PM01)\b(?: 0?([12])([ARU])?\b)?/gi;
/** Anything that looks like an Edexcel code, ours or not. */
const EDEXCEL_CODE = /\b(?:[WXY][A-Z]{2}\d{1,2}|[1-9][A-Z]{2}\d)\b/gi;
/** Other specifications under the same subject names: the modular International GCSE (units 4WM1H, awards 4XMAF) and double award science. */
export const OTHER_SPEC = /\bmodular\b|\b4[WX][A-Z]{1,3}\d?[A-Z]?\b|\b(?:double|single) award\b/i;

/** `earlier`: the code that stands there, when it is the one before ours. */
type Found = { code: string | null; paper: string | null; variant: string | null; earlier?: string };
const NOTHING: Found = { code: null, paper: null, variant: null };

/** The code in one name. Null: no code here, look further up. A `code` of null: there is something, but not one subject of ours. */
function codeIn(s: string): Found | null {
  const all = new Set([...s.matchAll(EDEXCEL_CODE)].map((m) => m[0].toUpperCase()));
  if (all.size > 1) for (const science of ["4SD0", "4SS0"]) all.delete(science); // printed on the same paper as 4PH1, 4CH1 and 4BI1

  const units = [...s.matchAll(/\bW([A-Z]{2})(\d)(\d)\b(?: 0?1([ARU])?\b)?/gi)];
  if (units.length > 0) {
    const code = only(units.map((m) => UNIT_SYLLABUS[(m[1]! + m[2]!).toUpperCase()] ?? null));
    const unit = only(units.map((m) => `W${m[1]}${m[2]}${m[3]}`.toUpperCase()));
    const said = only([...s.matchAll(/\bunit ?0?([1-9])/gi)].map((m) => m[1]!)); // "Unit 2 (WSP01)" contradicts itself
    if (!code || !unit || (said && said !== unit.slice(-1))) return { ...NOTHING, code };
    const alternative = units.map((m) => m[4]).find(Boolean) ?? /\bunit ?\d([ARU])\b/i.exec(s)?.[1] ?? (/\bunused\b/i.test(s) ? "U" : null);
    return { code, paper: unit, variant: alternative?.toUpperCase() ?? null };
  }
  const uk = [...s.matchAll(UK_UNIT)].map((m) => ({ code: UK_SYLLABUS[m[1]!.toUpperCase()]!, paper: m[0].toUpperCase() }));
  for (const m of s.matchAll(/\b(?:66[6-9]\d|600[12])\b/g)) if (UK_MATHS[m[0]] || m[0] < "6600") uk.push({ code: UK_MATHS[m[0]] ? "YMA01" : "YAC11", paper: m[0] });
  if (uk.length > 0) return { code: only(uk.map((u) => u.code)), paper: only(uk.map((u) => u.paper)), variant: null };
  const awards = [...s.matchAll(AWARD)];
  if (awards.length > 0 && awards.length === all.size) {
    const code = only(awards.map((m) => (/^(MA|FM|PM)/i.test(m[1]!) ? "YMA01" : /^LA/i.test(m[1]!) ? "YLA11" : `Y${m[1]!.toUpperCase()}`)));
    const law = code === "YLA11" ? awards.find((m) => m[2]) : undefined; // the only one with papers instead of units
    return { code, paper: law?.[2] ?? null, variant: law?.[3]?.toUpperCase() ?? null };
  }
  if (OTHER_SPEC.test(s)) return NOTHING;
  if (all.size === 0) {
    const caie = [...s.matchAll(/\b\d{4}\b/g)].map((m) => m[0]).filter((n) => CAIE_CODES.has(n));
    return caie.length > 0 ? { ...NOTHING, code: only(caie) } : null;
  }
  const there = only(all);
  if (!there) return NOTHING;
  const code = EARLIER[there] ?? there;
  return { code, ...paperOf(s, code), ...(code !== there && { earlier: there }) };
}

// ---------------------------------------------------------------------------------------------
// The subject, from its name. Only when no name in the path has a code, and only together with the board and the level.

/**
 * `null`: not enough (Mathematics A or B?) or not a subject of ours. Specific names stand first: what is found is taken out before
 * the next. "Bangla" is not in "Bangladesh Studies", which is another subject.
 */
type SubjectName = [name: RegExp, code: string | null];
const lettered = (subject: string, a: string, b: string) => new RegExp(`\\b${subject} (?:spec(?:ification)? )?${a}\\b(?! (?:and |or )?(?:${b}|level)\\b)`);
const FURTHER_PURE: SubjectName = [/\bfurther pure(?: mathematics)?\b/, "4PM1"];
const LETTERED: SubjectName[] = [
  [lettered("mathematics", "a", "b"), "4MA1"], [lettered("mathematics", "b", "a"), "4MB1"],
  [lettered("english(?: language)?", "a", "b"), "4EA1"], [lettered("english(?: language)?", "b", "a"), "4EB1"],
];
const HUMAN_BIOLOGY: SubjectName = [/\bhuman biology\b/, "4HB1"];
const COMMERCE: SubjectName = [/\bcommerce\b/, "4CM1"];
const ADD_MATHS = /\badd(?:itional)? mathematics\b/;
const FIRST_ENGLISH: SubjectName = [/\bfirst language english\b|\benglish first language\b/, "0500"];
const MATHS = /\bmathematics\b/;
const ENGLISH = /\benglish\b|\bliterature\b/;
const ICT = /\bict\b|\binformation (?:and )?communications? technology\b/;
const ACCOUNTING = /\baccount(?:ing|s|ancy)\b/;
const ECONOMICS = /\beconomics\b/;
const COMPUTING = /\bcomputer science\b/;
const BENGALI = /\bbang(?:la|ali)\b|\bbengali\b/;
const sciences = (biology: string, chemistry: string, physics: string): SubjectName[] => [[/\bbiology\b/, biology], [/\bchemistry\b/, chemistry], [/\bphysics\b/, physics]];

const EDEXCEL_IGCSE: SubjectName[] = [
  FURTHER_PURE, ...LETTERED, [MATHS, null], HUMAN_BIOLOGY, ...sciences("4BI1", "4CH1", "4PH1"), [ECONOMICS, "4EC1"], [/\bbusiness\b/, "4BS1"],
  [ACCOUNTING, "4AC1"], COMMERCE, [/\benglish lit(?:erature)?\b/, "4ET1"], [ENGLISH, null], [ICT, "4IT1"], [/\bbangladesh\b/, null], [BENGALI, "4BA0"],
];
const EDEXCEL_IAL: SubjectName[] = [
  [/\bcore mathematics\b/, null], [/\b(?:further |pure )*mathematics\b|\bfurther pure\b|\bmechanics\b|\bstatistics\b|\bdecision\b/, "YMA01"],
  ...sciences("YBI11", "YCH11", "YPH11"), [ECONOMICS, "YEC11"], [/\bbusiness\b/, "YBS11"], [ACCOUNTING, "YAC11"], [/\bfrench\b/, "YFR01"],
  [/\bspanish\b/, "YSP01"], [/\bpsychology\b/, "YPS01"], [/\blaw\b/, "YLA11"], [/\binformation technology\b/, "YIT11"],
];
const CAIE_IGCSE: SubjectName[] = [
  [ADD_MATHS, "0606"], [/\b(?:international|further) mathematics\b/, null], [MATHS, "0580"], FIRST_ENGLISH, [ENGLISH, null], ...sciences("0610", "0620", "0625"),
  [ECONOMICS, "0455"], [/\bbusiness studies\b/, "0450"], [ACCOUNTING, "0452"], [COMPUTING, "0478"], [ICT, "0417"],
];
const CAIE_O_LEVEL: SubjectName[] = [
  [ADD_MATHS, "4037"], [MATHS, "4024"], [/\benglish language\b/, "1123"], [ENGLISH, null], [/\bhuman biology\b/, null], ...sciences("5090", "5070", "5054"),
  [ECONOMICS, "2281"], [/\bbusiness studies\b/, "7115"], [ACCOUNTING, "7707"], [COMPUTING, "2210"], [/\benvironmental management\b/, "5014"],
  [/\bbangladesh studies\b/, "7094"], [BENGALI, "3204"],
];
const CAIE_A_LEVEL: SubjectName[] = [
  [/\bfurther mathematics\b/, null], [MATHS, "9709"], ...sciences("9700", "9701", "9702"), [ECONOMICS, "9708"], [/\bbusiness studies\b/, null],
  [/\bbusiness\b/, "9609"], [ACCOUNTING, "9706"], [COMPUTING, "9618"], [/\benvironmental management\b/, "8291"], [/\blaw\b/, "9084"], [/\bpsychology\b/, "9990"],
];
/** "IGCSE" without a board: only the names that one of the two has. */
const ANY_IGCSE: SubjectName[] = [FURTHER_PURE, ...LETTERED, HUMAN_BIOLOGY, COMMERCE, [ADD_MATHS, "0606"], FIRST_ENGLISH];
const CAIE_CODES = new Set([...CAIE_IGCSE, ...CAIE_O_LEVEL, ...CAIE_A_LEVEL].map(([, code]) => code));

/** Before this year other specifications with the same names were still examined, so a name alone is not enough. */
const NAMES_FROM = 2021;

const boardOf = (s: string) => only([...(/\b(?:edexcel|pearson)\b/i.test(s) ? ["edexcel"] : []), ...(/\b(?:cambridge|caie|cie)\b/i.test(s) ? ["cambridge"] : [])]);

const INTERNATIONAL_A = /\bint(?:ernationa)?l (?:advanced|as|a) ?(?:level|subsidiary|and|a)\b/i;
function levelOf(s: string): "igcse" | "ial" | "international a" | "o" | "a" | null {
  const rest = s.replace(INTERNATIONAL_A, " ");
  const found: Array<"igcse" | "ial" | "international a" | "o" | "a"> = [];
  if (/\bi ?gcse\b|\binternational gcse\b/i.test(s)) found.push("igcse");
  if (/\bial\b/i.test(s)) found.push("ial");
  else if (rest !== s) found.push("international a");
  else if (/\b(?:a|as|advanced) ?levels?\b/i.test(s)) found.push("a");
  if (/\bo ?levels?\b/i.test(s)) found.push("o");
  return only(found);
}

/** Which names count. An "A Level" at Edexcel can be the UK one, and an "International A Level" can be either board's. */
function namesFor(board: string | null, level: ReturnType<typeof levelOf>): SubjectName[] | null {
  if (level === "igcse") return board === "edexcel" ? EDEXCEL_IGCSE : board === "cambridge" ? CAIE_IGCSE : ANY_IGCSE;
  if (level === "ial") return board === "cambridge" ? null : EDEXCEL_IAL;
  if (level === "international a" && board === "edexcel") return EDEXCEL_IAL;
  if (board !== "cambridge" || !level) return null;
  return level === "o" ? CAIE_O_LEVEL : CAIE_A_LEVEL;
}

function subjectIn(s: string, names: readonly SubjectName[]): { code: string | null } | null {
  let rest = s.toLowerCase().replace(/\bmaths?\b/g, "mathematics");
  const found = new Set<string | null>();
  for (const [re, code] of names) {
    const without = rest.replace(re, " ");
    if (without !== rest) found.add(code);
    rest = without;
  }
  if (found.size === 0 || (found.size === 1 && found.has(null))) return null; // a folder further up may say more
  return { code: only(found) };
}

// ---------------------------------------------------------------------------------------------
// Paper and variant

/** The letter behind the paper number, for the International GCSEs that have one. */
const PAPER_LETTERS: Record<string, string> = { "4MA1": "HF", "4PH1": "P", "4CH1": "C", "4BI1": "B" };

/** The International GCSE paper in one name: "4MA1 1HR", "Paper 2F", "P1", "1PR". Two different ones: none. */
function paperOf(s: string, code: string): { paper: string | null; variant: string | null } {
  if (PAPER_LIST.test(s)) return { paper: null, variant: null };
  const letters = PAPER_LETTERS[code];
  const tier = only([...(/\bhigher\b/i.test(s) ? ["H"] : []), ...(/\bfoundation\b/i.test(s) ? ["F"] : [])]);
  const found = [...s.matchAll(PAPER_WORDS)].map((m) => {
    const l = (m[3] ?? m[7] ?? "").toUpperCase() || (letters?.length === 1 ? letters : letters && tier) || "";
    return letters && l && !letters.includes(l) ? null : `${m[1] ?? m[5]}${l}|${m[2] || m[4] || m[6] || m[8] ? "R" : ""}`;
  });
  const [paper, variant] = only(found)?.split("|") ?? [];
  return { paper: paper ?? null, variant: variant || null };
}
/** "Papers 1-2", "Paper 1 and 2" */
const PAPER_LIST = new RegExp(`\\bpapers? ?\\d{1,2}[A-Z]{0,2} (?:and |to )?\\d{1,2}[A-Z]{0,2}\\b(?! (?:${MONTH})\\b)`, "i");
const PAPER_WORDS = new RegExp(
  // a bare "4EB1 2 June" is a day as much as a paper, "4EB1 02 June" is how the board writes a paper
  `\\b(?:4[A-Z]{2}\\d(?! [1-9] (?:${MONTH})\\b)|papers?|p) ?0?([1-4])(R(?=[A-Z]))?([A-QS-Z]?)(?: ?(R))?\\b|\\b0?([1-4])(R(?=[A-Z]))?([HFPCB])(?: ?(R))?\\b`, "gi");

/** The unit an International A Level paper belongs to, when the path has the subject but no unit code. */
function unitOf(places: readonly string[], code: string): string | null {
  const units = UNITS[code];
  if (units) {
    const n = Number(places.map((p) => only([...p.matchAll(/\bunit ?0?([1-9])\b/gi)].map((m) => m[1]!))).find(Boolean) ?? 0);
    return n >= 1 && n <= units[1] ? `${units[0]}${n}` : null;
  }
  if (code !== "YMA01") return null;
  const text = places.map((p) => p.replace(/\bmaths?\b|\bmathematics\b/gi, " ").replace(/\s+/g, " "));
  const inFull = text.map((p) => only(MATHS_UNITS.flatMap(([re, , unit]) => [...p.replace(unit === "WMA1" ? /\bfurther pure\b/gi : /$^/, " ").matchAll(re)].map((m) => unit + m[1])))).find(Boolean);
  if (inFull) return inFull;
  // "P3" alone, unless a folder says it is another family
  const families = new Set(MATHS_UNITS.filter(([, word]) => text.some((p) => word.test(p))).map(([, , unit]) => unit));
  const short = only([...text[0]!.matchAll(/\b(P|FP|M|S|D)([1-4])\b/g)].map((m) => `${SHORT_UNIT[m[1]!]}${m[2]}`));
  return short && REAL_MATHS_UNIT.test(short) && [...families].every((f) => short.startsWith(f)) ? short : null;
}
const UNITS: Record<string, [start: string, units: number]> = {
  YAC11: ["WAC1", 2], YBI11: ["WBI1", 6], YBS11: ["WBS1", 4], YCH11: ["WCH1", 6], YEC11: ["WEC1", 4], YFR01: ["WFR0", 4],
  YIT11: ["WIT1", 4], YPH11: ["WPH1", 6], YPS01: ["WPS0", 4], YSP01: ["WSP0", 4],
};
/** With its number, the word on its own, the unit. */
const MATHS_UNITS: ReadonlyArray<[RegExp, RegExp, string]> = [
  [/\bfurther pure F?P? ?([1-3])\b/gi, /\bfurther pure\b/i, "WFM0"],
  [/\bpure P? ?([1-4])\b/gi, /(?<!\bfurther )\bpure\b/i, "WMA1"],
  [/\bmechanics M? ?([1-3])\b/gi, /\bmechanics\b/i, "WME0"],
  [/\bstatistics S? ?([1-3])\b/gi, /\bstatistics\b/i, "WST0"],
  [/\bdecision D? ?(1)\b/gi, /\bdecision\b/i, "WDM1"],
];
const SHORT_UNIT: Record<string, string> = { P: "WMA1", FP: "WFM0", M: "WME0", S: "WST0", D: "WDM1" };
const REAL_MATHS_UNIT = /^(WMA1[1-4]|WFM0[1-3]|WME0[1-3]|WST0[1-3]|WDM11)$/;

/** The Cambridge paper in one name: "Paper 42", "qp 42", "0580/42", "Paper 4 variant 2". */
function caiePaperOf(raw: string, s: string): { paper: string | null; variant: string | null } {
  if (PAPER_LIST.test(s)) return { paper: null, variant: null };
  const found = [...s.matchAll(/\b(?:papers?|p|qp|ms|in|er) ?0?([1-9])([1-9])?\b/gi), ...raw.matchAll(/\b\d{4}\/0?([1-9])([1-9])?\b/g)];
  const [paper, variant] = only(found.map((m) => `${m[1]}|${m[2] ?? ""}`))?.split("|") ?? [];
  return { paper: paper ?? null, variant: variant || (/\b(?:v|variant) ?([1-9])\b/i.exec(s)?.[1] ?? null) };
}

// ---------------------------------------------------------------------------------------------

const CAIE_KIND: Record<string, FileKind> = { qp: "question_paper", ms: "mark_scheme", in: "insert", sf: "insert", pm: "insert", er: "examiner_report", gt: "grade_thresholds" };
const CAIE_SERIES: Record<string, Series> = { s: "May/Jun", w: "Oct/Nov", m: "Feb/Mar" };

/**
 * `catalogue`: the codes we have. Any other code in a name is somebody's subject but not ours, so it comes back as null, and the
 * subject's name isn't tried instead of it. Left out: the code as it stands there, for a report.
 */
export function parsePaperName(fileName: string, folders: readonly string[] = [], catalogue?: { has(code: string): boolean }): ParsedName {
  const p = readName(fileName, folders);
  return p.code && catalogue && !catalogue.has(p.code) ? { ...p, code: null } : p;
}

function readName(fileName: string, folders: readonly string[]): ParsedName {
  const base = tidyName(fileName);

  // Cambridge: 0580_s23_qp_42. Two letters we don't know (ci, the instructions for a practical) are not a paper.
  const c = /(?:^|[^0-9])(\d{4})[ _-]([swm])(\d{2})[ _-]([a-z]{2})(?:[ _-]?(\d)(\d)?)?(?![a-z0-9])/i.exec(base);
  if (c) {
    const [paper, variant] = c[5] === "0" ? [c[6] ?? null, null] : [c[5] ?? null, c[6] ?? null]; // "qp_02": paper 2, the only one
    return { code: c[1]!, year: fullYear(c[3]!), series: CAIE_SERIES[c[2]!.toLowerCase()]!, kind: CAIE_KIND[c[4]!.toLowerCase()] ?? "other", paper, variant };
  }

  // Nearest folder first: "WBS11 / 2024 / January / paper.pdf".
  const raw = [base, ...[...folders].reverse()];
  const places = raw.map(words);
  const name = places[0]!;
  const look = <T,>(f: (s: string, i: number) => T | null): T | null => {
    for (const [i, p] of places.entries()) {
      const v = f(p, i);
      if (v !== null) return v;
    }
    return null;
  };

  const kind = kindOf(name, places.slice(1));
  const found = look(codeIn);
  // A number of four digits that isn't a year is somebody's code, just not one of ours.
  const code = found ? found.code : look((s) => [...s.matchAll(/\b(\d{4})\b/g)].map((m) => m[1]!).find((n) => !/^(19[89]\d|20[0-4]\d)$/.test(n)) ?? null);
  const out: ParsedName = { code, year: null, series: null, kind, paper: found?.paper ?? null, variant: found?.variant ?? null };

  out.year = look((s, i) => yearOf(raw[i]!, s, code));
  out.series = look(seriesOf);
  const date = /\b(20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\b/.exec(name)?.[1];
  const exam = date ? examOf(date, kind, out) : null;
  if (exam) Object.assign(out, { year: exam.year, series: exam.series });
  else {
    // "Oct-Nov 23". In a folder of another year "June 19" is a day as much as a year, so then we don't know.
    // (NaN: a full year stands closer, stop looking)
    const short = look((s, i) => (yearOf(raw[i]!, s, code) ? NaN : only([...s.matchAll(SHORT_YEAR)].map((m) => fullYear(m[1]!)))));
    if (short && short !== out.year) out.year = places.some((p) => /\b20[0-3]\d\b/.test(p)) ? null : short;
  }

  if (!found && !code && out.year && out.year >= NAMES_FROM && !places.some((p) => OTHER_SPEC.test(p))) {
    const names = namesFor(look(boardOf), look(levelOf));
    out.code = (names && look((s) => subjectIn(s, names)))?.code ?? null;
    // the linear International GCSE papers are never called units, and Cambridge's 9-1 versions have codes of their own
    if (/^4[A-Z]/.test(out.code ?? "") && places.some((p) => /\bunits?\b/i.test(p))) out.code = null;
    if (/^\d{4}$/.test(out.code ?? "") && places.some((p) => /\b9 1\b/.test(p))) out.code = null;
    if (out.code === "9618" && out.year === 2021) out.code = null; // 9608 had its last exams that year
  }

  const cambridge = /^\d{4}$/.test(out.code ?? "");
  if (cambridge) {
    // "winter" is November at Cambridge and January at Edexcel; "0580 / s23 / qp_42.pdf"
    const s23 = look((s) => /\b([swm])(\d{2})\b/i.exec(s));
    if (s23 && !out.year && !out.series) Object.assign(out, { year: fullYear(s23[2]!), series: CAIE_SERIES[s23[1]!.toLowerCase()] });
    out.series ??= look((s) => (/\bwinter\b/i.test(s) ? ("Oct/Nov" as const) : null));
    if (out.series === "Jan") out.series = null;
  } else if (out.code && out.series === "Feb/Mar") out.series = null; // Edexcel has no such session: it is the month of the results

  if (!out.paper) {
    if (cambridge) Object.assign(out, look((s, i) => orNull(caiePaperOf(raw[i]!, s))));
    else if (/^Y/.test(out.code ?? "")) {
      if (out.code === "YLA11") out.paper = look((s) => orNull(paperOf(s, "YLA11")))?.paper ?? null;
      else if (!places.some((s) => /\bW[A-Z]{2}\d\d\b/i.test(s))) out.paper = unitOf(places, out.code!); // two unit codes: which one?
      if (out.paper && /\b(?:0?1)?R\b/.test(name)) out.variant = "R";
    } else Object.assign(out, look((s) => orNull(paperOf(s, out.code ?? ""))));
  }
  if (/^6/.test(out.paper ?? "") && (out.year ?? 9999) > UK_LAST) return { ...out, code: null, paper: null }; // "IMG_6666.pdf"
  if (found?.earlier && out.paper) out.variant = found.earlier + (out.variant ?? "");
  return out;
}

const orNull = <T extends { paper: string | null }>(p: T): T | null => (p.paper ? p : null);

/** What still has to be filled in before students can see it. */
export function missingDetails(p: { syllabus_id?: string | null; year: number | null; series: string | null }): string[] {
  return [!p.syllabus_id ? "subject" : null, !p.year ? "year" : null, !p.series ? "session" : null].filter((x): x is string => x !== null);
}
