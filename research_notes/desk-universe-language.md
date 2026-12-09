# Desk universe language

Notes only. Filed names stay. Nothing here renames a room, offers a synonym that would replace a coat or a plain name, or adds a glossary entry. Nothing here designs the later faction pack.

Read against `GLOSSARY.md`, ADR 0005, ADR 0006, ADR 0007, and ADR 0004, and against the Quiet shell sketch in `docs/ia-default-shell.md`. Quiet shows the plain name. Custodes shows the coat. The id is never shown. Themes has no coat. Study is the calm color set until he names it, and none of the words below is a bid for that name.

A widget is a gist on Home, not a room. An empty state is a line inside a room that has nothing in it yet. A theme description sits beside Quiet, Custodes, or Study. Those are the only seats these extra words are allowed.

Sources were read on 2 December 2026.

## 1. What the filed words already mean

Lyceum is the plain name. The others in this list are coats. Both are glossed because both are already filed.

### Aegis

Home, id `home`, coat Aegis. The dashboard.

An aegis is the shield or breastplate of Zeus and Athena, a goatskin worn as an emblem of protection, and then, by extension, protection, sponsorship, or guidance ("under the aegis"). It is an object and a metaphor, not a place.

Sources: [Merriam-Webster, "aegis"](https://www.merriam-webster.com/dictionary/aegis); [Wiktionary, "aegis"](https://en.wiktionary.org/wiki/aegis); [Wikipedia, "Aegis"](https://en.wikipedia.org/wiki/Aegis).

**Poor fit for a room.** Home is a dashboard he opens. The usual meaning is a shield. The sponsorship sense can sit over a dashboard without turning it into armor, and that is the only reading that does not fight the room. Default copy should stay at that thin metaphor. It should not describe the mythic object. The shield is usually drawn with snakes and a gorgon's head, and Quiet has no drawings.

### Vigil

Focus, id `focus`, coat Vigil. A room on Home.

A vigil is the act of staying awake through the hours of sleep, or any stretch of wakeful attention. Latin *vigilia* is wakefulness or a watch, from *vigil*, awake. Later English also uses it for a night of prayer, the eve of a feast, and a quiet public gathering.

Sources: [Merriam-Webster, "vigil"](https://www.merriam-webster.com/dictionary/vigil); [Wiktionary, "vigil"](https://en.wiktionary.org/wiki/vigil).

**Fits the room.** Focus is sustained attention, and a kept watch is that. Leave unused: the feast-eve, the bedside wake, the candlelight gathering, and the dictionary sense "surveillance." Focus is attention he keeps, not a watch kept on someone. Do not pair it with *vigilia*. That would be a rename of the coat.

### Strategium

Boards, id `boards`, coat Strategium. The kanban. The glossary already avoids *stratagem*.

Wiktionary has no entry for *strategium*. Lexicanum's page of that title is empty, and the Warhammer 40k Fandom API returns the title as missing. There is no usual English definition to cite.

The nearest historical place is the Strategion, a public square and market in Constantinople. It began as a military parade ground, named either for the exercises held there or for the generals (*strategoi*) honored there, and by the eleventh century it was a marketplace.

Sources: [Wiktionary search, "strategium"](https://en.wiktionary.org/wiki/strategium) (no page); [Lexicanum, "Strategium"](https://wh40k.lexicanum.com/wiki/Strategium) (no text); [Wikipedia, "Strategion"](https://en.wikipedia.org/wiki/Strategion). *Stratagem*, the avoided word, is a trick or deception, not a room: [Wiktionary, "stratagem"](https://en.wiktionary.org/wiki/stratagem).

**Poor fit.** A parade ground and a market fight a private kanban. The name stays. Do not repair the gap by glossing the coat, in the default skin, as a faction command deck. That gloss belongs to the later theme layer if it belongs anywhere, and this pass did not find an encyclopedia article to quote for it.

### Lyceum

Lyceum, id `writing-desk`, coat Scriptorium. The writing desk. The glossary avoids *page*.

The Lyceum was a temple of Apollo Lyceus in Athens, and the gymnasium beside it where Aristotle opened the Peripatetic school in 334 BC. In English a lyceum is a hall for public lectures, an association that holds lectures, or a *lycée* (a secondary school). Merriam-Webster's etymology is "gymnasium near Athens where Aristotle taught."

Sources: [Wikipedia, "Lyceum (classical)"](https://en.wikipedia.org/wiki/Lyceum_(classical)); [Merriam-Webster, "lyceum"](https://www.merriam-webster.com/dictionary/lyceum); [Wiktionary, "Lyceum"](https://en.wiktionary.org/wiki/Lyceum).

**Poor fit for a writing desk.** The usual meaning is a school, a gymnasium, or a lecture hall. The writing-desk meaning is carried by the coat, Scriptorium, which fits. Lyceum stays the plain name. Do not slide it toward *lycée*, academy, or stoa. Those are other schools.

### Scriptorium

The coat on Lyceum.

A scriptorium is a room set aside for copying, writing, or illuminating manuscripts, especially in a medieval monastery. Medieval Latin *scriptorium*, from Latin *scriptorius*, "pertaining to writing," from *scribere*.

Sources: [Merriam-Webster, "scriptorium"](https://www.merriam-webster.com/dictionary/scriptorium); [Wiktionary, "scriptorium"](https://en.wiktionary.org/wiki/scriptorium); [Wikipedia, "Scriptorium"](https://en.wikipedia.org/wiki/Scriptorium).

**Fits the room.** It is a writing room. Copy should not narrow it to monks, and should not call the work a page.

### Athenaeum

Library, id `library`, coat Athenaeum. The glossary avoids *the book*.

In current English an athenaeum is a room or building where books, periodicals, and newspapers are kept for use, or a literary or scientific association. The Latin *Athenaeum* was Hadrian's school in Rome for literary and scientific study. The Greek *Athenaion* is a temple of Athena.

Sources: [Merriam-Webster, "athenaeum"](https://www.merriam-webster.com/dictionary/athenaeum); [Wiktionary, "athenaeum"](https://en.wiktionary.org/wiki/athenaeum); [Wikipedia, "Athenaeum (ancient Rome)"](https://en.wikipedia.org/wiki/Athenaeum_(ancient_Rome)).

**Fits the room** if copy uses the reading-room sense. The Roman school sense overlaps Lyceum. Prefer the reading room, so the two names are not two schools. The dictionary mentions books. Desk copy does not. Library is not "the book."

### Conclave

Chat, id `chat`, coat Conclave. The glossary avoids *Last talk*.

A conclave is a private meeting or secret assembly, especially the secluded meeting in which cardinals elect a pope. Latin *conclave* is a room or an enclosed space that can be locked, from *com-* and *clavis*, "key." The older English sense "lockable room" is now obsolete. What remains is the meeting held in that room.

Sources: [Merriam-Webster, "conclave"](https://www.merriam-webster.com/dictionary/conclave); [Wiktionary, "conclave"](https://en.wiktionary.org/wiki/conclave).

**Fits the room** on the private-meeting sense. Chat is a closed talk with the agents. Leave unused: cardinals, ballots, a locked college, and "secret" as conspiracy. Talk to Diablo, inside Calendar, is not this room.

### Chronarium

Calendar, id `calendar`, coat Chronarium. A month, a week, or a day. The glossary avoids a fourth span and a second calendar.

No Wiktionary page and no Wikipedia article. Opensearch does not find the word. It is a coined place-name on the same Latin pattern as *scriptorium*: a place for time. That reading is a reading of the form, not an attested definition.

**No fight found,** because there is no usual meaning on record. Keep it a place for the three spans. Do not grow an age, an era, an hour, or a year out of *chron-*. Those would be a fourth span.

## 2. Fifteen words that can sit beside the names

Classical desk, library, and school words. No color words. None of them is a new room, a new coat, or a new name for Study. Each note says where it might sit and why it does not collide with a filed name.

1. **Carrel.** A partitioned table for one person to study, especially in a library. Library widget subtitle. It is furniture inside a library, not the library (Athenaeum) and not the school (Lyceum). [Merriam-Webster, "carrel"](https://www.merriam-webster.com/dictionary/carrel).
2. **Incipit.** The first words of a text, used as its label. Latin for "it begins." Lyceum empty state. It is the start of a writing, not a room and not the avoided word *page*. [Wikipedia, "Incipit"](https://en.wikipedia.org/wiki/Incipit).
3. **Scholium.** A note added to a text as explanation or commentary. Lyceum widget subtitle. It is a note, not the writing room. Leave unused the sense "a trite saying." [Wiktionary, "scholium"](https://en.wiktionary.org/wiki/scholium). Plural *scholia*: [Wikipedia, "Scholia"](https://en.wikipedia.org/wiki/Scholia).
4. **Marginalia.** Notes in the margin of a document. Alternate Lyceum empty state. The margin is not the room, and the word is not *page*. [Wiktionary, "marginalia"](https://en.wiktionary.org/wiki/marginalia).
5. **Memorandum.** An informal record, or a written reminder. Latin *memorandum*, "to be remembered." Focus widget subtitle. A reminder is not the watch (Vigil) and not a room. [Merriam-Webster, "memorandum"](https://www.merriam-webster.com/dictionary/memorandum).
6. **Lectio.** Latin for a reading or a perusal. A Library line for what he is reading. It does not name Library. Leave unused the sense "a chapter," which is a division of a book. [Wiktionary, "lectio"](https://en.wiktionary.org/wiki/lectio).
7. **Titulus.** Latin for a heading, a caption, or a short inscription. The small line under a name. It does not name a room. Leave unused the sense "title of a book." [Wiktionary, "titulus"](https://en.wiktionary.org/wiki/titulus).
8. **Diptych.** In the ancient sense, two hinged tablets with wax, used as a notebook. Alternate Lyceum subtitle. It is a writing surface, not Scriptorium and not a page. Leave unused the painted two-panel sense. Quiet has no drawings. [Wikipedia, "Diptych"](https://en.wikipedia.org/wiki/Diptych); [Wiktionary, "diptych"](https://en.wiktionary.org/wiki/diptych).
9. **Hypomnema.** Greek for a reminder, a note, a draft, or a commentary. A Focus or Lyceum note if a Greek word is wanted. It does not name Vigil or the writing desk. If memorandum is used, this one waits. [Wikipedia, "Hypomnema"](https://en.wikipedia.org/wiki/Hypomnema).
10. **Pinakes.** Callimachus's catalog of the Library of Alexandria. The Greek title means "tables." A list inside Library. It is the catalog, not the library. *Pinax* also means a board, so this word does not sit on Boards. [Wikipedia, "Pinakes"](https://en.wikipedia.org/wiki/Pinakes).
11. **Excerpt.** A passage taken from a longer work. Library empty state. It is a passage, not the room. Copy does not need the word *book*. [Wiktionary, "excerpt"](https://en.wiktionary.org/wiki/excerpt).
12. **Codicil.** An addition or supplement to a document. A line added under a writing. It is an addition, not a room. Leave unused the sense "supplement to a will." [Wiktionary, "codicil"](https://en.wiktionary.org/wiki/codicil).
13. **Palimpsest.** A writing surface scraped and written again. A Lyceum description of a rewritten sheet. It is a surface, not a room and not an empty state (empty is not a scraped text). Do not gloss it as a page. [Wiktionary, "palimpsest"](https://en.wiktionary.org/wiki/palimpsest).
14. **Syllabus.** A short list of topics covered, from the slip that once labeled a roll. A list inside Library. It is a list, not the school, so it does not rename Lyceum. Do not put it on Lyceum, where it would sound like a curriculum. [Wiktionary, "syllabus"](https://en.wiktionary.org/wiki/syllabus).
15. **Colophon.** The note a scribe left at the end of a copy: where and when it was made. An end line in Lyceum. It is a sign-off, not Library and not a crest. Leave unused the publisher's logo. [Wiktionary, "colophon"](https://en.wiktionary.org/wiki/colophon).

Boards, Chat, Calendar, and Themes get none of these. The safe words cluster on the writing desk, the library, and one reminder for Focus. That is the restraint.

## 3. What to refuse

**Grimdark, in the default skin.** A later pack may be Adeptus Custodes first, then Ultramarines, Blood Angels, Imperial Fists, Death Guard, and Thousand Sons. That pack is a theme layer. It is not designed here. Default copy does not take ranks, crests, chapter icons, or faction slogans. Custodes remains the paint that shows the coat. It is not a color set and not a rank. Latin *custos* (plural *custodes*) is a guard or watchman ([Wiktionary, "custos"](https://en.wiktionary.org/wiki/custos)). Do not unfold that into a guard hierarchy, and do not put a crest on Quiet. Quiet is plain names and no drawings.

**Words the glossary already avoids.**

- *Page*, for Lyceum and as a name for Home. *Incipit* is the start of a text. It is not a license to say page.
- *The book*, for Library. With it: codex ("an early manuscript book"), a volume, a tome, an enchiridion. [Wiktionary, "codex"](https://en.wiktionary.org/wiki/codex).
- *Last talk*, for Chat.
- *Stratagem*, for Boards. A trick, not the kanban.
- A fourth span, and a second calendar. Month, week, day. Talk to Diablo is not Chat.

**Near-misses that would rename or double a filed name.**

- *Vigilia* beside Vigil. *Custos* beside Custodes. A Latin name for Study. Academy, stoa, or *lycée* beside Lyceum.
- *Otium*. Leisure for writing, but also idleness, and also quiet. Quiet is already the paint. [Wikipedia, "Otium"](https://en.wikipedia.org/wiki/Otium); [Wiktionary, "otium"](https://en.wiktionary.org/wiki/otium).
- *Exedra*. A recess for conversation, and in Latin a lecture hall. That doubles Chat and Lyceum. [Wiktionary, "exedra"](https://en.wiktionary.org/wiki/exedra).
- *Scrinium*. A case for papers, and also "a desk for writing," and also an archive. Lyceum is the writing desk. Archive is already a time on a card (ADR 0008). [Wiktionary, "scrinium"](https://en.wiktionary.org/wiki/scrinium).
- *Tablinum*. A room in a Roman house opposite the entrance. A second name for Home. The word is from *tabula*, a board, which also brushes Boards. [Wikipedia, "Tablinum"](https://en.wikipedia.org/wiki/Tablinum).
- *Pluteus*. Latin "bookcase," and in English a church screen or a larva. The bookcase sense hits the avoided book. [Wiktionary, "pluteus"](https://en.wiktionary.org/wiki/pluteus).
- *Adversaria*. Notes, but the dictionary glosses them as a commonplace book and a day-book. Book, and a day-book beside Calendar. [Wiktionary, "adversaria"](https://en.wiktionary.org/wiki/adversaria).
- *Commentarius*. A memorandum, a notebook, or a diary. The diary sits on Calendar, and the memorandum duplicates the word already in the pool. [Wiktionary, "commentarius"](https://en.wiktionary.org/wiki/commentarius).
- *Horarium*. A monastic day's schedule, and in Latin a clock. A second timepiece beside Chronarium. [Wiktionary, "horarium"](https://en.wiktionary.org/wiki/horarium). With it: fasti, an ephemeris, kalends, nones, ides.
- *Explicit*. The last words of a text, but the ordinary sense is "stated clearly" or "graphic." [Wiktionary, "explicit"](https://en.wiktionary.org/wiki/explicit).
- *Gloss*. The fetched entry leads with a surface shine, and this repo's name file is already the glossary. Do not add a glossary entry from these notes. [Wiktionary, "gloss"](https://en.wiktionary.org/wiki/gloss).
- Color words, including a heading whose name is a pigment. None of the fifteen is one.
- Mouseion or museum, as a second library. Principia or praetorium, as a second command room beside Strategium.

## Suggested vocabulary

Suggestions, not decisions. Not glossary entries. Not renames. Six can sit at once. The last two replace a Lyceum line. They do not add one.

1. **Memorandum.** Focus widget subtitle: "A short memorandum"
2. **Carrel.** Library widget subtitle: "A private carrel"
3. **Excerpt.** Library empty state: "No excerpt yet"
4. **Incipit.** Lyceum empty state: "No incipit yet"
5. **Scholium.** Lyceum widget subtitle: "A brief scholium"
6. **Titulus.** The small line under a name: "A short titulus"
7. **Diptych.** Alternate for the Lyceum subtitle, in place of scholium: "A wax diptych"
8. **Marginalia.** Alternate for the Lyceum empty state, in place of incipit: "No marginalia yet"

Boards, Chat, Calendar, Themes, Quiet, Custodes, and Study take no new word from this list.
