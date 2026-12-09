# Card lifecycle

Sources were fetched live from official help centers, product docs, and the Asana API reference. The Asana Help Center returned a client-rendered shell with no article body (and a reader proxy returned only “Loading”), so Asana product behavior that is not in the API reference or the 2017 start-date announcement is recorded as a gap. Jira pages that only explain how to show the due-date field, or how to confirm a delete, are not treated as evidence of reminders, start dates, or delete cascade.

## How do due dates, start dates, and reminders work on a card? Who gets reminded, and what triggers the reminder?

### Takeaway
Six of the seven products put a due date on the card itself. A start date or a date range is documented for Trello, Asana, Monday.com, ClickUp, and Notion, and is not described on Linear’s issue-properties page. Reminders are not one mechanism: Trello reminds watchers only if a reminder is set on that card, Notion reminds the person who set it (or someone @-mentioned on the same line), Monday.com reminds whoever an automation names, Linear has both a personal “remind me” and an optional due/overdue notification, and ClickUp exposes per-user toggles for before-start, before-due, overdue, and a daily due summary. Jira’s fetched docs show a due-date field and a notification scheme, but not a due-date reminder event.

### Cited Findings
#### Trello
- A card can have a due date, a due time, and a start date. Start dates are enabled with a checkbox in the same Dates control as the due date, and both start and due dates show on Calendar view and Timeline view. — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)
- A due-date reminder is chosen from a dropdown in that same Dates control, including None. “You must set a due date reminder in order to receive a due date notification.” — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)
- If a card or checklist item has a due-date reminder set, a notification is sent for an upcoming due date on a card you are watching, a card in a list or board you are watching, or a checklist item you are assigned to. A card or checklist item with no reminder triggers no due-date notification. — [Receive Trello notifications](https://support.atlassian.com/trello/docs/receiving-trello-notifications/)
- You do not receive notifications for actions you take yourself, including actions fired by automation you created. — [Receive Trello notifications](https://support.atlassian.com/trello/docs/receiving-trello-notifications/)
- Being added as a member of a card automatically makes you watch that card. Watching a card notifies you of comments, adding or changing a due date, upcoming due dates, and moves or archives, when someone else does them. — [Watch a card, list, or board](https://support.atlassian.com/trello/docs/watching-cards-lists-and-boards/)
- Archiving a card suppresses notifications for it, including due dates. The help example: a card due in 3 days that is archived today sends no due notification when that date arrives. — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)
- If a due date is marked complete before it arrives, it does not fire automation whose trigger is “when a card becomes due.” — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)
- Email for due dates can be opted out as a category. That preference applies to email for boards, lists, and cards you watch; invites, mentions, and being added to a card still email. — [Receive Trello notifications](https://support.atlassian.com/trello/docs/receiving-trello-notifications/)

#### Linear
- Issues have a due date. The list/board calendar icon is red when due today or overdue, orange when due within a week, and gray otherwise. Set it with Shift+D, or from the create menu. — [Issue properties](https://linear.app/docs/issue-property#due-dates)
- “If enabled in your notification settings, you will receive a notification when an issue’s due date is near and/or if the issue is past due.” The page does not name assignee versus subscriber for that specific notice. — [Issue properties](https://linear.app/docs/issue-property#due-dates)
- An issue uses either a due date or an SLA, not both. Applying an SLA replaces an existing due date. — [Issue properties](https://linear.app/docs/issue-property#due-dates)
- A separate Issue Reminder is set with H or by searching “remind” in the command menu. You set a time or date (“4pm”, “next Tuesday”), and Linear delivers a notification to your Inbox at that time. Email, desktop, and Slack can be added in notification settings. — [Issue Reminders changelog, 31 Jan 2023](https://linear.app/changelog/2023-01-31-issue-reminders)
- You are auto-subscribed when you create an issue, are assigned to it, or are @mentioned in the description or a comment. Status-change notifications, when that category is enabled, cover completions and cancelations for issues you subscribe to. — [Notifications](https://linear.app/docs/notifications)
- Marking an issue Urgent notifies the assignee, and also sends an urgent email if email notifications are enabled. — [Issue properties](https://linear.app/docs/issue-property)
- The issue-properties page describes status, priority, labels, relations, estimates, SLAs, and due dates. It does not describe a start date.

#### Jira
- The due date is a work-item field. In company-managed and team-managed spaces it is placed on the work item by dragging it into the layout; in team-managed spaces it must be added per work type. The page explains how to show the field so items can be scheduled on the calendar. It does not describe who is reminded or what fires a reminder. — [Add the due date field to your work items](https://support.atlassian.com/jira-software-cloud/docs/add-the-due-date-field-to-your-issues/)
- Notification schemes associate work-item events with email recipients. Documented events include a work item being resolved, a work item being closed (and a work item may be closed without being resolved), a work item being deleted, the assignee starting work, and the assignee stopping work. Recipients can be the current assignee, the user who created the work item, the user who triggered the event, and everyone watching the work item. — [Configure notification schemes](https://support.atlassian.com/jira-cloud-administration/docs/configure-notification-schemes/)
- The extracted event descriptions from that page do not include a due-date or “approaching deadline” event.

#### Asana
- The task API has `due_on` (a localized YYYY-MM-DD date, or null) and `due_at` (a UTC date-time, or null). They must not be sent together. — [Create a task](https://developers.asana.com/reference/createtask)
- The task API has `start_on` (“the day on which work begins for the task”) and `start_at` (the date and time work begins). `start_on` must not be used with `start_at`, and `due_on` or `due_at` must be present when setting `start_on`. `due_at` must be present when setting or clearing `start_at`. — [Create a task](https://developers.asana.com/reference/createtask)
- A 16 October 2017 product post says start dates were added so a task has both a start and a due date, that My Tasks’ Today section includes tasks that are starting, in progress, or due, and that “You’ll receive an Inbox notification when tasks are ready to start.” The same post says the feature was for Asana Premium. That post is not a 2026 help article. — [You Can Now Add Start Dates to Tasks in Asana](https://asana.com/inside-asana/add-start-dates-tasks-projects)
- The live task schema that was fetched has no recurrence field and no reminder field.

#### Monday.com
- The Date column holds a date and, optionally, a time. Deadline mode, which needs a status column plus a date or timeline column, shows whether the item was completed on time, is overdue, or still has days left. — [The Date Column](https://support.monday.com/hc/en-us/articles/360000317520-The-Date-Column)
- Date-column settings can add automatic date reminders. The notification can be sent on an hour of the date, or a number of days before it. The message and who receives it are configurable. — [The Date Column](https://support.monday.com/hc/en-us/articles/360000317520-The-Date-Column)
- From the column menu, a non-deadline date opens the automation “When date arrives, notify someone.” The user chooses when it runs and who is notified. Deadline mode opens “When date arrives and status is something, notify someone,” and the user still chooses when and who. — [Alerts and Reminders with Automations](https://support.monday.com/hc/en-us/articles/360000227739-Alerts-and-Reminders-with-Automations)
- A reminder for the start of a timeline column is only available through a custom automation. The stock date-reminder path does not cover a timeline start date. — [Alerts and Reminders with Automations](https://support.monday.com/hc/en-us/articles/360000227739-Alerts-and-Reminders-with-Automations)
- Time-based automations run in the desktop timezone of the person who configured them. A template that says “when date passed” fires at midnight of that day. — [How to create recurring tasks](https://support.monday.com/hc/en-us/articles/360000221159-How-to-create-recurring-tasks)
- An update (a comment on an item), not the item itself, can be snoozed with a bell. When the time comes, it appears in the notification center and by email if email notifications are on. — [How to create alert reminders](https://support.monday.com/hc/en-us/articles/360002725619-How-to-create-alert-reminders)

#### ClickUp
- A task has a start date and a due date, each with an optional time. Dates schedule the task on Calendar view and show it from Home. A start or due date is removed with the x on that date. — [Set start and due dates](https://help.clickup.com/hc/en-us/articles/6308715875991-Set-start-and-due-dates); [Intro to due dates](https://help.clickup.com/hc/en-us/articles/6309610317975-Intro-to-due-dates); [Intro to start dates](https://help.clickup.com/hc/en-us/articles/6308666892823-Intro-to-start-dates)
- Due dates and times default to the setter’s local timezone. A date with no time is stored as 4:00 in that person’s local timezone. — [Intro to due dates](https://help.clickup.com/hc/en-us/articles/6309610317975-Intro-to-due-dates)
- Personal notification settings can alert you from 5 minutes to 3 days before a task begins. — [Set start and due dates](https://help.clickup.com/hc/en-us/articles/6308715875991-Set-start-and-due-dates)
- Notification settings are per user and per Workspace. The Start & Due Dates triggers the user can turn on are: due-date changes, due date overdue, a reminder before the start date, a reminder before the due date, a reminder after the task is overdue, start-date changes, and a daily due-date summary email. — [Notification settings](https://help.clickup.com/hc/en-us/articles/6325918957335-Notification-settings)
- The daily due summary is not sent if the user has been offline for 90 days, has nothing overdue or due today or tomorrow, every overdue task is overdue by three or more days, or it is Saturday or Sunday and nothing is due either day. — [Notification settings](https://help.clickup.com/hc/en-us/articles/6325918957335-Notification-settings)
- Tasks in a Done status group do not notify when a start or due date is reached, and they are not considered overdue. Tasks in the Closed group are hidden from most views. — [Use Done statuses](https://help.clickup.com/hc/en-us/articles/6309517280919-Use-Done-statuses); [Manage task statuses](https://help.clickup.com/hc/en-us/articles/6309452618647-Manage-task-statuses)
- ClickUp Reminders are a separate object from tasks: smaller action items with their own due date, optional description, optional delegate, and optional recurrence. They sit in Inbox Later until the due date and time, then move to Inbox Primary. They exist only in the Workspace where they were created. — [Intro to reminders](https://help.clickup.com/hc/en-us/articles/6326047586199-Intro-to-reminders)

#### Notion
- A database Date property is a day. End date turns it into a range. Include time adds a time. Clear removes the value. Remind on that property “will notify you on the given date and time.” — [Database properties](https://www.notion.com/help/database-properties)
- In a database, the reminder is set from the Date property: date, how far beforehand (the help example is 30 minutes), optional time, format, and timezone. — [Set reminders](https://www.notion.com/help/reminders)
- On a page, `@remind` plus a time or date creates a reminder. Clicking it edits the date, when to be reminded, format, and timezone. Inline reminders turn red when they become @Today or are past due. — [Set reminders](https://www.notion.com/help/reminders)
- A reminder notifies the setter, or the person being reminded, in the inbox Updates filter, as a desktop push, and as a mobile push within five minutes. If Notion is not open, both a mobile push and an email are sent. — [Set reminders](https://www.notion.com/help/reminders)
- Reminding someone else works on a page, not in a database: @-mention them in the same block as `@remind`. — [Set reminders](https://www.notion.com/help/reminders)

### Inferences
- The shared date primitive is a due date. A start date is common, but Linear’s property model and the Jira pages fetched here do not establish one.
- “Who gets reminded” is configured, not implied by assignment alone, except where a product says so. Trello uses watchers (and card membership implies watching). Monday.com uses an explicit notify target. Notion uses the setter, plus an @-mention on pages. ClickUp uses the viewer’s own notification toggles. Linear’s personal reminder goes to the person who set it; its due/overdue notice is “you,” if that user enabled it.
- Completing or moving a card into a done-like state can suppress the date alarm. Trello says a due date completed early does not fire “when a card becomes due.” ClickUp says Done-group tasks do not notify on the start or due date and are not overdue. Monday.com’s deadline reminder can require a particular status.

### Gaps
- Asana’s help center did not render, so there is no 2026 help-center source for who receives a due or start reminder, what time it fires, or whether start dates are still plan-gated. The 2017 post’s Inbox-on-start claim should not be treated as current without a newer page.
- Jira: no fetched page describes a start-date field, or a notification event that fires because a due date is near or past. The notification-scheme page lists other lifecycle events and recipients, which is not the same as a due reminder.
- Linear’s due-date notification sentence does not say whether the recipient is the assignee, the subscriber, or anyone who enabled the setting.
- ClickUp’s date triggers are documented as settings a user turns on. The page does not say the notice is limited to assignees or watchers.
- Trello documents due-date reminders. The dates article does not describe a reminder for the start date.

## Do cards recur, and what is the recurrence model?

### Takeaway
Recurrence is not one model. Trello can either advance the due date on the same card or copy a new card. Linear creates a new issue after the due date passes. ClickUp can either reuse the same task or duplicate a new one, and can fire on close or on a schedule. Monday.com automations create a new item (or a new group) on a clock. Notion repeating templates create a new database page on a clock. Asana’s fetched API schema has no recurrence field. No fetched Jira page describes native recurrence on a work item.

### Cited Findings
#### Trello, same card
- “Due date recurring” resets the same card. When the card is marked done, the next date after the current due date that matches the cadence becomes the due date, and the card is no longer done. — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)
- Changing the due date changes only that instance. The following occurrence still follows the cadence. The documented example is a weekly-Wednesday card moved to Thursday for one week: completing it sets the next due date to the following Wednesday. — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)
- Mobile can use cards that already recur, but cannot create a new recurring due date. — [Add a due date or start date to a card](https://support.atlassian.com/trello/docs/adding-dates-to-cards/)

#### Trello, new card
- The Card Repeater Power-Up copies a card on a schedule: weekly, monthly, or yearly. Daily means every day of the week. Weekly can be more than one day. The user chooses the list that receives the copy. Comments and the description are copied. — [Use the Card Repeater Power-Up](https://support.atlassian.com/trello/docs/using-the-card-repeater-power-up/)
- Archiving the original does not stop the repeat. Deleting it, moving it to another board, or canceling the repeat does. — [Use the Card Repeater Power-Up](https://support.atlassian.com/trello/docs/using-the-card-repeater-power-up/)
- The copy is exact, so a due date on the original is not moved forward by the Power-Up. An automation on “when a card is copied” is the documented way to change dates on the copy. — [Use the Card Repeater Power-Up](https://support.atlassian.com/trello/docs/using-the-card-repeater-power-up/)
- Trello’s “repeat an action” shortcut (`R`) repeats the last card edit onto another card. It is not a schedule. Supported edits include setting a due date and archiving. — [Repeat an action in Trello](https://support.atlassian.com/trello/docs/repeating-an-action-in-trello/)

#### Linear, new issue on the due date
- Recurring issues can be daily, weekly, monthly, or yearly. “Each new instance of the issue is automatically created when the previous one reaches its due date.” — [Recurring Issues changelog, 5 Dec 2024](https://linear.app/changelog/2024-12-05-recurring-issues)
- Creating one: open the issue composer, optionally apply a template, choose Make recurring. Future issues “are expected to be created once the due date passes (00:01 the following day in your team’s timezone).” They are managed under Team settings > Recurring issues. — [Creating issues](https://linear.app/docs/creating-issues#create-recurring-issues)
- An existing issue can be converted with Convert into > Recurring issue. The user picks the first due date and the cadence. Editing the template later does not change issues already created from it; the recurring issue itself has to be edited or recreated. — [Creating issues](https://linear.app/docs/creating-issues#create-recurring-issues)

#### ClickUp, same task or new task
- Recurrence is anchored on the due date. A start date, if set, stays the same number of days before each due date. If no recurrence time is set, the task recurs at 11:00 p.m. in the timezone of the user who configured it. — [Use recurring tasks](https://help.clickup.com/hc/en-us/articles/6309885016471-Use-recurring-tasks)
- Schedules: daily (optional skip weekends), weekly on a chosen day, monthly (same day, first day, last day, or the Nth weekday), yearly, a number of days after the task is marked complete, or a custom interval. — [Use recurring tasks](https://help.clickup.com/hc/en-us/articles/6309885016471-Use-recurring-tasks)
- Trigger: “When complete” recurs on the Closed status; “When done” recurs on a Done status or a Closed status; “On schedule” recurs while the task is Not started or Active, at 11:00 p.m. in the configurator’s timezone. A task marked Done or Closed before its scheduled recurrence still recurs immediately. Closing a recurring task before the due date also creates the next instance immediately, unless the intent of On schedule is used — and even On schedule recurs immediately if it is marked Done or Closed early. — [Use recurring tasks](https://help.clickup.com/hc/en-us/articles/6309885016471-Use-recurring-tasks)
- “Create new task” off: no new task; the current task keeps its activity, subtasks, checklists, and assigned comments. “Create new task” on: the task is duplicated as a new task. The user chooses which fields copy (everything, or a list that includes assignees, followers, description, custom fields, dependencies, checklists, subtasks, and others). Tracked time is not copied onto the new task. — [Use recurring tasks](https://help.clickup.com/hc/en-us/articles/6309885016471-Use-recurring-tasks)
- Recur forever, or stop after a count, or end on a date. Tasks do not create instances in the past. A task in Closed status cannot be set to recur; it must be Not started, Active, or Done. Tasks with 500 or more subtasks, counting nested, archived, and closed subtasks, will not recur and lose the recurring setting. — [Use recurring tasks](https://help.clickup.com/hc/en-us/articles/6309885016471-Use-recurring-tasks)
- On paid plans, future instances can be shown on Calendar. Closed recurring tasks show on a calendar only if the settings have a date and use Create new task. A task that lives in multiple Lists creates the new task only in its home List. — [Use recurring tasks](https://help.clickup.com/hc/en-us/articles/6309885016471-Use-recurring-tasks)

#### Monday.com, new item on a clock
- Recurring work is an automation, not a property of the item. Recipes include “every time period, create a group,” “every time period, create an item,” and duplicating a group on a schedule. The documented item example creates a new item titled “Daily meeting” every morning at 10:00. — [How to create recurring tasks](https://support.monday.com/hc/en-us/articles/360000221159-How-to-create-recurring-tasks)
- FAQ on that page: “Do recurring tasks automatically update existing items? No, each recurring task creates a new item rather than updating an existing one.” Cadence can be specific days, times, or intervals. — [How to create recurring tasks](https://support.monday.com/hc/en-us/articles/360000221159-How-to-create-recurring-tasks)
- A separate automation can notify a team on a recurring clock with a fixed message. That notifies; it does not create an item. — [How to create recurring tasks](https://support.monday.com/hc/en-us/articles/360000221159-How-to-create-recurring-tasks)

#### Notion, new page from a template
- A repeating database template creates a copy of a template in the database on a schedule: daily, weekly, monthly, or yearly, with a gap of weeks, months, or years, plus a start date and a time of day. — [Database templates](https://www.notion.com/help/database-templates)
- The copy is a new database entry. The guide says the created-by user shows as Notion automation, and that a template is built once so the entry appears when the time comes. — [Automate work with repeating database templates](https://www.notion.com/help/guides/automate-work-repeating-database-templates); [Database templates](https://www.notion.com/help/database-templates)
- A template that recurs daily cannot contain a nested template. Nesting is allowed for weekly, monthly, or yearly templates, up to three levels. — [Database templates](https://www.notion.com/help/database-templates)
- The reminders article, fetched the same day, answers “Does Notion have recurring reminders?” with “Not at the moment, but recurring tasks and recurring reminders are on the roadmap.” That answer is about `@remind`, not about repeating templates. — [Set reminders](https://www.notion.com/help/reminders)

### Inferences
- Three models show up, sometimes inside one product: reset the same card (Trello due-date recurring; ClickUp with “Create new task” off), spawn a new card when the previous one is completed or when its date passes (Linear on due date; ClickUp with “Create new task” on), and spawn a new card from a template on a clock whether or not the previous one is done (Monday.com automations; Notion repeating templates; Trello Card Repeater).
- Linear’s changelog (“when the previous one reaches its due date”) and the docs (“00:01 the following day” in the team timezone) describe the same trigger: the due date passing, not completion.
- ClickUp is the only product in this set whose help page explicitly offers both “keep this task” and “make a new task,” and both “when closed” and “on a clock.”

### Gaps
- Asana: the rendered API reference has `due_on`, `start_on`, and `completed`, and no recurrence field. The help center did not render, so a product recurrence feature may exist and still be undocumented in these notes.
- Jira: none of the fetched work-item, archive, delete, or notification pages describe a native recurring work item. Automation rules were not fetched, so “Jira cannot recur” would be an overclaim.
- Monday.com’s article also points at a “Recurring Tasks app” without specifying that app’s model beyond the automation FAQ that each recurrence creates a new item.
- Notion’s reminders page still says recurring reminders are on the roadmap, while database templates already create pages on a schedule. These notes do not resolve whether Notion considers those the same feature.

## How do products distinguish archiving, completing, and deleting? Is archive recoverable? Does delete cascade?

### Takeaway
Completing is a state of the card. Archiving, where it exists as its own action, hides the card and keeps it recoverable. Deleting is a different action. Trello’s delete is immediate and permanent, and only available after archive. Linear, ClickUp, Monday.com, and Notion put deletes in a trash for 30 days. Jira archive is restorable and cascades to subtasks; the fetched Jira delete pages do not say whether delete can be undone or whether it deletes children. Monday.com’s archive FAQ says delete “permanently removes” items, and its trash article says deleted content lasts 30 days; the trash article is the specific retention rule.

### Cited Findings
#### Trello
- Complete is a flag on the card, including cards with no due date. It is available on the card front and back, in board and workspace views, on mirror cards, and on iOS and Android. Template cards and separator cards cannot be marked complete. A board admin can hide the check on card fronts; the card back can still be marked complete. — [Mark a card as complete](https://support.atlassian.com/trello/docs/mark-a-card-as-complete/)
- Completed cards can be filtered by card status. Automation can trigger on “when the card is marked as complete,” including moving or archiving the card. Older automations that said “due date marked complete” now mark the card complete, even if it has no due date. — [Mark a card as complete](https://support.atlassian.com/trello/docs/mark-a-card-as-complete/)
- Archive is from the card back, the card menu, or the `c` shortcut. Archived cards are not loaded when the board opens. They stay archived indefinitely and are not auto-deleted. Restore is from the board menu, More, Archived items. — [Archive or delete a card](https://support.atlassian.com/trello/docs/archiving-and-deleting-cards/)
- Delete is only offered after the card is archived. Delete is permanent and cannot be restored. The confirmation is a second click. — [Archive or delete a card](https://support.atlassian.com/trello/docs/archiving-and-deleting-cards/)
- Automation can archive every card in a list, or every card with a label, on a schedule or from a board button. The list option can require that the card has been in the list for more than a number of days. — [Archiving cards automatically](https://support.atlassian.com/trello/docs/archiving-cards-automatically/)
- The archive and delete articles do not say that deleting a card deletes other cards.

#### Linear
- There is no manual archive. Closed issues auto-archive after they have stayed completed, canceled, or auto-closed, and inactive, for the team’s auto-archive period. Issues in an active cycle or an unfinished project wait until that cycle or project has also been completed for that period. A parent does not archive unless it is closed and its sub-issues are closed. — [Delete and archive issues](https://linear.app/docs/delete-archive-issues)
- Auto-close, configured in Team settings > Automations, moves an untouched issue to a Closed status, writes a history item, and notifies subscribers. It does not run while the issue is in an active cycle or an unfinished project, and it waits if the issue has a future due date, an active SLA, or sub-issues that are not eligible to close. Reopen is a status change. — [Delete and archive issues](https://linear.app/docs/delete-archive-issues)
- When an issue archives, its creator is notified, which the properties page describes as a chance to unarchive if it still matters. Archived issues stay searchable and can be restored from the team archive. — [Issue properties](https://linear.app/docs/issue-property); [Delete and archive issues](https://linear.app/docs/delete-archive-issues)
- Delete is Cmd/Ctrl+Delete, the context menu, or the command bar. Undo (Cmd/Ctrl+Z) restores it immediately. Otherwise, Recently deleted issues in the team archive holds them for 30 days, then they are permanently removed and cannot be restored. Restore from that tab uses `#`. — [Delete and archive issues](https://linear.app/docs/delete-archive-issues)
- The delete section does not say that deleting a parent deletes its sub-issues.

#### Jira
- Archive removes a work item from the space without deleting it. While archived it appears only in Archived work items and cannot be edited. Restore puts it back on the space, dashboards, backlog, and boards, and it can be edited again. — [Archive a work item](https://support.atlassian.com/jira-software-cloud/docs/archive-an-issue/)
- A subtask cannot be archived by itself. Archiving the parent archives its subtasks. Restoring a subtask requires restoring the parent, and restoring the parent restores all of its subtasks. — [Archive a work item](https://support.atlassian.com/jira-software-cloud/docs/archive-an-issue/)
- Delete is a separate action and needs the Delete work items permission. On the board, More actions offers Delete, and the confirm dialog also offers Archive. Confirming delete requires typing Delete. Bulk delete covers up to 1,000 work items from list, backlog, board, or search, and can optionally send email. — [Create, edit, and delete work items on the board](https://support.atlassian.com/jira-software-cloud/docs/create-edit-and-delete-work-items-on-the-board/); [Delete multiple work items](https://support.atlassian.com/jira-software-cloud/docs/delete-multiple-issues/)
- A work item “travels through workflows within [its] space until the work is complete.” That is the completion path, distinct from archive and delete. — [Create a work item and a subtask](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/)
- The fetched delete articles do not say the delete is reversible, and do not say it deletes subtasks. The notification scheme does include an event for “a work item has been deleted.” — [Configure notification schemes](https://support.atlassian.com/jira-cloud-administration/docs/configure-notification-schemes/)

#### Asana
- `completed` is a boolean. `completed_at` is the time it was completed, or null if incomplete. Setting `completed` true on an approval task sets `approval_status` to approved; pending means not completed, while approved, rejected, and changes requested mean completed. — [Create a task](https://developers.asana.com/reference/createtask)
- The API reference lists a Delete a task operation. The fetched schema text does not say whether that delete is recoverable or whether it deletes subtasks.

#### Monday.com
- Archive hides an item, subitem, group, board, or workdoc and keeps it restorable. Items can be archived one at a time or in a batch, and an automation can archive them. Archived boards stay in the archive for as long as you keep them. Anyone with edit access on the board can restore that board’s groups, items, and subitems. — [How to archive and restore data](https://support.monday.com/hc/en-us/articles/115005314609-How-to-archive-and-restore-data)
- The trash holds deleted items, subitems, columns, groups, boards, docs, and dashboards for 30 days. After 30 days they cannot be restored. They can also be deleted permanently from the trash before that. — [The trash section](https://support.monday.com/hc/en-us/articles/115005312729-The-trash-section)
- The archive article’s FAQ says “deleting permanently removes them,” while the trash article says deleted content remains for 30 days and can be restored. The trash article is the one that states the retention window. — [How to archive and restore data](https://support.monday.com/hc/en-us/articles/115005314609-How-to-archive-and-restore-data); [The trash section](https://support.monday.com/hc/en-us/articles/115005312729-The-trash-section)
- Trash visibility follows board permissions. On an “only owners can change” board, non-owners do not see that board’s deleted items. Restoring requires the editing permission the person had while the board was active. — [The trash section](https://support.monday.com/hc/en-us/articles/115005312729-The-trash-section)
- Completing an item is a status label, not archive or delete. Labels marked as “done” are chosen in the status column settings. — [The Status Column](https://support.monday.com/hc/en-us/articles/360001269685-The-Status-Column)

#### ClickUp
- Archive removes a task from view and does not delete it. Archived tasks can be searched and filtered back into a view. Attached files archive with the task and come back when it is unarchived. Guests with edit or full permissions can archive. — [Archive a task](https://help.clickup.com/hc/en-us/articles/6329610622487-Archive-a-task)
- Delete sends the task to Trash for 30 days, then it is permanently deleted. Deleting a task that is in multiple Lists deletes it from all of them. Time entries on the task are permanently deleted at delete time, with a warning. — [Delete a task](https://help.clickup.com/hc/en-us/articles/6311358652951-Delete-a-task)
- The delete article also says tasks can be hidden by closing or archiving instead, and closed tasks can be shown with Show Closed or a filter. — [Delete a task](https://help.clickup.com/hc/en-us/articles/6311358652951-Delete-a-task)
- Trash restore is available for 30 days for tasks, including their attachments, and for reminders. A subtask deleted before its parent disappears from Trash as its own row once the parent is deleted, and is nested under the parent in Trash. Individually deleted attachments cannot be restored. Members and guests see only what they deleted; the owner and admins see public items, not private ones. Guests cannot permanently delete or empty Trash. — [Restore items from the Trash](https://help.clickup.com/hc/en-us/articles/6311742742423-Restore-items-from-the-Trash)
- Closed is the status group for tasks that are fully completed. Complete is the default Closed status, and Closed tasks are hidden until Show closed. Done is a different group: finished enough to clear dependencies and count as complete in Goals, Portfolio Lists, and Home, but still visible, and not overdue. — [Manage task statuses](https://help.clickup.com/hc/en-us/articles/6309452618647-Manage-task-statuses); [Use Done statuses](https://help.clickup.com/hc/en-us/articles/6309517280919-Use-Done-statuses)

#### Notion
- Archive retires a page without deleting it. Archived pages stay accessible, links to them keep working, and they are hidden from database views and from search unless search is filtered to include them. Unarchive is on the banner. Archiving a parent archives its subpages. In a database, archived pages are under Settings → View archived pages. Anyone who can edit the page can archive or unarchive it. — [Archive pages](https://www.notion.com/help/archive-pages)
- Move to Trash is separate. By default a page stays in Trash for 30 days and can be opened and restored, but not edited while it is in Trash. When that period ends, or someone permanently deletes it from Trash, it becomes deleted and is kept another 30 days by default. After that it is permanently deleted and cannot be recovered, including by workspace owners. — [Delete and restore content](https://www.notion.com/help/duplicate-delete-and-restore-content)
- The archive-versus-trash section of that page says to trash a page that is disposable, such as a test page or a duplicate, and to archive a page you still want to keep. — [Delete and restore content](https://www.notion.com/help/duplicate-delete-and-restore-content)

### Inferences
- The stable trio is: a completion flag or status, a reversible hide, and a delete that is harder to do. Trello enforces the order (archive, then delete, and delete does not come back). Linear, ClickUp, Monday.com, and Notion allow delete without a prior archive, and give it a 30-day trash. Notion adds a second 30-day hold after the trash period.
- Cascade that is actually documented: Jira archive cascades to subtasks and restore cascades back. Notion archive cascades to subpages. ClickUp delete of a parent swallows an already-deleted subtask into the parent’s trash row, and a multi-list task is deleted from every list. Linear will not auto-archive a parent while a sub-issue is still open. The other products’ fetched pages do not describe a delete cascade.

### Gaps
- Jira delete recoverability and whether delete removes subtasks, links, or comments were not on the fetched delete pages.
- Asana archive versus delete, and whether completing a task hides it, were not in the rendered API text. The help center did not load.
- Trello, Linear, and Monday.com do not, in the pages above, say that deleting one card deletes children. Absence from those pages is not proof that children survive.
- Monday.com’s archive FAQ and trash article disagree on whether delete is immediate. The trash article’s 30-day rule is the more specific one; the FAQ was not updated to match it in the copies fetched here.

## What other lifecycle states exist?

### Takeaway
Done-versus-still-open is universal, but the extra states are not. Linear has first-class Canceled and a system Duplicate status. Jira separates a Done status from a resolution (why it is done), and allows closed-without-resolved. ClickUp splits Done (visible, not overdue) from Closed (hidden). Monday.com lets a board pick which status labels count as done, up to 40 labels. Notion’s status property has three fixed groups: To-do, In progress, and Complete. Snooze, where it exists, snoozes a notification or an update, not the card, except Linear’s reminder which brings the issue back to your Inbox.

### Cited Findings
#### Linear
- Default status order is Backlog, Todo, In Progress, Done, Canceled. Categories are fixed: Triage (optional inbox), Backlog, Unstarted, Started, Completed, Canceled, and Duplicate. Teams can add and rename statuses inside a category. Duplicate is reserved: marking an issue as a duplicate of another moves it to Duplicate, which cannot be renamed. The duplicate shows a link back to the canonical issue. — [Issue properties](https://linear.app/docs/issue-property)
- Relations include blocked, blocking, related, and duplicate. Merging duplicates is done from the command menu and marks the selected issue as the duplicate. — [Issue properties](https://linear.app/docs/issue-property)
- Completed and Canceled are both “closed” for auto-archive. Auto-close uses a Closed status. — [Delete and archive issues](https://linear.app/docs/delete-archive-issues)
- Snooze is described as a notification feature. Issue reminders reuse that idea so an issue notifies you later. The 2023 changelog says the date picker used for snoozing inbox notifications and Triage issues is the same picker used for reminders. — [Issue Reminders changelog, 31 Jan 2023](https://linear.app/changelog/2023-01-31-issue-reminders)

#### Jira
- Status is the work item’s place in the workflow. Default statuses come from the space template and can be edited or removed. The admin page lists many template-specific statuses and marks several of them as “considered done,” including work stopped, reviewer approved, and reviewer rejected. — [What are work item statuses, priorities, and resolutions?](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issue-statuses-priorities-and-resolutions/)
- Resolution is why a work item was moved to Done, for example Fixed, as distinct from the Done status. Done work items are not required to have a resolution. Atlassian recommends workflows set a resolution automatically when work moves to a Done (green) status, because the Open filter is “no resolution,” reports use resolution, and a resolution set too early can strike through items that are still in progress or to do. — [What is a resolution in Jira?](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-resolution-in-jira/)
- A work item may be closed without being resolved. That is a documented notification event, separate from the resolved event. — [Configure notification schemes](https://support.atlassian.com/jira-cloud-administration/docs/configure-notification-schemes/)
- Splitting a work item creates another work item of the same type. The new item’s status returns to the first step of the workflow, and resolutions are cleared. Estimates, work logs, comments, history, and links are not all copied. — [Create a work item and a subtask](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/)

#### ClickUp
- Status groups are Not started, Active, Done, and Closed. To do and Complete are the default ends of a workflow. Done: still open, dependencies clear, counts as complete in Goals, Portfolio, and Home, no overdue treatment. Closed: totally completed and hidden from most views. — [Manage task statuses](https://help.clickup.com/hc/en-us/articles/6309452618647-Manage-task-statuses); [Use Done statuses](https://help.clickup.com/hc/en-us/articles/6309517280919-Use-Done-statuses)
- There is a notification trigger for when a task is merged. The fetched pages do not describe a Duplicate status. — [Notification settings](https://help.clickup.com/hc/en-us/articles/6325918957335-Notification-settings)
- Inbox notifications can be snoozed. That is a notification control, documented on its own article, not a task status. — [Snooze Inbox notifications](https://help.clickup.com/hc/en-us/articles/15643479240599-Snooze-Inbox-notifications) is listed in the help sitemap; the article body was not fetched. The notification-settings page says notifications can be muted from the avatar. — [Notification settings](https://help.clickup.com/hc/en-us/articles/6325918957335-Notification-settings)

#### Monday.com
- Status labels are per column, up to 40, with custom text. The gray label is the default on new items; the help page recommends leaving it blank. A label that has been used cannot be deleted; it can be deactivated so it is no longer offered. — [The Status Column](https://support.monday.com/hc/en-us/articles/360001269685-The-Status-Column)
- Which labels count as done is a column setting (“define which labels are done”), and deadline mode uses that. — [The Status Column](https://support.monday.com/hc/en-us/articles/360001269685-The-Status-Column); [The Date Column](https://support.monday.com/hc/en-us/articles/360000317520-The-Date-Column)
- No fetched Monday.com page describes a canceled status, a duplicate status, or snoozing the item. The bell snoozes an update. — [How to create alert reminders](https://support.monday.com/hc/en-us/articles/360002725619-How-to-create-alert-reminders)

#### Notion
- The status property has three categories that cannot be removed: To-do, In progress, and Complete. Any number of sub-statuses can be added under them. — [Status property gives clarity on tasks](https://www.notion.com/help/guides/status-property-gives-clarity-on-tasks)
- Duplicate, in the delete help, is given as an example of a page you should trash rather than archive. That is not a duplicate-of relation. — [Delete and restore content](https://www.notion.com/help/duplicate-delete-and-restore-content)

#### Trello
- Complete and incomplete are a card status that can be filtered, separate from which list the card is in. — [Mark a card as complete](https://support.atlassian.com/trello/docs/mark-a-card-as-complete/)
- The fetched Trello pages do not describe canceled, duplicate, or snooze states. Card Repeater’s “cancel the repeat” cancels the schedule, not the card. — [Use the Card Repeater Power-Up](https://support.atlassian.com/trello/docs/using-the-card-repeater-power-up/)

#### Asana
- Besides `completed`, approval tasks have `approval_status`: pending, approved, rejected, or changes requested. Pending is not complete; the other three are complete. Setting completed to true forces approved. — [Create a task](https://developers.asana.com/reference/createtask)

### Inferences
- “Done” is a status or a flag. Only Jira, in this set, adds a required-by-convention reason (resolution) on top of the done status, and only ClickUp and Linear formally split “finished successfully” from another closed outcome (ClickUp Done vs Closed; Linear Completed vs Canceled).
- Duplicate-as-a-state is a Linear behavior. Other products either merge (ClickUp has a merge notification) or leave duplicates as ordinary cards.
- Snooze does not survive as a card state across these products. It snoozes the person’s notification, or a Monday.com update.

### Gaps
- The ClickUp snooze article was identified in the sitemap and not read, so the snooze duration and what it snoozes are not cited from the article body.
- Asana canceled, duplicate, and archive states are not in the fetched schema excerpts.
- Jira’s long status list is template-specific. These notes do not treat “Rejected” or “Won’t do” as a default on every Jira board.
- No fetched page for Trello, Monday.com, or Notion describes a canceled state that is distinct from a custom label or from complete.

## What is the minimum card lifecycle a solid Kanban needs?

### Takeaway
The overlap is four behaviors: a due date, a completion state that is not deletion, a reversible way to get a card off the active board, and a delete that is a different, more deliberate action. A start date and a reminder are each present in most of the set, but not in one shared form. Recurrence, canceled, duplicate, and snooze are real in some products and are not part of the shared minimum.

### Cited Findings
- A due date on the card is documented for Trello, Linear, Jira, Asana (`due_on` / `due_at`), Monday.com, ClickUp, and Notion (a Date property used as the deadline, with an optional end date). — [Trello dates](https://support.atlassian.com/trello/docs/adding-dates-to-cards/); [Linear due dates](https://linear.app/docs/issue-property#due-dates); [Jira due date field](https://support.atlassian.com/jira-software-cloud/docs/add-the-due-date-field-to-your-issues/); [Asana create task](https://developers.asana.com/reference/createtask); [Monday.com Date column](https://support.monday.com/hc/en-us/articles/360000317520-The-Date-Column); [ClickUp due dates](https://help.clickup.com/hc/en-us/articles/6309610317975-Intro-to-due-dates); [Notion date properties](https://www.notion.com/help/database-properties)
- Completion that leaves the card in the system is documented for all seven: Trello’s complete flag, Linear’s Completed category, Jira’s workflow status plus optional resolution, Asana’s `completed` boolean, Monday.com’s done labels, ClickUp’s Done and Closed groups, and Notion’s Complete status group. — [Trello complete](https://support.atlassian.com/trello/docs/mark-a-card-as-complete/); [Linear statuses](https://linear.app/docs/issue-property); [Jira resolution](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-resolution-in-jira/); [Asana create task](https://developers.asana.com/reference/createtask); [Monday.com status](https://support.monday.com/hc/en-us/articles/360001269685-The-Status-Column); [ClickUp statuses](https://help.clickup.com/hc/en-us/articles/6309452618647-Manage-task-statuses); [Notion status](https://www.notion.com/help/guides/status-property-gives-clarity-on-tasks)
- A reversible hide, distinct from delete, is documented for Trello (archive, kept indefinitely, restore from Archived items), Jira (archive, not editable, restore, and it cascades to subtasks), Linear (auto-archive of closed issues, restore from the team archive), Monday.com (archive, restore any time), ClickUp (archive, filter or search back, unarchive), and Notion (archive, unarchive, hidden from views, links still work). — [Trello archive](https://support.atlassian.com/trello/docs/archiving-and-deleting-cards/); [Jira archive](https://support.atlassian.com/jira-software-cloud/docs/archive-an-issue/); [Linear archive](https://linear.app/docs/delete-archive-issues); [Monday.com archive](https://support.monday.com/hc/en-us/articles/115005314609-How-to-archive-and-restore-data); [ClickUp archive](https://help.clickup.com/hc/en-us/articles/6329610622487-Archive-a-task); [Notion archive](https://www.notion.com/help/archive-pages)
- Delete is a separate action in those same six. Trello requires a prior archive and then cannot restore. Linear, ClickUp, and Monday.com keep a 30-day trash. Notion keeps 30 days in Trash and, by default, another 30 days after that. Jira requires Delete permission and a typed confirmation, and offers Archive on the same dialog. — [Trello delete](https://support.atlassian.com/trello/docs/archiving-and-deleting-cards/); [Linear delete](https://linear.app/docs/delete-archive-issues); [ClickUp delete](https://help.clickup.com/hc/en-us/articles/6311358652951-Delete-a-task); [Monday.com trash](https://support.monday.com/hc/en-us/articles/115005312729-The-trash-section); [Notion trash](https://www.notion.com/help/duplicate-delete-and-restore-content); [Jira delete on the board](https://support.atlassian.com/jira-software-cloud/docs/create-edit-and-delete-work-items-on-the-board/)

### Inferences
- The minimum that most of these products actually share is:
  1. A due date on the card.
  2. A completion state that does not destroy the card.
  3. A reversible hide (archive, or an automatic archive of closed cards) so the active board can drop finished work.
  4. A delete that is not the same command as archive, and that is either confirmed or delayed by a trash.
- A start date, or a date range, is in the majority (Trello, Asana, Monday.com, ClickUp, Notion) and is a reasonable next field. It is not in the minimum, because Linear’s properties doc does not include it and the fetched Jira docs do not establish it.
- A reminder attached to the date is also in the majority, but the minimum should not pick a recipient. The products that document one do not agree: watchers, the setter, a person named in an automation, or the user who turned the toggle on.
- Recurrence should not be in the minimum. The products that have it disagree on whether the same card resets, a new card is born when the old one finishes, or a new card is born on a clock from a template.
- Canceled, duplicate, and snooze should not be in the minimum. Canceled and duplicate are first-class in Linear. Jira’s extra fact is a resolution beside the done status. ClickUp’s extra fact is Done (still visible) versus Closed (hidden). Snooze is a notification or an update, not a card state, in the pages that describe it.

### Gaps
- Asana is missing from the archive and delete half of this minimum. The API shows completion and a delete operation, and the help center did not render, so Asana neither confirms nor denies a recoverable archive.
- Jira’s delete dialog distinguishes archive from delete, but the fetched pages do not say whether delete can be undone. The minimum above therefore treats Jira as evidence for “delete is a different action,” not as evidence for a trash.
