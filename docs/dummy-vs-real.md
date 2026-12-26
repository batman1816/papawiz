# What is still dummy, empty or untested

Kept up to date by Claude at the end of every step (owner's rule, 26 Dec 2026). Numbers are from the database on 26 Dec 2026.

## Has to become real before students pay
| What | Now | Real when | Who |
|---|---|---|---|
| Past papers (PDFs) | 0 papers, the section is empty | the Google Drive folder link is added; new files then appear by themselves | owner sends the link, Claude adds it |
| Payment | no bKash number set, so nobody can pay; approving a payment is done by hand | the number is set in the admin settings and one real payment was tried | owner |
| Emails (confirm, reset password) | sent by Supabase's own test sender, which only allows a few an hour | an email sender is connected | owner makes the account, Claude connects it |
| Hosting | Vercel's free plan, which is for non-commercial use only | a paid plan (about $20 a month) or another host, before the first paying student | owner decides, Claude never buys anything |
| Permission of the exam boards | not asked (drafts: `permission-requests.md`) | written answer from Cambridge and Pearson | owner |

## Empty or partly filled
| What | Now | Real when | Who |
|---|---|---|---|
| Grade boundaries | 0 papers; the grades window says there are none | read from the boards' official lists, paper by paper. Never invented | Claude, after the owner's OK |
| Time and marks for mocks | real for 2,146 of 2,161 papers; the student types the other 15 | typed in on `/admin/papers` (question paper, "time and marks for mocks") | owner or Claude |
| Question bank | 16,239 checked questions are live, 9,210 wait for a check | reviewed in the admin panel | owner, Claude can sort them first |
| Bengali paper 1 | 3,204 questions carry 60 marks each, which looks wrong | checked against the papers | Claude |
| Questions without a topic | about 190 | tagged | Claude |
| Drawing on a paper (annotate) | greyed out, only staff see the button | viewer step 5 | Claude |

## Made up on purpose
- The small "try it" demo on the home page uses a mini bank of our own sample questions. The numbers above it are counted from the real database.
- The preview of a school's own branding uses a sample paper.
- 3 of the 6 accounts are test robots (one editor, two students). Remove them before launch.

## Works, but not tested for real
- iPhone and Safari (only imitated), a real reset email, a premium student who really paid.
- AI: free models with daily limits, and photo marking is often down. Fine for testing, not for many paying students.
- Web address: the free `papawiz.vercel.app`. An own domain costs money, so only the owner can decide that.
- Leaked-password protection in Supabase is off.
