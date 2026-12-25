# Task: build the PapaWiz paper viewer

Build the page a student lands on after opening a past paper. The question paper (QP) fills the window, one slim bar above it holds every tool, and the mark scheme (MS) can open beside it.

The layout logic is inspired by another past-paper site. Take the logic described here only. Do not copy that site's colours, fonts, icons, wording or branding. It must look like PapaWiz made it.

## Before writing code

1. Read the repo: the past papers route, admin paper upload, database schema, auth, design tokens, and shared button, popover and dialog components.
2. Tell me in a short plan: which route you will use, what you will reuse, which PDF library you will use, and which database changes are needed.
3. Wait for my OK before running any migration or changing existing tables.

Where this prompt and the repo disagree on a token or component, the repo wins. Tell me about the difference.

## The idea

1. **The paper is the page.** The PDF gets all the space left under the bar. No hero, footer, stickers or background grid lines on this screen.
2. **One bar, one row.** Where you are on the left, what you can do on the right.
3. **Tools come to the paper.** Grade boundaries, mock setup and annotation open over the paper. None of them navigates away or loses the page you were on.
4. **One loud button.** The mark scheme button is the only solid pink control at rest.
5. **The button shows the state.** The same button opens and closes its tool, and its look and label change while it is on.

## PapaWiz look

| Item | Value on the live site |
|---|---|
| Background | `#000000` |
| Text | `#FFFFFF`; muted text is white at reduced opacity |
| Main accent | pink `#FF5CC8`, with black text on it |
| Small label accent | yellow `#FFD93D` |
| Quiet button | white at 4% fill, 1px white at 18% border, full pill, 44px high, 14px semibold |
| Headings | Bricolage Grotesque, 800, tight letter spacing |
| Interface text | Inter Tight |
| Codes, numbers, timers | JetBrains Mono |
| Copy | lowercase, short and friendly |

Rules for this screen:

- Pills for buttons, large rounded corners for panels, thin white-alpha borders. No gradients or glows.
- Pink means "main action" only. Any other tool that is switched on becomes a white pill with black text.
- Yellow is for small mono labels and warnings.
- Popovers, toolbars and dialogs need a solid near-black fill, so the white PDF never shows through.
- PDF pages stay white by default.

## Layout (desktop)

```
┌──────────────────────────────────────────────────────────────────────┐
│ papawiz.   (normal site header, slimmer here if possible)            │
├──────────────────────────────────────────────────────────────────────┤
│ igcse › physics › 2025 › may/june     report  grades  mock  done     │
│ paper 2 · question paper              annotate [mark scheme M] ☆ ⛶  │
├──────────────────────────────────────────────────────────────────────┤
│  (− 100% +  1/20)                                                    │
│                     QUESTION PAPER                                   │
└──────────────────────────────────────────────────────────────────────┘
```

With the mark scheme open:

```
├───────────────────────────────┬─┬────────────────────────────────────┤
│  (− 60% +  1/20)              │ │  (− 60% +  1/17)                   │
│        QUESTION PAPER         │⋮│         MARK SCHEME                │
└───────────────────────────────┴─┴────────────────────────────────────┘
```

- The screen is exactly one viewport high (`100dvh`). Only the PDF panes scroll.
- Left of the bar: a small clickable breadcrumb with the paper name below it in semibold. When space is tight, shorten the breadcrumb from the front. Never cut the paper name.
- Right of the bar, in this order: report, grades, mock, done, annotate, mark scheme, bookmark, fullscreen.
- Use icon + word for main tools, and icon only for annotate, bookmark and fullscreen. Every icon button needs a tooltip and an `aria-label`.
- As width shrinks, hide words first, then move report, bookmark and fullscreen into a "more" menu. Mark scheme always stays visible.

### PDF viewer

Use one custom viewer for both panes, built on PDF.js or whatever the repo already has. Do not put the browser's built-in PDF viewer in an iframe: it adds a second toolbar, looks different in every browser, and cannot be annotated.

- Each pane has its own small floating pill: zoom out, zoom %, zoom in, current page / total.
- Fit to width on load, and refit when the pane changes size unless the user has set a zoom.
- Render only pages near the viewport. Keep text selectable.
- Keep download and print in the "more" menu.

## Tools

### 1. Mark scheme (most important)

- Closed: solid pink, split-pane icon, "mark scheme", small `M` key hint.
- Click it or press `M`: the MS opens on the right at 50/50. The label becomes "qp · ms". Click or press `M` again to close.
- Opening and closing must not move the student's place in the QP. Keep them on the same page.
- The panes scroll, zoom and change page independently.
- The divider can be dragged, with a visible grip. Double-click resets to 50/50. Minimum pane width is 320px. It is a focusable `role="separator"` that moves with the arrow keys.
- Remember the split ratio and the MS page on this device.
- Load the MS only when first opened. If there is none, disable the button and say "no mark scheme for this paper yet".
- Below 768px, do not split. Use a "paper | mark scheme" switch that keeps both scroll positions.

### 2. Grades (grade boundaries)

- Opens a popover under its button. The paper stays visible around it. Close with Esc, an outside click or the button.
- Top: "max mark" in mono.
- Then a compact two-column grid: grade on the left, minimum mark and percentage on the right, highest grade first.
- Support both 9–1 and A*–G / A*–E from the data. Do not hardcode grades.
- Below: a "your mark" input that highlights the grade reached and shows how many marks to the next grade.
- State clearly whether boundaries are for this paper or for all papers combined. If combined, the input must ask for the combined mark.
- No data: "no grade boundaries for this paper yet". Never estimate or invent boundaries.

### 3. Mock

The button opens a setup dialog. It never starts the timer by itself.

- Title "start a mock", with one line saying it is a timed, fullscreen run.
- The paper name and session, then two equal tiles: time and total marks, in large mono numbers.
- A yellow notice with the rules **before** starting: the page goes fullscreen, the timer cannot be paused, and leaving fullscreen ends the mock.
- One full-width pink button that repeats the commitment: "start mock · 2h 30m".

While running:

- Show only the paper, paper name, time left, annotate and "finish". Mark scheme, grades and the `M` shortcut are locked.
- Calculate time left from a saved start time, so a refresh or sleeping tab cannot change it.
- If fullscreen is lost, show "go back" with a 10-second countdown before ending, because it can happen by accident.
- If the device has no fullscreen support (such as iPhone), run without it and change the notice to match.
- At the end, show time used, then offer: open mark scheme, enter your mark, mark as done.
- If duration or total marks are missing, ask the student to enter them. Do not guess.

### 4. Done (complete)

- A toggle. Off: empty circle, "done". On: filled check, white pill.
- Updates instantly, and rolls back with a message if saving fails.
- Saved per user, and shown as a check beside that paper in the past papers list.
- Signed out: ask them to sign in and return them to this same paper.

### 5. Annotate

- Switches the current view into annotation mode without changing page, zoom or split.
- A floating pill toolbar appears at the top centre of the paper. It can be dragged by a handle and closed with ×.
- Groups, separated by thin dividers:
  1. select, pen 1, pen 2, highlighter, eraser, text, shapes
  2. clear page, download annotated PDF
  3. undo, redo
  4. close
- Two pens, so a student can write in one colour and correct in another. Defaults: black and red. Number keys `1` and `2` select them. Each tool shows its colour as a small underline.
- Clicking the active pen again opens a small second pill: colour swatches, custom colour, thickness slider and its value.
- Works on both QP and MS. Store strokes per document and page in PDF coordinates, so they stay in place at any zoom or pane width.
- Support mouse, touch and stylus. With a stylus, fingers scroll.
- Autosave. Leaving annotation mode keeps the drawings visible. "Clear page" can be undone.

### 6. Smaller controls

- **Report:** quiet pill with a soft red icon. Short form: wrong file, missing page, blurry, wrong mark scheme, other, plus an optional note. Attach the paper and page number automatically.
- **Bookmark:** toggle, saved per user.
- **Fullscreen:** hides the site header and keeps the tool bar.

## Not in this task

- No "exam script" button or feature.
- No file tree or left sidebar. Use the breadcrumb to go back.
- No AI features in the viewer.
- No redesign of other PapaWiz pages.

## Data

Reuse existing tables where possible. The viewer needs:

- paper: level, subject, code, year, session, paper number, duration, total marks, QP file, linked MS file
- grade boundaries: scope (paper or combined), max mark, grade, minimum mark
- per user and paper: done, bookmarked, annotations, mock attempts
- reports: paper, document, page, reason, note

Row-level security must let users read and write only their own rows. If admin upload cannot link an MS or save boundaries, duration and marks, list what is missing in your plan.

## States and quality

- Loading: page-shaped skeletons in the pane, with the bar usable straight away.
- Failed PDF: a short message and "try again" in that pane only. The other pane keeps working.
- Shortcuts: `M` mark scheme, `F` fullscreen, `1`/`2` pens, `Esc` closes the top layer, Cmd/Ctrl+Z undo. Ignore letter and number shortcuts while typing in a field.
- Visible focus rings, focus kept inside dialogs, and at least 44px touch targets on mobile.
- Motion 150–200ms and simple. Respect `prefers-reduced-motion`.

## Build order

Stop after each step so I can check it.

1. Viewer page, bar and single PDF pane
2. Mark scheme split view and mobile switch
3. Grades, done, bookmark and report
4. Mock
5. Annotate

## Done when

- [ ] At 1440, 1100, 768 and 390px wide, nothing overlaps and mark scheme is always reachable.
- [ ] On page 7 of the QP, opening and closing the MS leaves me on page 7.
- [ ] A line drawn at 60% zoom sits in the same place at 150%, and with the split open.
- [ ] Refreshing during a mock does not reset or change the time left.
- [ ] The mark scheme cannot be opened during a mock, by button or by key.
- [ ] Papers with no MS or no boundaries show a clear message.
- [ ] Only one solid pink control is visible in the viewer at rest.
- [ ] Type check, lint and build pass, and you have looked at screenshots of each state yourself.
