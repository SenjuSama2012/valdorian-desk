Status: ready-for-review

# UI process

The live shell, as of 2026-12-03, is the shadcn collapsible sidebar with light and dark only. That shell is the named frame. The generic-dashboard ban below does not apply to it. Faction paints and the Warhammer token theme are parked. Do not draw them back onto the shell unless a later task says so. Room commands, React Router, and native card drag stay.

The software spine is grill, glossary-resolve, spec, Goldfish, correct, implement, review, done. This is that spine for the glass. A skill drives a stage only when the stage cannot close until that skill's own checks are done. Naming the skill in a sentence is not driving it.

This is for the glass: Vite, React, TypeScript, Bun, the Tauri window, `src/` rooms, and the paint system. The brain still uses the loop in `docs/skills/README.md`. A change that is both glass and brain runs this process on the glass files and that loop on the rest. Goldfish still runs once, on the spec.

The desk is one window. Paint and palette are two switches. Quiet is the only plain state. Coats belong to the paint that owns them. Tokens already set are not a place to invent a hex. Do not touch `docs/visual-system.md` unless the task names it. Do not add a package the work did not name. TypeScript stays on the floor in `docs/TYPESCRIPT.md`.

Skills in `docs/skills/full/`: impeccable, better-ui, choreograph, emil-design-eng, dogfood, stranger-read, to-spec, code-review. Skills still only on Frey's catalog, read from there until they are copied: design-talk, figcraft, explain-interface, web-design-guidelines.

The Craft suite is every app `scripts/craft-bridge.sh list` prints. Figcraft places and reads the mock. Art Craft draws icons, emblems, and other generated assets. Annie Craft is the `anicraft` binary, for a motion reference when the spec already names motion. The rest of that list (vector, photo, pdf, and whatever else the bridge reports) is available for the asset it actually makes. AntiCraft is not part of the suite.

Before an asset or a reference is called unavailable, run that list. If a listed app can make the thing, use it, or export and place the result through the bridge. Do not substitute a generic icon, a Unicode mark, or a stock layout because a Craft app was not opened.

Creative composition is the default. A generic modern dashboard — a side pane, a content area, and a click-to-open row in the manner of Notion or a typical chat UI — is not the default. Use that pattern only when the spec names it. If a stage chooses it anyway, the stage note flags it as a deviation and says why. An unflagged generic layout does not close the stage.

A stage starts by reading its driver. The first note in the stage says which file was read and which close condition is in force. If that note is missing, the stage has not started. Do not open the next stage in the same turn.

## Stages

### 1. Talk

Driver: design-talk. Read that skill before the stage opens. explain-interface joins only when the input is a URL or a screenshot. It explains how that thing was built. It does not rebuild it, and it does not become the look.

Craft: none required. Art Craft and Annie Craft may be looked at if he already handed a drawing or a motion reference. They do not generate the frame in this stage. A research pack may be read for the piece. The pack is not edited.

Driven means a design jam in words, before any commitment to a frame. The problem is explored in loose language. Competing directions for the piece are worked, the homepage or whichever room is named. Judgment calls are made here, while they are still cheap. Back-and-forth is the work. Filed room names are used. Paint and palette stay two switches. Nothing is written into the glossary, an ADR, or a spec. Goldfish does not run. A picture is not drawn yet.

Close when the directions are named, one is chosen or the live alternatives are listed, and the blanks the picture must answer are named. A missing word stays blank.

### 2. Picture

Driver: figcraft, under impeccable. Read both skills before the stage opens. Impeccable is read first so the mock cannot invent a hex, a shadow, or a room the brief did not name. Read `docs/specs/craft-suite.md` before drawing, so the asset is made by the app that owns it and only then placed in Figcraft.

Craft: Figcraft is required. Art Craft is required when the frame needs a drawn asset Lucide does not already cover, and that export is placed in the Figcraft document. Annie Craft is permitted only when talk already named motion. Any other listed Craft app is permitted for the asset it makes. The suite is listed before any asset is called missing. The composition rule above binds this stage.

Driven means the talk becomes one visual artifact. A frame, or a mockup. It carries the judgment from the jam: the chosen direction, what was refused, and the answers to the blanks. Glossary-resolve and Spec take this artifact. The jam stays closed after Picture. Spec may recommend a return to the jam only when the mockup cannot carry the layout. That return is the exception. `file.new`, then the frames, then `ui.render` or a per-frame screenshot. Read fills, strokes, type, and bounds back from the document. Fence any control the glass does not have. Check a named font with `fc-match` before promising it. Coordinates stay page units. One driver on the open file. Do not animate the mock.

A pass draws one room, the room the caller names. The source of truth is `craft-assets/desk-rooms.figcraft`. The pass opens that file, edits only that room's frame, and re-exports only that room's PNG. A full redraw of every frame happens only when the caller asks for it.

Close when one screenshot per frame is saved and the picture proposes the tokens that Spec later locks, or a clash with a token already set is written down as a blank.

Skip this stage only when the work does not change where anything sits. Say that in one line. A layout change cannot skip it.

### 3. Glossary-resolve

Driver: grill-with-docs, against `GLOSSARY.md`, `DESIGN.md`, and `docs/visual-system.md`. Read that skill and those three files before the stage opens. Do not write the spec in this turn. Do not run Goldfish.

Craft: none. This stage files words. It does not draw.

Driven means two checks, and both are required. Every term the picture and the talk will put in the spec, when it names a visual concept, a state, a token, or a component, is checked against the glossary. A term with no entry fails. A term with two meanings that fight, such as frame for both the picture and the Custodes border, fails. A term the glossary defines one way, and the coming spec would use another way, fails. A term that already matches passes. Quiet terms that are fine as they stand pass through.

The second check is for a visual or artistic concept. It must also trace to `DESIGN.md` or `docs/visual-system.md`. A term that passes the glossary and has no grounding in either file fails. Add it to the design doc or the visual system before Spec starts. Do not leave the gap for the spec to paper over. Do not invent a color word the glossary was told not to hold. A color job is filed in the design doc or the visual system. The word that names the thing can be filed in the glossary.

Close when every such term has passed both checks, or the failure has been defined or disambiguated in the glossary and, for a visual concept, grounded in `DESIGN.md` or `docs/visual-system.md`. A fail still open stops the line. Spec does not start.

### 4. Spec

Driver: to-spec, with impeccable as the visual authority inside the write. The talk, the picture, and a passed pair of checks are the input. Do not interview again. Do not use a term that failed the glossary or that has no grounding in the design doc or the visual system.

Craft: none required. The spec may cite the Figcraft frames and the Art Craft exports the picture stage saved. It does not generate a new asset and then treat that asset as decided. If the recommended layout is the generic dashboard pattern, the spec must say so in those words. Otherwise that pattern is a deviation and does not get written in as the quiet default.

Driven means one file in `docs/specs/`. It names the room, the files allowed to change, and the files that must not. It uses the spacing scale 8, 12, 16, 24, 32. It says which paint shows plain names and which shows coats. If more than one layout is possible, it writes the options and one recommendation. It does not add a token the picture did not measure.

Close when the file is on disk and a builder could implement it without choosing a layout the file left open.

### 5. Goldfish

Driver: stranger-read. No Craft app is opened. The readers see the spec, not a live Craft file. Design specs get the same blind read as any other spec. Three fresh readers. They do not remember the talk or the picture. A design spec is a spec. Skipping the readers because the work is visual is the failure this process exists to stop.

`GLOSSARY.md`, `DESIGN.md`, and `docs/visual-system.md` are already settled by Glossary-resolve. Goldfish must not re-flag vocabulary, a term's definition, or design-doc grounding. The readers see only the spec. They hunt for two things: a sentence where the spec contradicts itself, and a sentence that leaves the builder choosing between options. If a reader flags a term the gate already settled, that is a process error, not a spec finding. Note it as such. Do not count it against the spec. The report is `docs/specs/<name>.goldfish.md`.

Close when that report is on disk beside the spec. Do not correct the spec in this turn.

### 6. Correct

Driver: impeccable, folding the Goldfish report. Figcraft or Art Craft may be reopened when a finding is about a frame or a drawn asset. No Craft app is required. The brief wins over taste. A finding the file already answers is contested in the spec, not silently dropped. A finding only the user can answer is handed back. It is not guessed.

Driven means the spec is edited from the report, and the report's items are marked fixed, contested, handed, or dropped.

Close when every Goldfish item has one of those four marks. A missing mark is a stop.

### 7. Implement

Driver, in this order, on the files the spec names.

Implement does not start until Goldfish and Correct have both closed. The spec on disk is not final until Correct has marked the Goldfish report. If Spec sent the work back to the design jam, Implement waits. That return finishes, and the spec is resolved again through Glossary-resolve, before any building.

1. Read emil-design-eng before this work. It drives the component. Press, hover, focus, empty, and disabled exist or are named as absent. A polish note does not outrank a broken control. Keyboard use works. The room still opens when it is empty.
2. Read better-ui before this work. It drives optical polish after the interaction works. Values are exact. The project's flat sheet is a preference, not a finding, so do not add a shadow to satisfy the skill. Do not invent a token. Two different treatments of the same detail are a finding.
3. Read choreograph before this work. It drives motion only when the spec names motion. One entrance per container. Nothing the user opens all day gets a stagger. Motion must not block a click. `prefers-reduced-motion` kills it. If the spec names no motion, leave the existing motion tokens alone. Adding a new animation returns to stage 4.
4. Read web-design-guidelines before this work. It drives the close of the stage. Read its bundled rules. Review the touched files. Write the `file:line` findings.

Craft: Art Craft is required when the spec calls for a generated asset, and permitted when the glass needs a reference the spec already points at. Annie Craft is permitted when the spec names motion and a motion reference is needed. Figcraft is permitted to check the mock against the glass. Any other listed Craft app is permitted for the asset it makes. List the suite before saying an asset is unavailable. A generic dashboard laid down here, when the spec did not name it, is a deviation and is flagged in the stage note with a reason.

The stack stays the stack. Dev server is `http://127.0.0.1:1420/`. CSS and components hot-reload. Do not rebuild for that. Paint is `data-paint`. Palette is `data-palette`. Names go through `wornName`. Icons stay Lucide at stroke 1.5 unless the spec names an emblem. A change scoped to Home does not edit another room.

Close when the four drivers have each left a note: what was checked, what failed, what was fixed. A note that says the work was judged by eye, with no skill file named, does not close the stage.

### 8. Review

Two drivers. Neither replaces the other.

Craft: none required. Figcraft may supply a frame screenshot to set next to the running room. Do not generate a new asset in review.

code-review runs in a fresh chat that did not write the diff. It checks the TypeScript floor, that paint and palette were not collapsed, and that the diff stays inside the files the spec named.

dogfood runs the desk at `http://127.0.0.1:1420/`. Scope is the room in the spec. Exercise Quiet and one paint that is not Quiet. Click the changed path, including empty and the narrow sheet. Capture what broke. A single screenshot is not the review.

Close when the fresh review exists and the dogfood note lists what was clicked. A red finding fixes the glass. It does not rewrite the spec, unless the finding is that the spec cannot be built. That one returns to stage 4.

### 9. Done

He looks at the window before the work joins the main line. Done is that look, not the agent's last note. No Craft app runs in this stage.

## Return or advance

Advance only when the current stage's close condition is met.

Return to talk when a room is renamed, or paint and palette get baked into one choice. Return to glossary-resolve when a term the spec would use has no entry, two meanings that fight, or, if it is a visual concept, no grounding in `DESIGN.md` or `docs/visual-system.md`. Spec does not open on that term.

Return to picture when the spec describes a placement that was never drawn, or the mock and the spec disagree about where something sits.

Return to spec when implement wants a new token, a new animation, a new room, or a second card for a room the spec said appears once.

Stay in implement when web-design-guidelines or emil-design-eng finds a broken state on a component the spec already named. Fix it there.

Stay in review when dogfood shows the running room does not match the spec. Fix the glass. Do not open a new spec to explain the bug.

A Goldfish blocker stops the line. Do not implement around it.

## Handoff

The stage that closes names the next stage and the skill file the next stage must read first.

The next stage's first act is to read that file. It writes the path and the close condition it is under. Then it works. If it starts from memory of the skill, it has skipped the skill.

Nothing is optional because the last stage felt finished. Picture does not skip because talk was clear. Glossary-resolve does not skip because the words felt familiar. Spec does not skip because the picture was clear. Goldfish does not skip because the spec was short. better-ui does not skip because emil-design-eng already looked. dogfood does not skip because the typecheck passed.

## Sub-agents

A sub-agent may run the whole process: talk, picture, glossary-resolve, spec, Goldfish, correct, implement, review, and done. It inherits the process as written. It reads each stage's governing skill file before that stage opens. Goldfish checkpoints and the anti-generic deviation rule apply to its run the same way they apply to a direct run. Done is still the person at the window, not the sub-agent's last note.

The orchestrating agent keeps stage order and the handoffs. A sub-agent does not open the next stage on its own, and it does not skip a checkpoint because it is a sub-agent.

## Micro-tweak

A spacing nudge, a hover, a color value, or copy on a surface that already has a spec skips talk, picture, glossary-resolve, spec, and Goldfish. It does not skip the skill. The one skill that owns the tweak still drives it: better-ui for optical values, choreograph for motion that already exists, web-design-guidelines if the change is markup. One line goes in the progress section of `AGENTS.md`. A new layout is not a micro-tweak.

## Completion, archive, and deletion

This is a product decision for cards on a board. It is not stage 9. Stage 9 Done is the person looking at the window. Completion here is a card leaving the working columns.

Three layers, and the builder has the motion, the exact timing inside the ranges below, and the wording of the gate.

Completion is a column cards slide into. The landing is soft. The card stays visible. It may auto-collapse after a day.

Archive is the default off-ramp. A card slides one way off the board into a recoverable bin. It can be pulled back for a week or two. The recover window stays that range until a later pass names one number.

Deletion is the exception, and it has to be meant. It is the only gated action. The gate is a confirm step or a short delay. After it, the card is gone.

The left navigation pane of the Boards room keeps one button, labeled archive/trash. It expands to show both destinations. The pane stays clean. The destructive choice is one extra click away. The room-scoped pane already named for Boards is the pane this button sits in.

Two views show trashed and archived cards.

A filter toggle on the Boards room hides archived and trashed cards from the normal board view.

A separate trash room opens from that same nav button. It lists a board name and, under it, every card on that board that is ready to be trashed. The view is a listing. Each row is the card, with its name and all of its information, a delete button at the end of the line, and a checkbox. Checking cards enables a mass delete: one delete button, then the same confirmation. Unchecking leaves those cards out of the mass delete.

The Home picture at `craft-assets/home-picture.png` was not redrawn. That frame is the Home glance: six plates and their lines, and no board, no card, and no nav. A trash-room frame is a planned addition to Picture. It is not on that file yet.

## Boards

Boards is the one room that needs both a left navigation rail and a right pane. The left rail is the minimal default for a content room. The right pane holds the card editor. Other rooms are decided one room at a time. Home is a dashboard and needs neither rail.

The Boards background carries the same parchment as Home. Same material, dialed back a notch in opacity so the grain stays faint and does not compete with the denser columns and cards.

Clicking a card opens a read-only preview in a pane on the right edge of the window. The preview shows the title and the card's details. An Edit button on that preview swaps the same pane into the full editor. The pane is fixed to the window, not to the columns. It is vertically centered in the column area, and it can be dragged. Close is an X icon, with space between that icon and the card content. Simple and Advanced sit on the right. The calendar and the clock each open a dropdown under their text field. Choosing a date closes the calendar. The clock closes when its check keeps the time, and its X cancels. That check and X sit with a clear gap above them.

Under the Complete or Reopen row, and the Archive or Restore button beside it, a horizontal line divides the pane. Below that line sit Mark for Diablo, then Send to Diablo. Send to Diablo appears only when the card is marked, dated, and has no thread. Under those buttons, the conversation is its own pane. It scrolls, and its height is capped so it does not take over the editor. The reply field and its send button sit at the bottom of the editor, in view, and they do not scroll away with the conversation.

## Boards toolbar

Add board and delete board are icon-only compact buttons. They do not spell out Add or Delete. They match the other iconified actions: send, book, and navigation.

## Boards column aesthetic notes

The remove-column control is a small delete icon in the top right corner of each column, replacing the previous remove-column button.

An empty column shows no placeholder text. Padding and margin alone make the space read as intentional. Any empty-state content that does exist sits above that column's add box, the input for a card on that column, such as "add to today".

In Quiet, column borders are rounded, the same soft corner radius as the rest of that look, about 4 to 8 pixels.

The new-column control sits in a slim bar directly under the toolbar row. It is outside the toolbar and above the columns, not at the bottom of the board. The button is compact and always visible, and it stays clear of the sort menu and the board selector above it.

## Calendar

Calendar carries the same parchment as Home and Boards. Same material, dialed so the grain stays faint behind the grid. The parchment is a desk-wide surface.

The Calendar title comes off the top of the room. The month label and the grid carry the room. The subheading stays. It holds the month, week, and day toggle, and the note-or-task line. The month and year view buttons become one compact icon toolbar. Previous and next are chevrons flanking the month name, one grouped control. The date format selector moves into that toolbar, on the right, as a small dropdown. The add-event control leaves its place under the grid and joins that same row as a compact button, so the event actions sit with the view controls. Padding stays generous, so the controls do not look dropped onto the sheet.

In the month view, each event inside a day cell is a bubble. The bubbles stack down the cell. Their color follows the event type. A click on a bubble opens that event.

Today stands out in that grid by a ring or a soft tint. When a day holds more bubbles than fit, a plus-N-more chip sits at the bottom of the cell. A click on the chip opens the rest. Weekend columns are dimmed, or their headers take a shifted color, so weekdays and weekends read as different textures without extra chrome.

Week has two layouts, and a compact toggle in the month and year toolbar switches them. The default is vertical columns, with the hours running down. The other is horizontal rows, with the events laid across. Both stay. The toggle does not retire one of them.

Hour labels sit in a narrow gutter on the left. Light half-hour lines guide the eye and do not clutter the grid. An event is a rounded block that shows its title and its time. A taller block also shows its description. Drag to resize and drag to move are a later pass. They are not this layout.

In the day view, the overnight hours, roughly midnight to 6am, collapse into a thin band. That band opens on hover, so the waking hours keep the real vertical room. A line marks the current time and moves down the day as time passes. An event block is wide enough for its title, its time, and one line of note without wrapping. When the content does not fit, the block itself is the click, and it opens the preview pane above the Diablo talk.

Three further suggestions for the day view. A mini scrubber on the far edge jumps to any hour without scrolling. A click on an empty time slot adds an event at that exact time. Event color by type stays the same as the month-view bubbles, so an event reads the same wherever it appears. A snap-to-now button jumps the day to the current hour, so the person is not left hunting for where they are.

The Diablo talk pane sits on the right of the Calendar room. The person can resize it. Its top edge stops on the same line as the month and year toolbar, the same ceiling used on Boards. That toolbar spans the full width above both the views and the pane. Month, week, and day each take the space that remains on the left and fill it. Day runs long down the page and uses that vertical room. Month uses the width to the left of the talk pane.

## Focus room

Focus carries the same parchment as Home and Boards. Same material, dialed so the grain stays faint behind the room. The parchment is a desk-wide surface.

A status bar sits at the bottom of the window. It stays there in every room. It holds playback controls, a volume control, and a place for a focus timer. The timer is a placeholder.

The player dock takes its cue from the quiet read-along on the Reader frames 27 and 30: play, time, speed, a local voice, and a control in the manner of Follows. It is a quiet, small version of that dock, not a copy of the frames. The dock is the way in. A button on it opens the fuller sound panel from frame 29: ambience scenes that loop on this machine, and doors to Spotify, Apple Music, and YouTube Music. The library is not copied here.

Focus is a room. It opens into the main area above that bar. The bar does not move when the room opens.

## Chat

Chat is a room for conversations, with people or with Diablo. It is a content room, so it takes the minimal left rail, the default for a content room.

Under Quiet, Chat reads like Grok on the web: a modern conversation that fills the room. The Chat title comes off, and so does the subheading. Every Hermes agent can be selected in this room. When the command `list_chat_threads` is not found, that failure shows as a toaster. It does not break the view.

Still open, for a later pass: the message list, the composer, and the thread sidebar.

## Lyceum

Lyceum is the writing desk, and the page. The coat is Scriptorium. It is a quiet writing desk. A draft opens as a plain writing surface. The room takes its scale from Dan Coe's Eden Project: a personal knowledge and writing place of high complexity. Writing, research, work with an agent, and the wiki can all be open at once.

The editor and the live preview sit side by side, in the manner of Obsidian. The markdown editor is the center, the writing surface. The page tree stays, for moving among the documents. Hermes agents can be selected here. The agent chat sits on the left. From that chat an agent pulls and pushes edits to the files. A browser opens as a pop-over that slides over the preview, for research or for a link an agent suggests. It is that overlay, not a tab in the left pane. When the wiki-managing agent is the one at work, the knowledge wiki comes up inside the room.

A code block is a must. It renders with syntax highlighting, and each block carries a copy button.

Three more musts. Every page keeps a version history, so a draft can be rolled back. A split view shows two documents side by side, so one can be open for reference while the other is being written. A mention of another page by name becomes a tappable link, and each page shows which other pages point to it.

Outline mode folds a long draft down to its headings, so the shape can be rearranged at a glance. Focus mode dims everything but the paragraph being written. Templates are starter pages for common kinds of document, such as meeting notes or a research log, and they are started from the page tree.

A daily note makes a page for the day on its own, and that page links into a calendar view. A graph shows the pages as connected nodes, joined by the links between them. A quick-capture hotkey, from anywhere in the desk, drops a thought onto an inbox page without opening Lyceum.

Pinned pages are the documents touched every day. They sit at the top of the page tree. Reading mode strips the editor chrome and shows the text alone, for a long read. Export writes the page out as markdown, as a PDF, or as plain text, so the writing is not locked in the app.

Spellcheck lives in the editor. A fresh page can carry a rotating writing prompt, or a word of the day, at the top. Collaborative cursors let a second person, or an agent, type on the same page at the same time.

A minimap, or an outline rail, sits on the far right edge and shows the page’s headings, so a long document can be jumped. Footnotes and endnotes render in the text, and a hover opens them in a small popover. In focus mode, a zen timer pulses the edges of the current paragraph, a soft beat rather than a hard dim.

Inline math and LaTeX render in the page, for technical writing. A citation manager attaches sources to a page and formats a bibliography from them. Pages can carry tags, and a tag browser groups those pages beyond the file tree.

A diff view sets any two versions from the history side by side. Images, audio, and video embed in the page and render there, each with a caption. A writing panel shows words written per day, the streak, and the pages created.

A command palette, opened with Ctrl or Command K, is the one door for every action: formatting, navigation, templates, capture, and export. Each action is found by name. The page saves on its own, and a small saved mark is the only notice. It never opens a dialog. The writing surface can take a paper texture, or a line guide, of its own. That choice is separate from the room’s parchment, for a person who wants the feel of lined paper while drafting.

There is no formatting bar that stays on the page. Keys and the slash menu are how the writing is marked up. A light way to recall those keys stays with the surface: a small help affordance, or an entry in the command palette, so the person does not have to leave the page to remember them.

The Lyceum title comes off. The subheading stays.

When the page has no draft, the line says the page is blank. It does not use the old empty line, "No incipit yet." An incipit is the opening of a text. That word was the empty state, and it read as a broken phrase.

A failure shows as a toaster. It does not break the view.

## Library

Library is the room that was the book. The coat is Athenaeum. It is a content room, so it takes the minimal left rail, the default for a content room.

The First Principles Reader mockup is the chrome for this reader. A shelf of books, then an open spread. The top bar holds back, the title, a level seal, a Basic or Scholarly switch, and icons for sound, search, marks, type, and theme. A strip along the bottom holds the chapter, a progress track, the page numbers, and the time tonight. Panels slide over for contents, search, and type and theme. Selecting words offers mark, note, ask, and send on. Foliate-js paints the EPUB pages under that chrome. John Factotum maintains it. The license is MIT. It is headless plain JavaScript. The team writes TypeScript wrappers around it. It is not rewritten in TypeScript or in Rust. PDF.js paints the PDFs. The Tauri window is WebKit, so the content security policy will have to change to hold the reader. A protected EPUB is not supported.

The book this room is built around is Adler’s How to Read a Book. Questioning sits in side panes, arranged by Adler’s four levels of reading. Highlighting and notes are in. Selecting words still offers mark, note, ask, and send on. The intelligence here stays on the surface. The deep reading analysis stays in the separate First Principles Reader project.

A Hermes agent sits in that side pane, beside the four-question rail. The person talks to it while reading philosophy and books heavy with citations, and calls on it when help is wanted. It is a conversation in the pane. It is not an analysis engine.

The person will walk the mockup frame by frame and say which of those pieces come across and which stay behind.

A level badge sits on the bottom strip, beside the chapter and the page. It shows which of Adler’s four levels this reading is in. It changes when the level toggle changes. Over time it shows whether a reading is staying in a lower level, such as inspectional, on a book that deserves a deeper sitting.

When the Hermes reading agent notices a long stay at one level on a dense passage, it offers a gentle nudge to step up to the next level. A margin note keeps the Adler level the person was in when they wrote it, so later the notes can be filtered by how deep the reading was.

Two choices are pinned. The time tonight on the bottom strip stays. It is the reading time of this sitting, shown beside the chapter and the page. Send, on a selection, carries that passage to the Hermes reading agent in the side pane, as a quoted message the person can then discuss. It stays in that conversation.

The reader chrome follows the quiet language of the desk: faint parchment, soft corners, icon-first controls, no bar that stays on the page, and generous padding. That covers the top bar, the bottom strip, the sliding panels, the selection actions, the four-question rail, and the level badge.
