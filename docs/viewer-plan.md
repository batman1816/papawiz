# Paper viewer: plan

The owner's brief is `docs/viewer-brief.md` and wins over this file. Build order: five steps, and the owner checks each one.
**The six new tables went live on 25 December 2026 after the owner said OK. Any further change to the database needs a new OK.**

- Route: `/past-papers/file/[id]` stays the address. It moves to `src/app/(viewer)/` with its own layout: slim header, no footer,
  no grid lines, exactly `100dvh`.
- PDF: `pdfjs-dist` (exact version), our own pane in `src/features/viewer/pdf/`. Bytes come from `/past-papers/file/[id]/pdf`.
- A paper's mark scheme is the library file with the same subject, year, session, paper and variant.
- Saved things are keyed by the paper itself (`0625|2023|May/Jun|4|2`), not by file id: refreshing a Drive folder can replace files.
- Database (step 3 onwards): new tables only.

| Step | What | Database |
|---|---|---|
| 1 | page, bar, one pane | none |
| 2 | mark scheme split, phone switch | none |
| 3 | grades, done, bookmark, report | yes |
| 4 | mock | yes |
| 5 | annotate | yes |

Folder map: `src/features/viewer/{Viewer,Bar,...}.tsx` screen and bar, `src/features/viewer/pdf/` the pane, `src/features/viewer/data.ts` server data.
