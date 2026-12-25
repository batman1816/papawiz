# PapaWiz: plan to make it easy and ready for students

## What is wrong today

I went through the live site as a new visitor, on a laptop and on a phone.

| Page | Problem |
|---|---|
| Home | 14 screens long on a laptop, 21 on a phone. The numbers 1 to 6 at the top only scroll the same page. A visitor cannot reach past papers from there. |
| Two menus | The home page has one menu and every other page has a different one. |
| Make a paper | 4 steps. Before choosing anything, you must pick between 3 ways to build and 2 types of paper. |
| Past papers | You must sign in before you can even look. No search. |
| Account | 7 buttons at the top, then the same 7 things again as big cards. 7 screens long on a phone. |
| Words | "cook a paper", "vibe", "sweaty" and "nerd settings" sound fun but do not say what they do. |

## The rule for the new version

A student should get what they came for in 3 presses or fewer, and every button says exactly what it does. The black background, big type, colours and stickers stay.

## Part 1. One simple menu on every page

**Past papers · Make a paper · AI help · Pricing**, then sign in, or your account. The numbers go.

## Part 2. New home page that promotes the site

About 5 screens, in this order:

1. What PapaWiz is, in one sentence, with two buttons: **Find past papers** and **Make a paper**
2. The three things you can do, with one button each
3. Try it: the live demo, because it shows the product better than words
4. Pick your subject, which goes straight to its papers
5. Free or premium, common questions, and one last button

## Part 3. Past papers library

**For students**
- Open to everyone, with no sign-in needed to browse
- Search by subject name or code, then choose a year
- Each paper shows its question paper and mark scheme, if you have added them, and a **Practise** button

**For you**
- An **Add papers** page: paste a Google Drive folder link, or upload PDFs from your computer
- PapaWiz reads the file name to work out the subject, year, session and paper. Anything it cannot work out waits for you to fill in.
- Hide or remove any file, and one switch that hides all original PDFs at once

**How Drive works**
- The PDFs stay in your Drive, so they use none of our storage
- The folder must be shared as "anyone with the link can view", or students cannot open the files
- **Know the risk:** Cambridge's rules say past papers must not be put on websites, and Edexcel asks for written permission. That is why the one-switch hide exists.

## Part 4. Make a paper on one page

- Pick topics, or leave it on everything
- Pick the length: short, normal, long or full
- Pick easy, mixed or hard
- Press **Make my paper**

Everything else is still there, under **More options**. Choosing your own questions is one tab. Opening a whole past paper moves to the Past papers page.

## Part 5. Simpler account

Your latest papers first, then AI help, your plan and settings. Nothing is listed twice.

## Part 6. Ready for real students

**My side**
- Test everything as a normal free student, on a laptop and a phone
- Check that one student can never see another student's papers
- Speed, Google search setup, error pages and security settings
- Clean up the print: old "Total for Question" lines, very long worksheets, more real mark schemes

**Your side**
- The Google Drive folder link
- An email sender (SMTP) in Supabase, so sign-up emails arrive
- Payment details and prices
- The review queue, starting with your main subjects
- Written permission from the exam boards before you charge anyone

## Order

Parts 1 to 5 first, then the testing in part 6, then the print clean-up. The version that is live now is saved, so we can go back at any time.
