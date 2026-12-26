# What is still dummy, empty or untested

Kept up to date by Claude at the end of every step (owner's rule, 26 Dec 2026). Numbers are from the database on 26 Dec 2026.

## Needed now
| What | Now | Real when | Who |
|---|---|---|---|
| Past papers (PDFs) | 0 papers, the section is empty | the Google Drive folder link is added; new files then appear by themselves | owner sends the link, Claude adds it |
| Emails (confirm, reset password) | sent by Supabase's own test sender, which only allows a few an hour | an email sender is connected | owner makes the account, Claude connects it |
| Examiner reports in the checking | built and tested on 6 real reports, no notes in the database: the AI checks with the mark scheme only | the owner says yes to one new table, and the reports are in the Drive | owner says yes, Claude does the rest |

## Only when students pay (owner, 26 Dec: "we wont be charging students any time soon")
| What | Now | Real when | Who |
|---|---|---|---|
| Payment | no bKash number set, so nobody can pay; the pricing page still shows the prices | the number is set in the admin settings and one real payment was tried | owner |
| Hosting | Vercel's free plan, for "personal or non-commercial use" only (their terms, section 4) | a paid plan or another host before the first payment | owner decides, Claude never buys anything |

## Decided by the owner
- 26 Dec: the site is still in testing, so prices and everything else stay visible as they are.
- 26 Dec: Cambridge and Pearson are not asked for permission, because the papers are also on their official sites. Claude told the owner
  that both boards' rules still don't allow other sites to republish them (`past-paper-rules.md`). If a board complains: switch
  `library.show_originals` off, which hides every PDF at once. The drafted letters stay in `permission-requests.md`.

## Empty or partly filled
| What | Now | Real when | Who |
|---|---|---|---|
| Grade boundaries | **real** since 26 Dec: 5,077 single papers and 2,632 options of all papers together, copied from both boards' lists. Missing where the board publishes none: all of Cambridge 2021, Edexcel IGCSE June 2021, a few regional papers (`grade-boundaries.md`) | the board publishes them | nobody can, we never invent any |
| Time and marks for mocks | **real** for all 2,161 papers | done | |
| Question bank | 16,239 checked questions are live, 9,210 wait for a check | reviewed in the admin panel | owner, Claude can sort them first |
| Bengali 3204 paper 1 | checked: the 60 marks are right, the papers print section B as [60]. (3,204 was the subject's code, not a number of questions.) | done | |
| Questions without a topic | 33 live ones left: mixed topics or unreadable text | their text is read again from the PDFs in the Drive | Claude |
| A few badly cut papers | 12 or so papers (0417, 0450, 5054, 5014, 8291, 2281, 9708) have questions that are joined or missing. None of these questions are shown to students | imported again from the Drive | Claude |

## Made up on purpose
- The small "try it" demo on the home page uses a mini bank of our own sample questions. The numbers above it are counted from the real database.
- The preview of a school's own branding uses a sample paper.
- 3 of the 6 accounts are test robots (one editor, two students). Remove them before launch.

## Works, but not tested for real
- iPhone, iPad and Apple Pencil (only imitated), a real reset email, a premium student who really paid.
- AI: free models with daily limits, and photo marking is often down. Fine for testing, not for many paying students.
- Web address: the free `papawiz.vercel.app`. The owner said on 26 Dec that the site moves to an own domain before launch. Then change
  `NEXT_PUBLIC_SITE_URL`, the sign-in addresses in Supabase and the Google sign-in settings with it.
- Drawings: room for 80 MB from all students together on the free database plan. Fine for testing, look at it again before many students come.
- Leaked-password protection in Supabase is off.
