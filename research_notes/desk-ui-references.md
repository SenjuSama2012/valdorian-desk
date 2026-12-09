# Desk UI references

Notes only. Read on 2 December 2026 by fetching the pages below. This file does not change the shell.

Home stays a dashboard: widgets, plus the five doors (Focus, Boards, Lyceum, Library, Chat). Calendar is a preview widget that opens the Calendar room. Themes is a word in the bar, not an icon and not a door. Navigation stays one word bar (current room name, Back, one room switcher, the word Themes) plus the doors on Home. The look stays flat paper: room behind, paper on it, a line between them, 2px corners, Mark once per screen. Quiet is the default, with no drawings.

The point is patterns worth studying. It is not a new map of the rooms.

Height was asked for and is not used. `https://height.app/` did not complete a TLS handshake from this machine. The Internet Archive copy from 4 March 2024 (`https://web.archive.org/web/20240304110556/https://height.app/`) is a client-rendered page whose readable text is the title “Height — AI project tool for builders” and the description “Autonomous project collaboration tool, powered by AI.” No home layout could be read, so nothing is taken from it.

Amie was asked for as a calendar desk. The live site `https://amie.so/` is a meeting-notes product (“Run your workday on autopilot with AI agents”). The old calendar product is not what that page describes. The calendar glance below comes from Cron’s remaining page and from Notion Calendar.

## 1. Widget homes

### Notion Home

- Name: Notion, sidebar and Home
- URL: https://www.notion.com/help/navigate-with-the-sidebar
- What it shows first: Home is a tab of sections. The help lists Upcoming events, Recents, Favorites, Agents, Teamspaces, Shared pages, Private pages, and Notion apps. My Tasks, Library, Marketplace, Help, and Trash stay at the bottom of that tab. Upcoming events are a short list, with Open in calendar on an event.
- How a module opens the real surface: a section can Open in Library, which is the full list for that section. An event can open in the calendar. A notification in Inbox goes to the source page.
- How a module is added: the same menu shows, hides, and reorders sections, sets how many items a section shows, and can add a section such as a database view. Reset puts the tab back. Pages and content are not affected. The help says two things stay put: Inbox in the top-right corner, and the workspace name.
- Pattern to steal: a home is a list of sections you can show, hide, and reorder, and a section opens the real list. Adding one does not add a destination to the chrome.
- What would fight the flat sheet: Notion’s own FAQ says the full-page Home is gone. Home is now part of the sidebar, with tabs, icons, a search window, and a red badge on Inbox. That is a side column that grows controls. The desk keeps Home as the sheet.

### Notion dashboard view

- Name: Notion, Dashboards view
- URL: https://www.notion.com/help/dashboards
- What it shows first: a database view made of widgets. Each widget is itself a database view (table, board, calendar, chart, timeline), from one database or several.
- How a module opens the real surface: the help describes editing the widget in place (filters, sorts, groups, visualization). It does not describe the widget as a preview that leaves for another room. A global filter can apply across widgets that share a property.
- How a module is added: Edit mode, then a + on a row or at the bottom. Pick an existing view or make one. Cap: 4 widgets per row, 12 widgets total. Duplicate and delete sit on the widget. The application header does not gain a control for each widget.
- Pattern to steal: a new module is added inside the sheet, with a hard cap, and the surrounding chrome stays the same.
- What would fight the flat sheet: the widget is the working tool (resize handles, edit mode, charts). That is the room, drawn small. Home’s widgets stay previews.

### Linear: Inbox, My issues, the projects page, dashboards

- Name: Linear Inbox
- URL: https://linear.app/docs/inbox
- What it shows first: “The Inbox is your notification center.” It lives in the sidebar. Priority is a separate tab of notifications that need attention. G then I opens it from any page.
- How a module opens the real surface: click a notification and the issue opens in a special Inbox view, where you can act on the notification and edit the issue.
- How a module is added: you do not add Inbox modules. Display options change what is shown (snoozed, unread first, priority filter). The sidebar item stays one item.
- Pattern to steal: the home of attention is one named place, and opening an item lands in that item, not in a second copy of the list.
- What would fight the flat sheet: Inbox is a sidebar destination, with a badge count, right-click menus, and keyboard chords. The desk does not grow a sidebar, and Chat is not this inbox.

- Name: Linear, My issues
- URL: https://linear.app/docs/my-issues
- What it shows first: “a curated view that shows your most pertinent issues,” split into assigned, created, subscribed, and recent activity. It sits in the sidebar under Inbox.
- How it opens the real surface: it is already a working list of issues. G then M goes there.
- Pattern to steal: one named view of “what is mine,” not a second board.
- What would fight the flat sheet: four tabs inside a sidebar item. A Focus or Boards widget on Home should stay a gist and one or two cards, then open the room.

- Name: Linear, a new home for projects
- URLs: https://linear.app/changelog/2024-06-17-a-new-home-for-your-projects and https://linear.app/docs/projects
- What it shows first: “a new Projects page that acts as a single home and entry point for all of your projects,” reached from the sidebar. Saved views pin to the top of that page (the changelog’s examples: a pipeline board, an in-progress list, a launch calendar).
- How it opens the real surface: “To explore a specific project, click on it to access the project overview.” The overview holds the summary, properties, documents, description, and milestones. The issues are a tab beside Overview, not the first paint of the home.
- How a module is added: a saved view attaches to the projects page or to a team’s projects page. The docs say those attached views can be dragged into order and “are displayed as tabs.”
- Pattern to steal: the home is an entry point; the click opens the overview of one thing. A saved slice can pin to that page without a new app-level destination.
- What would fight the flat sheet: pinned views become tabs on the page, and the page is still a sidebar destination. Tabs that grow are the failure the word bar is already avoiding.

- Name: Linear dashboards
- URL: https://linear.app/docs/dashboards
- What it shows first: “insights from across teams and projects onto a single page,” as charts, metric blocks, and tables. Enterprise only.
- How a module opens the real surface: “click any slice or metric to open a filtered view of the underlying issues.”
- How a module is added: “Add to dashboard” from an existing insight, or New dashboard from the Dashboards tab on Views. An insight can sit on more than one dashboard. Dashboard-level filters can be hidden after save “to reduce visual clutter.”
- Pattern to steal: a module is a window onto records that already exist, and the click opens those records filtered.
- What would fight the flat sheet: the same page says this works “without needing to navigate away.” Charts and metric blocks are the work. Home does not become an analytics board.

### Cron, now Notion Calendar

- Name: Cron, and Notion Calendar
- URLs: https://www.cron.com/ and https://www.notion.com/product/calendar
- What the live pages say: Cron’s page says “Cron is now Notion Calendar.” The product page’s first line under the name is “It’s time.” Then “See your schedule at a glance,” a menu-bar way to join a meeting, and “View your schedule at a glance and add events quickly with iOS and Android widgets.” Deadlines from Notion sit alongside events. The full calendar is its own app.
- How the glance opens the real surface: the widget and the menu bar are the short look. The calendar app is the tool (time zones, scheduling links, dragging database items).
- How a module is added: the product page does not describe a widget registry. It describes connecting calendars (Notion, Google, Apple) into the one calendar.
- Pattern to steal: the first paint of a calendar is a glance (menu bar, phone widget, “at a glance”), and the room is a different surface.
- What would fight the flat sheet: a separate calendar app, a command menu, and phone widgets that are a second product. Calendar on the desk is the room the preview opens, the one Diablo keeps, not a second calendar.

### Craft

- Name: Craft
- URLs: https://www.craft.do/ and https://www.craft.do/blog/making-remote-work-with-daily-notes
- What the home shows first: the product page leads with “Your space for notes, tasks, and big ideas,” then names Docs, Tasks, Calendar, Whiteboards, and Daily Notes. The planning block on that page is a day (“1 Dec / Today / Tuesday”), a short task list, two reminder times, and a journal fragment (“This note isn’t urgent. It’s observational.”). Spaces are the switch between “work mode and personal mode.”
- How a module opens the real surface: the page is marketing, so it does not document the click. What it shows is the difference: the day, the two tasks, and the fragment are not the calendar, the task database, or the document.
- How a module is added: the page does not document an add-widget control. The +/− marks on that page read as expanders in the marketing layout, not as a registry. The Daily Notes post (6 July 2023) is a workflow essay about a shared daily update, not a description of chrome.
- Pattern to steal: a calm desk can put a day, a couple of tasks, and a fragment of writing on one sheet, each of them obviously smaller than the tool it belongs to.
- What would fight the flat sheet: whiteboards, embedded tasks inside documents, collections, and a marketing page built from overlapping cards. Those are extra layers. Lyceum stays the writing room; a widget may show a fragment, and the click opens the room.

### iA Writer

- Name: iA Writer
- URL: https://ia.net/writer
- What it shows first: the writing surface. “No buttons, no popups, no title bar.” “Just write. Worry about formatting later.” “Every feature in iA Writer earns its place. Nothing competes with your words.” “Nothing distracts, nothing decorates.” A quoted review calls the program “a white rectangle” and “a scalpel in a world of Swiss army knives.”
- How a module opens the real surface: there is no widget home. The library is off the page (the Apple Design Awards note on the same page describes swiping right for the library and left for preview). Preview is where styling happens, after the writing.
- How a module is added: it is not. The product argument is that features are refused until they serve the sentence.
- Pattern to steal: the writing room is the page. Formatting, the library, and the preview wait until he asks. A Lyceum widget on Home can be a fragment; the room itself does not carry a dashboard.
- What would fight the flat sheet: Focus Mode fades the rest of the page, and Syntax Highlight paints parts of speech in color. Quiet has no drawings and Mark is once. Fading the page and coloring words are a second skin. The product photographs also sit on device shadows; that is their marketing, not the sheet.

## 2. Flat paper and editorial systems

### Linear’s interface notes

- Name: Linear, design reset and the 2026 refresh
- URLs: https://linear.app/now/a-design-reset (Karri Saarinen, 27 March 2024), https://linear.app/now/how-we-redesigned-the-linear-ui (28 March 2024), https://linear.app/now/behind-the-latest-design-refresh (Charlie Aufmann and Maxime Heckel, 12 March 2026), https://linear.app/method/introduction
- Stroke and surface: the 2024 post says themes are generated from three variables (base, accent, contrast) in LCH, so light, dark, and high contrast share one machine. Surfaces are named by elevation: background, foreground, panels, dialogs, modals. The 2026 post says borders had proliferated; they reduced separators and softened contrast so “structure should be felt not seen.” The default palette moved from a cool blue-gray toward a warmer, less saturated gray.
- Type: the 2024 post says they use Inter Display for headings and Inter for the rest, so the heading can be more expressive while the body stays readable.
- What they refuse, in words: “Don’t compete for attention you haven’t earned.” Navigation should recede once you have arrived; the sidebar was dimmed because it stayed bright after the destination was open. They cut icon use, removed colored team-icon backgrounds, and “limit[ed] how much chrome (blue in our case) was used” in the color math. The Method page says the tool should not make you its designer: “Say no to busy work.”
- Pattern to steal: the working surface gets the contrast; chrome that only orients is quieter; one accent is an input to the theme, not a coat; a display face for the one name and a plain face for the rest.
- What would fight the flat sheet: elevation as a stack of surfaces, a sidebar, compact tabs with rounded corners, and icons as the way projects and statuses are recognized. The desk has two layers and a line. Mark is a thin edge, once.

### Vercel, Web Interface Guidelines

- Name: Vercel Design, Web Interface Guidelines
- URL: https://vercel.com/design/guidelines
- Stroke and surface: the Design section says “Layered shadows. Mimic ambient + direct light with at least two layers.” “Crisp borders. Combine borders & shadows.” “Nested radii. Child radius ≤ parent radius.” Borders and shadows on a tinted ground should share that hue.
- Type: tabular numbers for comparisons; curly quotes; the ellipsis character; icons have labels; do not rely on color alone.
- What they refuse: animation that does not clarify cause and effect; color as the only status; icon-only controls with no name; a control that looks interactive and is not.
- Pattern to steal: status is a word as well as a color; numbers that you compare use a tabular or mono face; motion is rare and interruptible.
- What would fight the flat sheet: the shadow recipe itself, nested decorative radii, and hue-tinted shadows. Those are a third layer. Paper on the room, plus a 1px line, is the whole depth.

### Radix Themes

- Name: Radix Themes
- URLs: https://www.radix-ui.com/themes/docs/theme/color , https://www.radix-ui.com/themes/docs/theme/radius , https://www.radix-ui.com/themes/docs/theme/shadows
- Stroke and surface: accent is “the most dominant color in your theme,” used for primary buttons, links, and other interactive elements, on a 12-step scale. Radius is one theme factor: none, small, medium, large, full. Full turns a button into a pill; a checkbox is kept from becoming fully round so it is not mistaken for a radio. Cards, dialogs, and popovers inherit the theme radius and do not take their own. Shadows are a 6-step scale: inset, classic panels such as Card, smaller overlays such as Hover Card and Popover, and larger overlays such as Dialog.
- Type: not the point of these pages. The styling guide says components are closed: change them through props and tokens, or build a new component from the same tokens.
- What they refuse: one-off styling that reaches into a component. A theme is a set of tokens (accent, gray, radius, shadow), and changing the tokens is a breaking change.
- Pattern to steal: corner radius is one token for the whole theme, so a sheet can sit at the small end of the scale (none, or the first step) without restyling each control. A skin swaps tokens. It does not redraw the rooms.
- What would fight the flat sheet: the shadow scale, the pill at radius full, dialogs and popovers as lifted panels, and accent on every button and link. Mark once means the accent is not the color of every control.

### GOV.UK Design System

- Name: GOV.UK Design System, colour, header, service navigation
- URLs: https://design-system.service.gov.uk/styles/colour/ , https://design-system.service.gov.uk/components/header/ , https://design-system.service.gov.uk/components/service-navigation/
- Stroke and surface: colour is a job. Text is `#0b0c0c`, secondary text `#484949`, border `#cecece`, body background `#ffffff`, template background `#f4f8fb`. Brand is one functional colour (`#1d70b8`). Focus is `#ffdd00` and “only” for the element that has keyboard focus. Error and success are their own jobs. The instruction is to use the functional colour in the context it was designed for, and not to copy hex values out of the system.
- Type: the system has a type scale, a typeface, and headings as their own styles (linked from the same Styles section). The colour page’s rule is the one that matches the desk: a surface takes its colour from a job.
- What they refuse: the header page says the masthead “should only show the GOV.UK logo and any GOV.UK-wide links and tools.” “Do not add the menu of GOV.UK topic links.” “Do not show service name or navigation links in the GOV.UK header.” Service name and in-service links moved to Service navigation, a separate component.
- Pattern to steal: colour by job, with focus and brand reserved, and a header that is not allowed to collect a link per destination.
- What would fight the flat sheet: brand blue on links throughout the page (that would spend Mark on every link), the yellow focus block as a fill, and a second navigation row under the header. The desk’s bar already holds the room name. Service navigation must not be copied as another bar.

### Butterick, and the print-like rule

- Name: Butterick’s Practical Typography
- URL: https://practicaltypography.com/summary-of-key-rules.html
- What it says: “The four most important typographic considerations for body text are point size, line spacing, line length, and font.”
- Pattern to steal: the long sit is those four. A room name in a serif, the small notes in a sans, a time in a mono, at sizes you can read for an hour. Line length stays a measure, not a stretched dashboard.
- What would fight the flat sheet: this is a book about body text, and the site sells display faces. It is not a license to decorate the sheet, and it is not a widget layout.

iA’s physical notebook film (`https://ia.net/topics/paper-alchemy-the-making-of-ia-notebook`, 20 March 2026) is about cutting and sewing paper. It is not an interface. The interface lesson is the Writer page above.

## 3. Doors, a preview, a bar that does not grow

### Apple, widgets

- Name: Apple Human Interface Guidelines, Widgets
- URL: https://developer.apple.com/design/human-interface-guidelines/widgets
- The pattern: “A widget provides quick access to essential information and focused interactions.” People tap or click a widget to launch the app. “Ensure that a widget interaction opens your app at the right location.” The Stocks example opens on the symbol the widget was showing, not on a front door. “Display only the information that’s directly related to the widget’s main purpose.” Every Calendar widget “remains centered on events” while larger sizes add range, not a second product. “Avoid mirroring your widget’s appearance within your app.”
- Pattern to steal: the calendar preview, and a Focus or Boards widget, show the gist and open the room on that gist. They do not contain the room’s tools (piles, spans, Talk to Diablo, columns).
- What would fight the flat sheet: many sizes, tinted and clear and Liquid Glass appearances, visionOS widgets that cast a shadow, buttons and toggles inside the widget, and brand color as a coat. A desk widget is paper. One tap target is enough: open the room.

### Apple, tab bars

- Name: Apple Human Interface Guidelines, Tab bars
- URL: https://developer.apple.com/design/human-interface-guidelines/tab-bars
- The pattern: a tab bar is for top-level sections, not for actions. “Avoid overflow tabs.” When items do not fit, the trailing tab becomes More, and “the More tab makes it harder for people to reach and notice content.” “Don’t disable or hide tab bar buttons, even when their content is unavailable.” Empty explains itself; the section stays. Labels are words, “single words whenever possible.” If people can customize the bar, “aim for a default list of five or fewer.”
- Pattern to steal: the five doors stay, including the empty ones. The bar does not grow a word per room, and it does not hide a room behind More. The switcher is the one control that lists the rest.
- What would fight the flat sheet: icons, red badges, a floating Liquid Glass bar, and the iPad option to turn the tab bar into a sidebar. The desk bar is four words, and Themes is one of them.

### Nielsen Norman Group, tabs

- Name: Tabs, Used Right
- URL: https://www.nngroup.com/articles/tabs-used-right/
- The pattern: “The fewer tabs, the better.” When the list overflows, hidden tabs “become less discoverable.” Short labels. In-page tabs keep you on the page and should hold similar content. Navigation tabs take you away and should hold different content. “Mixing in-page and navigation tabs within one tab control will disorient users.”
- Pattern to steal: the doors are navigation (dissimilar rooms, a click leaves Home). Anything that only changes the view inside a room (a board’s columns, a calendar’s span) stays in the room, not in the bar and not beside the doors.
- What would fight the flat sheet: a tab strip as the primary navigation, selection chrome that looks like a folder, and carousels of tabs. The word bar is not a tab set.

### GOV.UK header, again, as navigation

- Name: GOV.UK header
- URL: https://design-system.service.gov.uk/components/header/
- The pattern, repeated because it is the bar lesson: site-wide tools stay in the masthead; the menu of topics does not. In-service links live in Service navigation (`https://design-system.service.gov.uk/components/service-navigation/`), which also carries the service name.
- Pattern to steal: the bar is allowed to name where you are and to offer the few tools that are on every page (Back, the one switcher, Themes). It is not allowed a link per door.
- What would fight the flat sheet: adopting both components, which would put a second row of links under the bar. The doors already are that list, and they live on Home.

## Patterns to keep

1. A widget shows one room’s gist, and the click opens that room on the thing the widget was showing (Apple’s widget guideline; Notion’s Upcoming events opening the calendar).
2. A new module is a section on the same sheet: show, hide, reorder, and a cap, with no new word in the bar (Notion’s Home sections and the 12-widget cap on a dashboard view).
3. The bar stays a fixed set of words; destinations that do not fit are not hidden in a More tab or a carousel (Apple’s tab bars; Nielsen Norman Group on overflow).
4. The header does not collect a link per place; the named places stay on the sheet (GOV.UK header: do not add the menu of topic links).
5. A preview is smaller than the tool: a day or a short list, not the calendar’s piles and spans, and not a chart you work inside (Notion Calendar’s “at a glance”; Craft’s day, two tasks, and a journal fragment; Linear’s dashboards are the counterexample).
6. An empty room stays reachable and does not disappear from the doors (Apple: do not hide a tab when its content is unavailable).
7. Chrome that only orients stays quiet, and one accent is an input, not a coat on every control (Linear, 12 March 2026, “Don’t compete for attention you haven’t earned,” and the 2024 limit on chrome color).
8. Depth is two surfaces and a line; a shadow scale, a pill radius, and a glass layer are the things studied in order to leave them out (Radix shadow steps and radius “full”; Vercel’s layered shadows).
9. Colour is a job: text, secondary text, border, background, one brand, focus reserved for focus (GOV.UK functional colours).
10. The writing room is the page; the library and the formatting wait off the sheet (iA Writer: no buttons, no popups, no title bar, nothing decorates).
