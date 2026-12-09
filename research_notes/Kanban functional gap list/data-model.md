# Kanban card relationships, dependencies, history, and activity

Sources were fetched on 2026-12-01 from official product documentation and official API references. Jira Cloud now calls issues "work items" in the support docs; the REST changelog still says "issue". Linear's user docs and its published API client do not list the same relation set. Monday.com's support article and API guide describe Flexible and Strict modes with different wording. Those conflicts are called out below.

## How do cards relate to other cards (subtasks, parent, linked, blocking, related, duplicates)?

### Takeaway

Every product separates a parent/child tree from looser links, except Trello, which has neither as a stored relation. Directed "blocks / is blocked by" exists as a real link type in Jira, Linear, ClickUp, and (as a dependency column) Monday.com and Notion. "Relates" and "duplicate" are first-class in only some of them. Notion's general relation is an untyped many-to-many database property, not a named link type.

### Cited Findings

**Jira**

- Jira work items can use these link types: is blocked by, blocks, is cloned by, clones, is duplicated by, duplicates, added to idea, is idea for, is implemented by, implements, merged into, merged from, is reviewed by, reviews, is caused by, causes, and relates to. Admins can delete a link type so it is no longer available. — [Link work items](https://support.atlassian.com/jira-software-cloud/docs/link-issues/)
- A link type has three properties: Name, Outward description (how a work item affects others), and Inward description (how it is affected). The default Blocks type uses "blocks" for both the name and the outward description. Deleting a link type offers a remap (the example is Relates to Duplicates) or removal of the existing links. Atlassian says not to edit or delete clone link types, because they automatically link cloned work items. Linking can be turned off for the site. Closed work items do not appear in the link search dropdown; the exact key is required. — [Configure work item linking](https://support.atlassian.com/jira-cloud-administration/docs/configure-issue-linking/)
- Parent/child is separate from those links. Company-managed spaces use subtasks; team-managed spaces use child work items. A child is created from the parent. A subtask inherits the parent's space, work security level, and sprint. The parent can be changed from the child, or by dragging in timeline and list views. In company-managed software spaces, a subtask can be parented directly to the epic-level type via Add parent. — [Create a work item and a subtask](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/)
- Cloning copies most fields (priority, component, label, custom fields) and does not copy work log, comments, history, or links. The original is linked to the new work item. Status returns to the first workflow step and resolutions are cleared. — [Create a work item and a subtask](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/)

**Linear**

- The issue-properties index says Relations "Mark issues as related, blocking, or blocked." The old path `/docs/issue-relations` redirects to that page, which has no further relation rules. — [Issue properties](https://linear.app/docs/issue-properties-home)
- The published Linear API client `@linear/sdk` 104.0.0 defines `IssueRelationType` as `blocks`, `duplicate`, `related`, and `similar`. — [@linear/sdk 104.0.0](https://registry.npmjs.org/@linear/sdk/-/sdk-104.0.0.tgz)
- A sub-issue makes the other issue its parent. Sub-issues inherit the parent's team, priority, and project, and may inherit the cycle when created in an active status. Labels are not inherited. Assignee is inherited only if you are assigned to the parent, or if every existing sub-issue already shares the parent's assignee. An existing issue can be given a parent or have its parent removed. Duplicating a parent can include sub-issues. Converting a parent to a project turns the parent and its sub-issues into standalone issues in that project and removes the sub-issue relationships. Optional team settings: when all sub-issues are done, mark the parent done; when the parent is done, mark remaining sub-issues done. Git-driven status changes honor those automations. — [Parent and sub-issues](https://linear.app/docs/parent-and-sub-issues)
- Project dependencies are a different object from issue relations: Blocking and Blocked by between projects, end-to-start only. — [Project dependencies](https://linear.app/docs/project-dependencies)

**Trello**

- Trello's own dependency article says Trello does not have built-in task dependency management. The documented stand-in is a card per task, a checklist of dependencies, a checklist item linked to the predecessor card, and a reverse attachment on the predecessor. — [Create and manage task dependencies](https://support.atlassian.com/trello/docs/creating-and-managing-task-dependencies/)
- Link cards are a card type created when a URL is pasted into a new card title. They are previews of another URL. They are not meant to hold comments, due dates, or descriptions. On a paid workspace, pasting a Trello card URL creates a mirror card instead. — [Link cards](https://support.atlassian.com/trello/docs/link-cards/)
- A mirror card is the same source card shown on another board or list. Opening it edits the source. Archiving the source does not archive mirrors; they show that the source is archived. Removing a mirror does not change the source. Paid workspaces only; a free workspace creates a Link card instead. One-way parent/child sync is left to Automation or third-party Power-Ups. — [Card mirroring](https://support.atlassian.com/trello/docs/mirroring-cards/)
- Merge (Standard, Premium, Enterprise, AI enabled) creates one new card, combines descriptions, generates a checklist per original card, and archives the originals. It is a content consolidation, not a lasting duplicate link. — [Merge cards](https://support.atlassian.com/trello/docs/merge-cards/)

**Asana**

- Subtasks are children of a task. The API can list them, create a subtask on a parent, and set or clear a task's parent. — [Asana API index](https://developers.asana.com/llms.txt)
- Dependencies and dependents are two separate collections on a task. The API returns "all of the dependencies of a task" and "all of the dependents of a task," and can mark or unlink tasks in either direction. — [Asana API index](https://developers.asana.com/llms.txt)
- A story on a task can carry `duplicate_of` and `duplicated_from` task references, and a `dependency` task reference. The reference does not spell out when those fields are populated. — [Stories](https://developers.asana.com/reference/stories)

**Monday.com**

- Subitems are items nested under a parent item, reached through a subitem column. The API exposes `parent_item` (null on a top-level item) and `subitems` on a subitem, so nesting can be more than one level. `create_subitem` takes `parent_item_id`, which may be an item or a subitem on multi-level boards. Creating the first subitem copies rollup-eligible column values onto the subitem and clears them from the parent; further subitems are not copied, and the parent shows a calculated rollup. — [Subitems](https://developer.monday.com/api-reference/reference/subitems)
- A board has one Dependency column. Cells store which other items this item depends on. — [Dependencies on monday.com](https://support.monday.com/hc/en-us/articles/360007402599-Dependencies-on-monday-com)
- Each dependency link has a relationship type set in the UI: finish-to-start (B cannot start until A finishes), start-to-start, finish-to-finish, or start-to-finish. The API's dependency value returns the linked item ids and does not return FS/SS/FF/SF. — [Working with the dependency column](https://developer.monday.com/api-reference/docs/working-with-dependency-column)
- Batch dependencies on multi-level boards run in Strict mode and connect at the highest selected level because subitems roll up to parents. On regular project boards, batch dependencies cannot connect a parent to its own subitems. Cross-project dependencies are a gradual Enterprise release. — [Dependencies on monday.com](https://support.monday.com/hc/en-us/articles/360007402599-Dependencies-on-monday-com)

**ClickUp**

- Relationship types: URL (external), Task (related, not dependent), Dependencies (waiting on or blocking), Custom (any task in the workspace, or tasks from one List), and Doc. Task links are capped at 300 per task. — [Intro to Relationships](https://help.clickup.com/hc/en-us/articles/6304528030743-Intro-to-Relationships)
- Dependency directions are Blocks (tasks that cannot start until this task is completed) and Blocked by or waiting on (tasks that must be completed first). A task counts as completed when it is in a Done status. The link stays visible after the task is Done or Closed. — [Intro to Dependency Relationships](https://help.clickup.com/hc/en-us/articles/6309155073303-Intro-to-Dependency-Relationships)
- Reference relationships are created automatically when someone @mentions a task or Doc. They are not the same as a formal relationship. — [Intro to Relationships](https://help.clickup.com/hc/en-us/articles/6304528030743-Intro-to-Relationships)
- A subtask's parent is the original task. Nested subtasks are allowed. A task can have up to 1,000 subtasks, including nested ones. Subtasks have their own assignees, due dates, and priorities. — [Intro to subtasks](https://help.clickup.com/hc/en-us/articles/6309825777943-Intro-to-subtasks)
- Duplicating a task that has dependencies copies those dependencies and adds the new waiting-on or blocking link on the related task. A template only keeps dependencies between tasks inside that template. — [Intro to Dependency Relationships](https://help.clickup.com/hc/en-us/articles/6309155073303-Intro-to-Dependency-Relationships)
- The task activity filter includes a Merged entry for when other tasks were merged into the current task. The fetched relationship docs do not define merge as its own link type. — [Search and filter task activity](https://help.clickup.com/hc/en-us/articles/6309921223191-Search-and-filter-task-activity)

**Notion**

- A relation property points at pages in another database, or at the same database. Two-database relations are one-way by default; a toggle adds the reverse property, and edits then go both ways. A self-relation with one property is not strictly one-way: adding Task B on Task A can also show Task A on Task B. Two-way self-relations are two properties (the example is Next task and Previous task). A relation can be limited to 1 page or unlimited. Export writes relations as plain-text URLs, and that CSV cannot be re-imported to restore the links. Duplicating a database converts a two-way relation into a one-way relation. — [Relations and rollups](https://www.notion.com/help/relations-and-rollups)
- Sub-items are a database setting, not a generic block tree. Turning them on creates the nesting property. Moving a parent into another database turns sub-items on there, or flattens them to parents if the mover cannot turn sub-items on. Duplicating a parent duplicates its sub-items as new pages. Deleting a parent deletes the sub-items. The same property is used to show sub-items in every view of that database. — [Sub-items and dependencies](https://www.notion.com/help/tasks-and-dependencies)
- Dependencies are a second database setting, described as connecting tasks "in a linear way." The help page's date-shift example calls one task blocking another. It does not list named link types such as relates, duplicate, or FS/SS/FF/SF. — [Sub-items and dependencies](https://www.notion.com/help/tasks-and-dependencies)

### Inferences

- A durable model needs two different edges: a single-parent tree, and a typed directed link. Jira, Linear, Asana, ClickUp, Monday.com, and Notion all have the tree. Trello does not.
- "Blocks" is the only semantic that shows up under a stable name in Jira, Linear, ClickUp, and the Notion dependency example. Monday.com generalizes it into four scheduling types. Asana uses the words dependencies and dependents instead of blocks and blocked by.
- Duplicate is a real link in Jira (duplicates / is duplicated by) and in Linear's API (`duplicate`). Asana records duplicate stories with `duplicate_of` and `duplicated_from`. ClickUp merge and Trello merge consume the other cards rather than leaving a duplicate edge. Notion has no duplicate relation in the fetched docs.
- Untyped association is product-specific packaging of the same idea: Jira "relates to", Linear `related` and `similar`, ClickUp Task relationships and @mention references, Notion relation properties, Trello attachments.

### Gaps

- Linear's current user doc only names related, blocking, and blocked. The API enum also has `duplicate` and `similar`. No fetched Linear page explains when `similar` is written, or whether `blocks` is stored once and shown as both blocking and blocked by.
- Asana's story schema includes dependency and duplicate fields, but the fetched reference does not list the story subtype enum (the page hides it behind "show all enum values"), and it does not say whether a dependency is only "waiting on" or also carries a scheduling type.
- ClickUp's activity filter mentions merges, but the fetched relationship articles do not say what is kept, linked, or archived.
- No fetched Trello page defines a parent card, a subtask card, or a duplicate link. Checklists and mirrors are the closest objects, and they are not those relations.

## How do dependencies work (blocks, blocked by, waiting on, dates that shift)?

### Takeaway

"Blocks" is usually a link, not a scheduler. Date movement is a separate policy, and only Monday.com, ClickUp, Notion, Linear projects, and Trello Automation document it. Jira's timeline and plans interpret the Blocks link as finish-to-start, and the fetched pages do not say that editing a date rewrites the other work item's dates.

### Cited Findings

**Jira**

- On the space timeline, a dependency is a work-item link meaning one item must finish before the next can begin. The timeline only draws the Blocks link type, and only between work items in a single space. Dragging a link on the timeline sets blocks or is blocked by from the current schedule order. From the side panel the user picks blocks or is blocked by. — [Create or remove dependencies on your timeline](https://support.atlassian.com/jira-software-cloud/docs/create-or-remove-dependencies-on-your-timeline/)
- In a plan (Jira Cloud Premium and Enterprise), dependencies mean the first work item must be completed before the other can start. Admins can show other link types in the plan, but every one of them is treated as Blocks: the first must end before the second can begin. A dependency is off-track, and drawn red, when the lead-in work item puts the second at risk. The plan owner can also treat same-iteration dependencies as off-track. — [What are dependencies in your plan?](https://support.atlassian.com/jira-software-cloud/docs/what-are-dependencies-in-advanced-roadmaps/)
- Plans can allow dependent work items to be scheduled in the same iteration. That setting only changes whether same-iteration dependencies display as off-track on sprint timelines and the program board. Atlassian says most planners should leave it, and recommends turning it off when using the auto-scheduler. — [Use sequential or concurrent dependencies in your plan](https://support.atlassian.com/jira-software-cloud/docs/use-sequential-or-concurrent-dependencies-in-your-plan/)

**Linear**

- Issue relations include blocking and blocked, per the properties index. The fetched issue docs do not say that an issue due date moves when a blocking issue's date moves. — [Issue properties](https://linear.app/docs/issue-properties-home)
- Project dependencies are end-to-start only. The line starts at the blocking project's target end date, or its predicted end date if there is no target. It meets the blocked project at its target start date or target end date. A blue line is intact; a red line is violated. Dragging a project bumps backlog or planned projects in the chain; Cmd/Ctrl keeps the chain put; Shift moves every project in the chain regardless of status. — [Project dependencies](https://linear.app/docs/project-dependencies)

**Trello**

- The dependency article's model is prerequisites versus sub-tasks, stored as checklist items plus card links, not as a dependency record. Example automations: convert a "Sub-tasks" checklist item into a linked card; when a card moves to Completed, check the matching item on linked cards and comment who completed it and on what date; when the "Pre-requisites" checklist completes, label the card Ready; when a due date moves, move the due dates of cards linked from the "Sub-tasks" checklist by the same amount of time. — [Create and manage task dependencies](https://support.atlassian.com/trello/docs/creating-and-managing-task-dependencies/)

**Asana**

- Dependencies are tasks this task depends on. Dependents are tasks that depend on this task. Both can be listed, added, and unlinked. — [Asana API index](https://developers.asana.com/llms.txt)
- There is a separate asynchronous job, "Roll up subtask dates for a task," and another for a project. The index does not say whether that rewrites parent dates from children, or children from the parent, or whether dependency dates shift. — [Asana API index](https://developers.asana.com/llms.txt)

**Monday.com**

- The Dependency column is available on Pro and Enterprise. One per board. Setup chooses a mode and one time column, either a Date column or a Timeline column. Subitem summary columns cannot be the dependency time column. — [Dependencies on monday.com](https://support.monday.com/hc/en-us/articles/360007402599-Dependencies-on-monday-com)
- Support-doc modes: Flexible makes no date change unless the new dates overlap, then moves the dependent so the overlap is gone. Strict changes the dependent's dates by the same change made to the predecessor, and can add lead or lag (a positive number is lag, drawn as a gap). No action draws the links and the Gantt arrows and does not move dates, even when they clash. Dependencies never create a date on a blank Date or Timeline cell. Weekend skipping is an account "Hide Weekends" setting and, for dependency automation recipes, applies to Timeline columns and not Date columns. — [Dependencies on monday.com](https://support.monday.com/hc/en-us/articles/360007402599-Dependencies-on-monday-com)
- API-doc modes, which conflict with the support article: Flexible "shifts automatically, but allows some overlap." Strict means the dependent "cannot start until its predecessor is fully complete." No action makes "no automatic adjustment" when a dependency's status changes. The API says the mode only matters if the board also has a Date or Timeline column. — [Working with the dependency column](https://developer.monday.com/api-reference/docs/working-with-dependency-column)
- On Enterprise, with resource availability turned on: Flexible shifts to remove overlap and does not shift again to avoid a resource's days off. Strict shifts by the same amount, and lead/lag skip non-working days the way weekends are skipped. No action does not shift; a dependency clash and an availability conflict are separate. Holidays and PTO are flagged, not skipped. — [Dependencies on monday.com](https://support.monday.com/hc/en-us/articles/360007402599-Dependencies-on-monday-com)

**ClickUp**

- Blocks means this task prevents another task from being completed. Blocked by, also called waiting on, means another task must be completed first. With the Dependency Warning ClickApp, closing a task that is still waiting on another task shows an incomplete warning. Notifications fire when a dependency is added, unlinked, or when a task becomes unblocked. — [Intro to Dependency Relationships](https://help.clickup.com/hc/en-us/articles/6309155073303-Intro-to-Dependency-Relationships)
- With the Reschedule Dependencies ClickApp, changing the blocking task's start date or due date moves every waiting task's start and due dates by the same number of days, earlier or later. The blocking task must have a due date and the blocked task must have a start date. If Skip Non-Working Days is on, the shift skips days outside the workweek, public holidays, and custom exceptions. Closed tasks and subtasks are rescheduled unless "Trigger even when dependencies are closed" is unchecked. In Gantt, only visible tasks and their dependencies are rescheduled, and the Gantt setting can be turned off so the user reschedules by hand. — [Rescheduling dependencies](https://help.clickup.com/hc/en-us/articles/6304547785367-Rescheduling-dependencies)

**Notion**

- Turning on dependencies asks for one automatic date policy: "Shift only when dates overlap" (dates move only when they overlap, and the gap between tasks may shrink); "Shift & maintain time between items" (if A blocks B and A's due date moves forward one week, B's due date moves forward one week); or "Do not automatically shift." A separate toggle can keep shifted items off weekends. The same settings can be changed later. — [Sub-items and dependencies](https://www.notion.com/help/tasks-and-dependencies)

### Inferences

- Store the edge and the scheduling policy separately. Jira stores the edge and mostly warns. Monday.com, ClickUp, and Notion store the edge and optionally rewrite dates. Linear documents date bumping for projects, not for issues. Trello rewrites dates only if someone installs an Automation rule.
- Finish-to-start is the default meaning wherever a product bothers to define one: Jira plans, Linear projects, Monday.com's "most common" FS type, ClickUp's "must be completed first," and Notion's blocking example. Monday.com is the only fetched product that also stores SS, FF, and SF.
- "Same number of days" (ClickUp, Monday Strict, Notion "maintain time") is a different rule from "only move if overlapping" (Monday Flexible, Notion "shift only when dates overlap").

### Gaps

- The Jira plan docs name an auto-scheduler and say same-iteration dependencies should be turned off when using it. The fetched pages do not say whether the auto-scheduler rewrites start and due dates along Blocks links.
- Asana's help article on task dependencies is a client-rendered page; the fetch returned no article body. Date shifting, lag, and whether dependents move when a dependency date moves are undocumented in the sources retrieved here. The subtask date rollup job is named and not specified.
- Linear issue blocking versus due dates is not specified. Only project bars on the timeline are documented as moving.
- Monday.com's support article and API guide disagree on Flexible (no overlap versus some overlap allowed) and on what Strict enforces (equal date delta versus cannot start until the predecessor is complete). Both were live on the same fetch. Neither page says which description wins.
- Notion does not say whether both start and due dates move, what happens with a missing date, or whether sub-item dependencies and relation properties are the same stored edge.

## What history is stored (field-level audit, status transitions, who moved a card, timestamps)?

### Takeaway

Jira, Asana, Monday.com, and ClickUp store per-card field changes with an actor and a time. Trello stores card actions, including old and new description, through the API. Notion stores page snapshots plus a separate Enterprise event log that says a property was edited and does not include the old or new value. Linear's audit log is a 90-day workspace security log, not an issue field history.

### Cited Findings

**Jira**

- The work item Activity section has History: "Updates on a work item, like when someone edits a field, moves the work item through its workflow, and more." Comments and work log are separate filters. All shows the three together. — [What are the different types of activity on a work item?](https://support.atlassian.com/jira-software-cloud/docs/what-are-the-different-types-of-activity-on-an-issue/)
- `GET /rest/api/3/issue/{issueIdOrKey}/changelog` returns a paginated list of all changelogs for an issue, sorted by date, oldest first. Expanding `changelog` on an issue "returns a list of recent updates to an issue, sorted by date, starting from the most recent." — [Jira Cloud platform REST](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/)
- A changelog has `id`, `author` (the user who made the change), `created` (date-time), `historyMetadata`, and `items`. Each item has `field`, `fieldId`, `fieldtype`, `from`, `fromString`, `to`, and `toString`. The schema description is "A log of changes made to issue fields." Changelogs related to workflow associations are being deprecated. The published example includes a label change with `fromString` and `toString`. — [Jira Cloud platform REST](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/)
- The Jira administration audit log is a different store. It records scheme, workflow, custom field, sprint, work-type, and plan configuration changes, plus "Work item delete" tracked by work item number. It requires Administer Jira, is absent when every Jira Cloud app is on Free, and some events from before the August 2024 audit-log update are missing. It is not the per-field issue history. — [Audit activities in Jira](https://support.atlassian.com/jira-cloud-administration/docs/audit-activities-in-jira-applications/)
- A clone does not copy history. — [Create a work item and a subtask](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/)

**Linear**

- The audit log is Enterprise-only, kept 90 days, and records account access, subscriptions, and settings changes, including the actor's IP and country. Entries have `id`, `type`, `createdAt`, `actor`, and `metadata`. Owners read it in Workspace Settings. It can be filtered in the UI by event type, and through the API by actor, email, IP, and date range. Sample types include `userJoinedTeam` and `webhookCreated`. It can stream to a webhook. — [Audit log](https://linear.app/docs/audit-log)
- No fetched Linear document describes an issue changelog with field, old value, new value, and actor. Parent/sub-issue status automation can change status without a separate user edit, including changes that originated from Git. — [Parent and sub-issues](https://linear.app/docs/parent-and-sub-issues)

**Trello**

- Card description changes are stored as actions. `GET /1/cards/{id}/actions?filter=updateCard:desc` returns each change with `data.card.desc` (new) and `data.old.desc` (old). The description must have been saved. The previous card name is in the card JSON export's actions. The support article says the old description is not visible in the web UI. — [Recover a deleted description or card name](https://support.atlassian.com/trello/docs/recovering-the-description-or-card-title-that-was-changed/)
- Action types that are returned on nested card and board action resources include `updateCard`, `commentCard`, `createCard`, `copyCard`, `moveCardFromBoard`, `moveCardToBoard`, `addMemberToCard`, `removeMemberFromCard`, `updateList`, and `updateCheckItemStateOnCard`. Excluded from those nested resources, and present on webhooks and `GET /actions/{id}`, are `addLabelToCard`, `removeLabelFromCard`, `createCheckItem`, `updateCheckItem`, and `updateComment`. The action-types page was last updated Oct 1, 2026. — [Action types](https://developer.atlassian.com/cloud/trello/guides/rest-api/action-types/)

**Asana**

- A story is the activity record. The system creates one when a user creates or assigns a task, or moves a task between projects. Comments are also stories. Each story has `created_at` and `created_by`. `resource_subtype` is the stable action name; `text` is display copy and is explicitly not stable across edits or the requesting user's language. — [Stories](https://developers.asana.com/reference/stories)
- Field-level payloads on a story include `old_name`; `old_section` and `new_section` (a section is a list header or a board column); `new_dates` with `start_on`, `due_on`, and `due_at`; `old_text_value` and `new_text_value`; and old/new values for date, people, and multi-enum custom fields. An example shows `old_resource_subtype` `default_task` and `new_resource_subtype` `milestone`. `source` records which part of Asana triggered the story. — [Stories](https://developers.asana.com/reference/stories)
- Stories are read per task: "Get stories from a task" returns the compact records for all stories on the task. Only comment stories can be created or updated through the story write endpoints. A user can only delete stories they created. — [Asana API index](https://developers.asana.com/llms.txt)

**Monday.com**

- The board Activity Log lists past board activity, including changed dates, changed statuses, and movement between groups. Each entry is: when, who, the item or group name, the column, and previous value to new value. It does not record updates (the item conversation). It does record automation runs, shown with a robot instead of a person, and AI actions, shown with the user who started them plus an AI marker. Last viewed is a separate tab. — [The Activity Log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log)
- Retention follows the plan: Basic, past week; Standard, 6 months; Pro, up to 1 year; Enterprise, up to 5 years. The article was last modified June 17, 2026. — [The Activity Log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log)
- The item Activity Log is the history of one item: the same style of changes, newest first, plus created, duplicated, deleted, archived, and restored. Hovering the date shows the exact time. Subitems have their own log. Excel export of a log includes only column-value changes, not creation, deletion, or movement. Items are not restored from the log. — [The Activity Log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log)
- The API `activity_logs` field is board-scoped, reverse chronological, and can be limited by column, group, item, user, and a from/to range. An event has `id`, `event`, `data`, `entity`, `user_id`, `account_id`, and `created_at`. `created_at` is a 17-digit Unix time; divide by 10,000,000 for seconds. — [Activity logs](https://developer.monday.com/api-reference/reference/activity-logs)
- The Audit Log is an admin security report: logins, failed logins, device, IP, attachment downloads, and board exports. It is not the column-value history. — [The Audit Log](https://support.monday.com/hc/en-us/articles/360001259429-The-Audit-Log)

**ClickUp**

- Task activity can be filtered by person and by field. The listed field filters include assignee added, updated, or removed; custom fields; dependencies; due date set, updated, or removed; start date; priority; name; status; tags; time estimate; time tracked; followers; new subtask; added or removed from a List; List moved; archived; task creation (when and who); and merged. "Quick changes to the task status are not recorded in task activity." Subtask activity can be included in the parent task's panel. — [Search and filter task activity](https://help.clickup.com/hc/en-us/articles/6309921223191-Search-and-filter-task-activity)
- Task description history is a separate version list. The user picks a timestamp and can restore that description. It is available on every plan. The article does not say that other fields are in that history. — [Task description history](https://help.clickup.com/hc/en-us/articles/6309673287575-Task-description-history)

**Notion**

- Page version history records a version every 10 minutes while the page is being edited, and another version two minutes after the last edit. It shows who made each change, highlights of what changed, and a preview before restore. Highlighted changes include text added, removed, or changed; blocks added or deleted; some non-text changes (images, to-dos, callouts, colors); and some simple table and database changes. It "won't capture every single change." Restoring a database restores its pages and properties, not the text inside those pages. Retention: Free 7 days, Plus 30 days, Business 90 days, Enterprise any number of days. Seeing the history requires Can edit. — [Duplicate, delete, and restore content](https://www.notion.com/help/duplicate-delete-and-restore-content)
- The Enterprise audit log is a separate event stream for organization owners. It records who, when, and where available the IP. Page events include page edited, page property edited (title or a database property), page viewed, page created, and page moved to trash, by a user, an integration, or an external AI tool. Event payloads do not include page content. Events start at the Enterprise upgrade; earlier events are absent. SIEM delivery is one webhook per workspace and does not include organization-level events. — [Audit log](https://www.notion.com/help/audit-log)

### Inferences

- The durable history row is: actor, timestamp, object id, field id, old value, new value. Jira's changelog item, Asana's story payloads, Monday.com's "previous value → new value," and Trello's `data.old` / `data.card` all fit that row. A status move is that row with field = status, not a second store.
- Who moved a card is the actor on a status or section change: Jira history of a workflow move, Asana `old_section`/`new_section` with `created_by`, Monday.com's who plus column, ClickUp's status filter. ClickUp explicitly drops some status edits.
- Snapshot history (Notion page versions, ClickUp description versions) answers "what did the body look like" and is a poor substitute for field audit, because Notion says it skips changes and ClickUp's description history does not cover the other fields.
- Admin audit logs (Jira site admin, Linear workspace, Monday.com security, Notion Enterprise) should not be modeled as the card history. Notion is the exception that also emits "page property edited," still without old and new values.

### Gaps

- Jira's support page says History includes field edits and workflow moves. It does not say that every field is logged, how long changelog is kept, or whether the board column move is stored as status only.
- Linear issue field history, status-transition history, and "who changed the status" were not in the fetched docs. The audit log's event-type list was not enumerated beyond the two samples.
- Trello's action catalog names `updateCard` and documents old/new for the description. It does not publish the old/new shape for list moves, due dates, or members in the pages fetched here.
- Asana's full story-subtype list was not expanded in the fetched reference, so it is not confirmed that every field edit becomes a story.
- ClickUp does not define "quick changes" to status, and does not say whether activity stores old and new values or only that a change happened. Retention is not stated.
- Monday.com's API `data` field is described as event data, and the fetched reference does not give the old/new schema inside `data`.

## What does the activity feed record, and is it per card, per board, or both?

### Takeaway

Jira, Asana, and ClickUp put the primary feed on the card, and ClickUp also aggregates it at a location. Monday.com and Trello store both a card feed and a board feed. Notion has page comments and page history, not a board activity feed. Linear's documented feeds are issue comments and a workspace audit log.

### Cited Findings

**Jira**

- Activity is a section on the work item. It records comments, history (field edits and workflow moves), and work log, and the user filters those three or shows All. — [What are the different types of activity on a work item?](https://support.atlassian.com/jira-software-cloud/docs/what-are-the-different-types-of-activity-on-an-issue/)

**Linear**

- Comments and reactions are documented on the issue. The fetched comments page is the issue discussion, not a field-change feed. — [Comments and reactions](https://linear.app/docs/comment-on-issues)
- The audit log is workspace-scoped, not per issue and not per board. — [Audit log](https://linear.app/docs/audit-log)

**Trello**

- The card back has a "Comments and activity" section. Comments are written there. An attachment can be added to the activity feed while commenting, including attaching another card or board. @mentions notify members; `@card` and `@board` mention card members and board members. — [Comment on a card](https://support.atlassian.com/trello/docs/commenting-on-cards/)
- The same action store is readable per card (`/cards/{id}/actions`) and per board (`/boards/{id}/actions`). Some action types are omitted from both nested feeds and only appear on the single-action endpoint or the webhook. — [Action types](https://developer.atlassian.com/cloud/trello/guides/rest-api/action-types/)

**Asana**

- Stories, including system activity and comments, are retrieved for a task. The fetched index also has story lists for a goal and a record, not for a project. Moving a task between projects is given as an example of a story-generating action, so a board move is recorded on the task. — [Stories](https://developers.asana.com/reference/stories)

**Monday.com**

- Both. The board Activity Log is every recorded change on the board. The item Activity Log is one item. The subitem Activity Log is one subitem. Filters on Pro and Enterprise can limit by person, time, group, or column; Basic and Standard can filter by person only. Updates written on the item are not in the log. — [The Activity Log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log)
- The API query shown for activity logs is nested under `boards`. It can be filtered to specific items. — [Activity logs](https://developer.monday.com/api-reference/reference/activity-logs)

**ClickUp**

- Both. The task Activity panel is one task, with filters for comments versus field changes, and an option to include subtask activity. — [Search and filter task activity](https://help.clickup.com/hc/en-us/articles/6309921223191-Search-and-filter-task-activity)
- An Activity view is added to a location and shows activity across that location. It can be filtered by the tasks that match a task filter, and again by activity type. Subtasks are included unless hidden. Me Mode limits it to tasks assigned to you. The same activities can be placed on a Dashboard card. Which activity types exist depends on enabled ClickApps. The listed types include assigned comments, status changes, and comments among the task-level filters. — [Intro to Activity view](https://help.clickup.com/hc/en-us/articles/6310079875095-Intro-to-Activity-view)

**Notion**

- Comments are per page: a top-of-page discussion, or an inline thread on a block or a text selection. A comment cannot target multiple blocks at once, though a text selection can cross blocks. Resolved threads stay on the page and can be reopened. This is discussion, not a log of property edits. — [Comments, mentions, and reminders](https://www.notion.com/help/comments-mentions-and-reminders)
- Version history is per page, and separately per database when restoring a database. There is no fetched "board activity" feed that lists every card change on a database. — [Duplicate, delete, and restore content](https://www.notion.com/help/duplicate-delete-and-restore-content)
- The Enterprise audit log is per workspace and per organization, filterable to a teamspace. It includes page-edited and page-property-edited events and is not the page's comment thread. — [Audit log](https://www.notion.com/help/audit-log)

### Inferences

- The feed is a view over the history rows plus comments. Products that look like they have two feeds (Monday.com board and item, Trello board and card, ClickUp location and task) are filters on one event stream, not two sources of truth.
- Comments should stay a different record that can be shown in the same list. Jira, Trello, Asana, and ClickUp all mix them in the UI and keep a type flag so they can be filtered apart. Monday.com refuses to put updates in the activity log.

### Gaps

- No fetched Jira page describes a board-wide activity feed. The changelog API is per issue.
- No fetched Linear page describes an issue activity list of status and field changes, or a team/board feed of those changes. Inbox and notifications were not researched.
- Asana project-level or portfolio-level activity, as opposed to task stories, was not in the fetched reference.
- ClickUp's Activity view article says the selectable activities depend on ClickApps and then lists some of them. The fetched extract does not give the full list or say the view is stored separately from task activity.
- Notion database-level "who changed which row" is only the Enterprise audit event "page property edited," and that payload has no old or new value. There is no sourced feed for a database view that is not Enterprise.

## What belongs in a minimal durable schema versus what is product-specific?

### Takeaway

The shared durable core is a card, a single optional parent, a typed directed link, and an append-only change event with actor, time, field, and old and new values. Named link catalogs, date-shift policies, mirrors, rollups, plan-based retention, and admin audit logs are product features on top of that core.

### Cited Findings

- Parent is a single pointer, changeable, and distinct from links: Jira parent versus link types, Linear parent versus issue relations, Asana set-parent versus dependencies, ClickUp parent task versus dependency relationships, Monday.com `parent_item` versus the dependency column, Notion sub-items versus dependencies. — [Jira](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/), [Linear](https://linear.app/docs/parent-and-sub-issues), [Asana](https://developers.asana.com/llms.txt), [ClickUp](https://help.clickup.com/hc/en-us/articles/6309825777943-Intro-to-subtasks), [Monday.com](https://developer.monday.com/api-reference/reference/subitems), [Notion](https://www.notion.com/help/tasks-and-dependencies)
- The directed link that scheduling actually reads is blocks / blocked-by, or dependency / dependent. Jira timeline only draws Blocks. Linear projects are end-to-start. ClickUp reschedule follows the blocking task. Notion's shift example is "task A is blocking task B." Asana exposes both directions as their own collections. — [Jira timeline](https://support.atlassian.com/jira-software-cloud/docs/create-or-remove-dependencies-on-your-timeline/), [Linear projects](https://linear.app/docs/project-dependencies), [ClickUp](https://help.clickup.com/hc/en-us/articles/6304547785367-Rescheduling-dependencies), [Notion](https://www.notion.com/help/tasks-and-dependencies), [Asana](https://developers.asana.com/llms.txt)
- Field history that can be rebuilt without the product UI is a list of changes with a user and a timestamp: Jira changelog items, Asana stories, Monday.com previous-to-new column entries, Trello `updateCard` actions. — [Jira](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/), [Asana](https://developers.asana.com/reference/stories), [Monday.com](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log), [Trello](https://support.atlassian.com/trello/docs/recovering-the-description-or-card-title-that-was-changed/)
- These behaviors are tied to one product's rules, not to the link itself:
  - Jira's inward/outward link-type catalog, including idea, implement, review, cause, and clone, and the rule that a plan may display other types but still treats them as finish-to-start. — [Link work items](https://support.atlassian.com/jira-software-cloud/docs/link-issues/), [Plan dependencies](https://support.atlassian.com/jira-software-cloud/docs/what-are-dependencies-in-advanced-roadmaps/)
  - Monday.com's one dependency column per board, FS/SS/FF/SF, Flexible/Strict/No action, lead and lag, and plan-based log retention from one week to five years. — [Dependencies](https://support.monday.com/hc/en-us/articles/360007402599-Dependencies-on-monday-com), [Activity Log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log)
  - ClickUp's 300-link cap, 1,000-subtask cap, @mention reference links, custom List-scoped relationships, reschedule ClickApp, and the omission of "quick" status changes. — [Relationships](https://help.clickup.com/hc/en-us/articles/6304528030743-Intro-to-Relationships), [Subtasks](https://help.clickup.com/hc/en-us/articles/6309825777943-Intro-to-subtasks), [Task activity](https://help.clickup.com/hc/en-us/articles/6309921223191-Search-and-filter-task-activity)
  - Notion's relation properties, one-page limit, rollups, database-level shift policy, snapshot retention by plan, and an Enterprise audit event that records the edit but not the values. — [Relations](https://www.notion.com/help/relations-and-rollups), [Dependencies](https://www.notion.com/help/tasks-and-dependencies), [Version history](https://www.notion.com/help/duplicate-delete-and-restore-content), [Audit log](https://www.notion.com/help/audit-log)
  - Trello mirrors (one card, many placements), link cards (URL previews), and dependency behavior that exists only as user-authored Automation. — [Mirroring](https://support.atlassian.com/trello/docs/mirroring-cards/), [Link cards](https://support.atlassian.com/trello/docs/link-cards/), [Dependencies](https://support.atlassian.com/trello/docs/creating-and-managing-task-dependencies/)
  - Linear `similar`, project-only date bumping, parent/sub-issue status automation, and a 90-day Enterprise workspace audit log. — [SDK 104.0.0](https://registry.npmjs.org/@linear/sdk/-/sdk-104.0.0.tgz), [Project dependencies](https://linear.app/docs/project-dependencies), [Sub-issues](https://linear.app/docs/parent-and-sub-issues), [Audit log](https://linear.app/docs/audit-log)

### Inferences

- Minimal durable tables, using only structures that at least four of these products already store:
  - `card(id, board_id, column_id, title, parent_id null)`
  - `card_link(id, from_card_id, to_card_id, type)` with a closed type set of `blocks`, `relates`, and `duplicates`. `blocks` is read in one direction; the other card's "blocked by" is the inverse, which is how Jira inward/outward descriptions and Asana dependencies/dependents behave.
  - `card_event(id, card_id, actor_id, at, kind, field, old_value, new_value)` where `kind` is at least `field_change` or `comment`. A column move is `field = status` or `field = column`.
- Do not put date shifting inside `card_link`. It is a board or database policy with three observed settings: do not move dates (Jira timeline, Monday No action, Notion "do not automatically shift"), move only on overlap (Monday Flexible, Notion overlap), or move by the same delta (Monday Strict, ClickUp reschedule, Notion maintain-the-gap).
- Do not treat a board feed as stored data. Monday.com, Trello, and ClickUp derive it by listing events for the cards on that board.
- Leave out of the minimal schema: configurable link-type names, FS/SS/FF/SF, lead/lag, mirrors, rollups, @mention references, snapshot version history, retention windows, and security audit logs. Each is real, and each failed to show up as the same structure in the other products.

### Gaps

- No source here states a cross-product schema. The split above is an inference from the cited product behaviors, not a published standard.
- Asana date-shift rules and Linear issue-level date-shift rules were not retrieved, so they could not be used to test the "policy, not link" inference.
- Whether Jira's auto-scheduler writes dates, or only warns, is still open. If it writes dates, Jira plans are another policy on top of the Blocks link, not a counterexample.
