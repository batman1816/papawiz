# Grade boundaries: where the numbers come from

Every number is copied from the exam board's own published list. Nothing is worked out, rounded or guessed. Loaded on 26 Dec 2026:
5,077 rows for single papers and 2,632 for all papers together, in `public.grade_boundaries`.

- **Cambridge** (IGCSE, O Level, AS & A Level): the "grade threshold tables" on cambridgeinternational.org, 402 PDFs, March 2022 to June 2026.
- **Pearson Edexcel**: the grade boundary lists on qualifications.pearson.com, 40 PDFs, January 2021 to June 2026.

## How it was checked
1. Two readers, written separately, read every PDF by the position of each number under its grade. All 5,025 papers came out the same, and so did all tables
   for more than one paper that both read. Four law tables and Bangla (20 rows) were read by one reader and compared with the lists by eye.
2. The official maximum mark was compared with our own 2,161 papers: 1,776 of 1,791 were the same. Of the other 15, 11 were wrong on our side and were corrected
   (`supabase/data-fixes/2026-12-26_total_marks.sql`), 4 were Bangla papers filed under the code of Bangladesh Studies (`..._bangla_code.sql`).
3. The grades window was checked in a browser with nine papers of both boards.

## What a student should know, and the window says
- **Pearson International GCSE, one paper:** Pearson calls these numbers "notional", a guide. The real grade is decided on all papers together.
- **All papers together, scaled:** in many subjects the board scales each paper before adding them up. There the window doesn't ask for a total, because
  adding raw marks would give a wrong grade. The list of subjects is `SCALED` in `src/features/viewer/grades.ts`. It was compared with every table.
- Cambridge gives no A* for a single paper.

## What is missing, and why
- **Cambridge 2021** (282 of our papers): Cambridge's site starts at March 2022. Those papers say "no grade boundaries for this paper yet".
- **Pearson June 2021, International GCSE January 2024 and 2025 and November 2022:** Pearson's site has no list for these sessions.
- **Regional papers ending in U** (January 2022) and any paper the lists don't name.
- **Marks carried over from an earlier session** (Cambridge options with papers numbered 70 and up) and **speaking tests** (0500): left out, they are not papers on this site.
- **A Level grades from Pearson units** come from "UMS" points, not from raw marks, so International A Level shows the unit only.

| Board | Year | Session | Single papers | All papers together |
|---|---|---|---|---|
| Cambridge | 2022 | Feb/Mar | 74 | 51 |
| Cambridge | 2022 | May/Jun | 349 | 262 |
| Cambridge | 2022 | Oct/Nov | 320 | 223 |
| Cambridge | 2023 | Feb/Mar | 76 | 51 |
| Cambridge | 2023 | May/Jun | 348 | 207 |
| Cambridge | 2023 | Oct/Nov | 321 | 192 |
| Cambridge | 2024 | Feb/Mar | 76 | 41 |
| Cambridge | 2024 | May/Jun | 330 | 194 |
| Cambridge | 2024 | Oct/Nov | 315 | 183 |
| Cambridge | 2025 | Feb/Mar | 76 | 41 |
| Cambridge | 2025 | May/Jun | 366 | 226 |
| Cambridge | 2025 | Oct/Nov | 336 | 196 |
| Cambridge | 2026 | Feb/Mar | 76 | 41 |
| Cambridge | 2026 | May/Jun | 403 | 271 |
| Edexcel International A Level | 2021 | Jan | 54 | 0 |
| Edexcel International A Level | 2021 | Oct/Nov | 46 | 0 |
| Edexcel International A Level | 2022 | Jan | 54 | 0 |
| Edexcel International A Level | 2022 | May/Jun | 58 | 1 |
| Edexcel International A Level | 2022 | Oct/Nov | 36 | 0 |
| Edexcel International A Level | 2023 | Jan | 54 | 0 |
| Edexcel International A Level | 2023 | May/Jun | 58 | 1 |
| Edexcel International A Level | 2023 | Oct/Nov | 36 | 0 |
| Edexcel International A Level | 2024 | Jan | 54 | 0 |
| Edexcel International A Level | 2024 | May/Jun | 62 | 1 |
| Edexcel International A Level | 2024 | Oct/Nov | 36 | 0 |
| Edexcel International A Level | 2025 | Jan | 54 | 0 |
| Edexcel International A Level | 2025 | May/Jun | 66 | 1 |
| Edexcel International A Level | 2025 | Oct/Nov | 72 | 0 |
| Edexcel International A Level | 2026 | Jan | 96 | 0 |
| Edexcel International A Level | 2026 | May/Jun | 96 | 0 |
| Edexcel International GCSE | 2021 | Jan | 24 | 12 |
| Edexcel International GCSE | 2021 | Oct/Nov | 35 | 20 |
| Edexcel International GCSE | 2022 | Jan | 44 | 27 |
| Edexcel International GCSE | 2022 | May/Jun | 69 | 41 |
| Edexcel International GCSE | 2023 | Jan | 53 | 33 |
| Edexcel International GCSE | 2023 | May/Jun | 74 | 50 |
| Edexcel International GCSE | 2023 | Oct/Nov | 38 | 23 |
| Edexcel International GCSE | 2024 | May/Jun | 84 | 64 |
| Edexcel International GCSE | 2024 | Oct/Nov | 44 | 29 |
| Edexcel International GCSE | 2025 | May/Jun | 84 | 61 |
| Edexcel International GCSE | 2025 | Oct/Nov | 44 | 28 |
| Edexcel International GCSE | 2026 | May/Jun | 86 | 61 |

## Adding a new session
Run in an empty folder with `pdf/cie`, `pdf/edx` and `out` in it, always with `python3 -I`: `cie_links.py` + `cie_get.py` (Cambridge), `edx_json.js` + `edx_get.py` (Pearson),
then `parse_cie.py`, `parse_edx.py`, `build_rows.py`, `load.py`. All in `tools/boundaries/`. Look at every line they print: each one is something they could not read.
An editor can also type one paper's numbers on `/admin/papers`.

Option codes that start with 0 are ours, for lists that print none. Students never see them.

## Undo
The table was empty before. `delete from public.grade_boundaries;` empties it again, and the window goes back to "no grade boundaries for this paper yet".
