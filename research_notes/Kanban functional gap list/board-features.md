# Board-level Kanban features

Live official help pages, read 1 December 2026. Functional behavior only. Asana’s help article resolved but did not return body text, so Asana is a gap rather than a comparison point. Every concrete claim below is tied to a primary doc.

## What can a board be filtered by, and are filters saved?

### Takeaway

All six products with readable docs can narrow a board by person and by a status- or label-like field, and all can narrow by date and by text, but “saved” means four different things: a named view, a board-level JQL setting, a personal filter that sticks until cleared, or a per-view setting that is either shared or private.

### Cited Findings

#### Notion

- Notion filters a database view by a property you choose. View settings include Filter (“criteria based on property values”), and the documented property types that can carry those values include Text, Select, Multi-select, Status, Date, and Person. Person is described as tagging someone “for assigning tasks.” — [Database properties](https://www.notion.com/help/database-properties); [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts)
- A filter can be saved for everyone on that view, or left as a filter that applies only to you. The same choice exists for sorts. Advanced filters combine conditions with AND and OR and nest up to three layers. — [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts)
- Board view itself is described as showing “exactly what you want to see via filters, sorts, and custom database properties.” — [Board view](https://www.notion.com/help/boards)

#### Trello

- Trello’s board filter finds cards by labels, members, due dates, and keywords. The filter stays in place until dismissed, including after leaving the board or switching to another view such as Calendar. It also remains after refresh or logout until cleared. — [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/)
- The same article says there are “5 filter categories” and then names six: keyword, members, card status, due date, labels, and activity. Card status options named on the page are “Marked as complete” and “Not marked as complete.” Keyword search matches text in the card name or a custom field; quoted text is an exact phrase, unquoted text matches any word. — [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/)
- Any match is OR inside a category and AND across categories: two members and two labels return cards that have either member and either label. Exact match requires every selected option in each category. Shortcut `q` filters to your own cards. Clearing is `x` or Clear filters. — [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/)
- Trello’s own distinction: board filters limit cards on one board; search finds cards across boards. A separate help topic is “Save search queries,” described only as saving queries so they can be reopened. That is search, not the board filter. — [Search, filter, and custom views](https://support.atlassian.com/trello/docs/search-filter-and-custom-views/)

#### Linear

- Linear filters narrow issue views by assignee, status, labels, projects, cycles, and more. The filter menu supports several filters at once, AND/OR groups, and natural-language “Filter with AI.” — [Filters](https://linear.app/docs/filters)
- Documented filter categories and quick filters include Team, Status, Assignee (username), Created by, Priority (named values such as High and Low), Labels (label or label group), Content (no quick filters), Cycle (Active, Upcoming), Project, Subscriber, Relations, date properties (created, completed, canceled, and others, including Today and Yesterday), Links, and Milestone. — [Filters](https://linear.app/docs/filters)
- Applied main filters are written into the browser URL and can be shared by copying that URL. View options, quick filters, and Insights filters are not included in the URL. — [Filters](https://linear.app/docs/filters)
- A filtered board or list can be saved as a custom view (`Option/Alt V` or the Save view control, which appears after at least one filter). Saved views can be shared, favorited, duplicated, and given an owner. A Today or Yesterday filter on a saved view keeps rolling forward; the view keeps the creator’s time zone. Saved initiative views are an Enterprise feature. — [Custom views](https://linear.app/docs/custom-views)

#### Jira

- A company-managed board is backed by a saved work-item filter (JQL). Creating a Scrum or Kanban board “from an existing Saved Filter” requires a filter you own or one shared with you. The board is available to users who can access that filter. The board’s saved filter can later be swapped in board settings. — [Create a board based on filters](https://support.atlassian.com/jira-software-cloud/docs/create-a-board-based-on-filters/); [Change board filters for a company-managed board](https://support.atlassian.com/jira-software-cloud/docs/change-board-filters-for-a-company-managed-board/)
- Custom filters (the renamed quick filters) are extra saved JQL on a Scrum or Kanban board, used to switch work types or show a team-specific slice of a shared backlog. Configuring them requires a space admin or a board admin. Defaults are “Only my work items” (`assignee = currentUser()`) and “Recently updated” (`updatedDate >= -1d`). Admins add name, JQL, and optional description; filters can be reordered, deleted, and shown as buttons. Sample JQL includes `assignee in membersOf("bugfix")` and `savedfilter = "My Filter"`. — [Configure custom filters](https://support.atlassian.com/jira-software-cloud/docs/configure-quick-filters/)
- A company-managed Kanban board can also store a sub-filter, more JQL that refines the board filter. The documented example is keeping done items visible until release or sprint completion. The sub-filter also changes what reports show. — [Add a sub-filter to a company-managed kanban board](https://support.atlassian.com/jira-software-cloud/docs/add-a-sub-filter-to-a-company-managed-kanban-board/)
- JQL fields that a board filter, custom filter, or sub-filter can use include assignee (user name, id, or email), labels, priority (name or id), due date (calendar date, or relative weeks and days), summary text, and custom fields by name or id. Text custom fields use Jira text search. The `text ~` operator searches summary, description, and free-text custom fields. — [JQL fields](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/)

#### Monday.com

- Monday board filters are a search bar, a person filter, quick suggested filters, and advanced rules. Search runs over columns you check, with a maximum of 50 columns. The person filter shows items assigned through the People column, and also matches the Last Updated and Creation Log columns. — [The Board Filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters)
- Quick filters and advanced filters are on the Standard plan and above. Advanced filters pick a column, a condition, and a value, and combine conditions with AND or OR, including nested groups. They can target parent columns and subitem columns. A dynamic People filter shows each viewer only their own items, with the explicit exception that items assigned to a team do not appear. — [The Board Filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters); [Advanced board filters](https://support.monday.com/hc/en-us/articles/25722908508946-Advanced-board-filters)
- AI text-to-filter, inside advanced filters, accepts a prompt and replaces the view’s existing filter. Column types listed for that AI path are Status, Date, Person (multiple people), Text, Dropdown, Groups, Item name, Numbers, and Connect Boards. — [Advanced board filters](https://support.monday.com/hc/en-us/articles/25722908508946-Advanced-board-filters)
- A configured filter is saved with “Save to this view,” which names a view. The advanced-filter article also has “Save as new view.” Clear all removes the filter; a saved filtered view is deleted from the view’s menu. Mirror columns that themselves display another Mirror column are excluded from search and filters. — [The Board Filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters); [Advanced board filters](https://support.monday.com/hc/en-us/articles/25722908508946-Advanced-board-filters)

#### ClickUp

- Board-view filters include status, due date, start date, date created, date updated, date closed, duration, priority, tags (any, all, or none), assigned comments, recurring, assignee, follower, creator, dependencies, archived, time estimated, time logged, custom fields (including private ones, and text contains / does not contain), last status change, and custom relationships. The general task-filter list adds location (Space, Folder, Subfolder, List), task type, status-is-closed, and Sprint Points when that ClickApp is on. — [Filter tasks in Board View](https://help.clickup.com/hc/en-us/articles/6310208036503-Filter-tasks-in-Board-View); [Use filters to search tasks](https://help.clickup.com/hc/en-us/articles/6308875427223-Use-filters-to-search-tasks)
- Assignee filters include a Me Mode that follows the signed-in person. Filters combine with And/Or and nested groups. Some filters vary by plan; the base set above is documented as available on every plan without a ClickApp, except Sprint Points and other ClickApp-backed filters. — [Use filters to search tasks](https://help.clickup.com/hc/en-us/articles/6308875427223-Use-filters-to-search-tasks)
- Board view also has a search box. In List, Board, and Table view it can search task name, description, custom fields that are on the view, and task IDs. — [Use filters to search tasks](https://help.clickup.com/hc/en-us/articles/6308875427223-Use-filters-to-search-tasks)
- The board-filter article says filtering options and favorite views can be saved and reopened. Due-date filters can be saved as a view so relative ranges such as “next week” stay current. Changing a view prompts to Save; Autosave stores later changes. Creating a view can mark it private. — [Filter tasks in Board View](https://help.clickup.com/hc/en-us/articles/6310208036503-Filter-tasks-in-Board-View); [Use filters to search tasks](https://help.clickup.com/hc/en-us/articles/6308875427223-Use-filters-to-search-tasks); [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view)

#### Asana

- `https://help.asana.com/s/article/board-view` returns the Asana Help Center shell. A reader fetch of that URL ended on “Loading” with a CAPTCHA / not-fully-loaded warning and no article body. Guessed article slugs for filters, project views, and saved views returned 404. — [Board view](https://help.asana.com/s/article/board-view)

### Inferences

- “Saved filter” is shared as an idea and not as a mechanism. Notion, Linear, Monday.com, and ClickUp store filters on a named view. Jira stores them as board configuration (the board’s saved filter, admin-defined custom filters, and a Kanban sub-filter). Trello stores the current filter on the board for that user until they clear it, and the docs do not describe naming that filter or publishing it as a view.
- Custom fields are a first-class filter in ClickUp, Jira (any JQL custom field), Monday.com (whatever column the advanced filter can target), and Notion (whatever property the view can filter). Trello’s documented custom-field behavior is text match inside the keyword box, not a separate facet. Linear’s filters page does not list a custom-field filter.
- A “current user” assignee filter is explicit in Jira (`currentUser()`), ClickUp (Me Mode), and Monday.com (dynamic People filter). Trello has a shortcut that filters to your cards. Linear documents filtering by a chosen username, not a separate “me” token, on the filters page.

### Gaps

- Asana: no readable primary page for filter fields or whether filters are saved.
- Trello: the filter article names due date and activity as categories but does not list their option values in text. The sentence that says there are five categories names six.
- Trello “Save search queries” is a separate topic. The guessed article URL 404ed, so this pass only has the category blurb, not the save behavior.
- Linear: the filters page does not say whether workspace-defined custom fields on issues can be filtered.
- Jira: a nav label “Save and share views in Jira” appears beside board docs, but the guessed URLs 404ed, so this pass cannot say whether that feature saves filters separately from board settings.
- Monday.com: the advanced-filter article points at a condition legend for common columns, and that legend did not come through as text, so the exact operators per column type are not listed here.

## What is a saved view versus a board? Can one data set have multiple board views with different filters, grouping, or column sets?

### Takeaway

Notion, Monday.com, ClickUp, and Linear treat the board as one layout of a larger data set and let that data set have many saved views. Trello’s board is the data set; its “views” are other layouts of the same lists. Jira’s board is itself a saved filter plus board settings, so a different filter or column mapping is another board, not another view of the same board.

### Cited Findings

#### Notion

- A Notion database is viewed in more than one way. Adding a view is the `+` next to the database or current view; Board is one layout among Table, Board, Calendar, Gallery, Chart, and others. Each view has its own settings, and those settings are not copied to other views automatically. Per-view settings include property visibility, filter, sort, group, and sub-group. Views can be renamed, duplicated, deleted, reordered, and linked. — [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts)
- A new board groups by Status if that property exists; otherwise by a select, person, multi-select, or relation property; if none of those exist, Notion creates a Status property. The group property can be changed. Groups can be hidden per board, and hidden groups are listed in that view’s Group settings. — [Board view](https://www.notion.com/help/boards)
- The same database can therefore hold two board views that differ in filter, group property, sub-group, which groups are hidden, and which properties are visible. — [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts); [Board view](https://www.notion.com/help/boards)

#### Trello

- The documented “custom views” of a Trello board are other layouts of that board’s cards: Calendar, Dashboard, Map, Table (“a filterable list”), and Timeline, plus workspace-level calendar, table, and views across boards. — [Search, filter, and custom views](https://support.atlassian.com/trello/docs/search-filter-and-custom-views/)
- The board filter persists when you switch among those views. The filter article does not describe saving several named filter configurations, or giving each one its own set of lists. — [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/)

#### Linear

- A custom view is a durable filtered view of issues, projects, or initiatives. It can be saved from a filtered board or list, shared at workspace or team scope, and attached beside a team’s default issue views (All Issues, Active, Backlog). — [Custom views](https://linear.app/docs/custom-views)
- Display options on a view choose board versus list, grouping, sub-grouping, ordering, empty groups, and which properties show on the card. They can stay personal, or be “Set as default” for everyone opening that view. Reset returns to the saved default. Board layout cannot be made the universal default for the whole workspace; it can be the default for one view. — [Display options](https://linear.app/docs/display-options); [Board layout](https://linear.app/docs/board-layout)
- Board and list on the same view do not keep separate orderings. Hiding a column is a board action; the equivalent hide on a list is a filter, and that filter can be made permanent by saving a custom view. — [Board layout](https://linear.app/docs/board-layout)
- Nearly all views can use board layout. Triage and Inbox cannot. — [Board layout](https://linear.app/docs/board-layout)

#### Jira

- Creating a company-managed board from a saved filter is how one Jira filter becomes a board, and the same flow is required for an additional board in a team-managed project, because team-managed projects do not support creating extra boards from inside the project. One board can cover multiple spaces when the filter does. — [Create a board based on filters](https://support.atlassian.com/jira-software-cloud/docs/create-a-board-based-on-filters/)
- Single-space boards use a new board experience. If the filter is changed so the board includes more than one space, the board returns to the classic experience. — [Change board filters for a company-managed board](https://support.atlassian.com/jira-software-cloud/docs/change-board-filters-for-a-company-managed-board/); [Create a board based on filters](https://support.atlassian.com/jira-software-cloud/docs/create-a-board-based-on-filters/)
- Columns are board settings on company-managed boards: add, rename, delete, reorder, and map one or more workflow statuses onto each column. Unmapped statuses hide those work items on the board and the backlog. Admins configure this. The columns page says the new company-managed board configures columns the same way team-managed software boards and business boards do. — [Configure columns](https://support.atlassian.com/jira-software-cloud/docs/configure-columns/)
- Custom filters and swimlanes are also board settings, not a stack of personal saved layouts. — [Configure custom filters](https://support.atlassian.com/jira-software-cloud/docs/configure-quick-filters/); [Configure swimlanes](https://support.atlassian.com/jira-software-cloud/docs/configure-swimlanes/)

#### Monday.com

- A Monday board has a views bar. You add a view from that bar, up to 100 views per board. Listed types include Table, Gantt, Timeline, Files Gallery, Map, Workload, Chart, Calendar, Form, Kanban, Cards, and Pivot Boards. Kanban is added onto the board; it is not a separate data set. — [The board views](https://support.monday.com/hc/en-us/articles/360001267945-The-board-views); [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)
- Owners can pin views. View order is saved per person. Lock view (Pro and Enterprise) stops others from editing a view, including one filtered for a specific need; board owners and account admins can still edit a locked view. Owners can hide the main table so other people land on another view. — [The board views](https://support.monday.com/hc/en-us/articles/360001267945-The-board-views)
- Saving a filter or a Group by uses “Save to this view” or “Save as new view,” which adds a named view on that board. — [The Board Filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters); [Group your board by anything](https://support.monday.com/hc/en-us/articles/4452237638546-Group-your-board-by-anything)
- A Kanban view has its own settings: which Status column supplies the columns, which of those labels are hidden, which columns appear on the card, and an optional Divide by. — [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)

#### ClickUp

- ClickUp views are attached to a location in the hierarchy. Every Space, Folder, Subfolder, and List starts with a List view and a Board view. More views are added from the Views bar, including another Board. A Board view can also be created from Everything down to a single List. — [Intro to views](https://help.clickup.com/hc/en-us/articles/6329880717719-Intro-to-views); [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view)
- A Board view has its own name, privacy, pin state, group field, filters, and customize settings. Views can be protected, required, or set as the default for that location. Private views can be shared with people in the workspace or by link. — [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view); [Intro to views](https://help.clickup.com/hc/en-us/articles/6329880717719-Intro-to-views); [Customize Board view](https://help.clickup.com/hc/en-us/articles/35342044832279-Customize-Board-view)

### Inferences

- “Multiple board views of one data set” is true for Notion (many board views of one database), ClickUp (many Board views of one location), Linear (many custom views, each able to be a board, with display options defaulted per view), and Monday.com (many views on one board, Kanban among them, plus saved filter and Group by views). The Monday docs do not explicitly say two Kanban views keep independent Divide-by settings; they do say each added view is its own view and that Kanban settings are opened from that view.
- Trello and Jira do not match that pattern. Trello’s extra views change layout, not the list structure. Jira expresses a different slice or a different status-to-column map by creating or reconfiguring a board.

### Gaps

- Asana: the board-view article body did not load, so saved views versus projects are unknown from this pass.
- Jira “Save and share views” page was not retrievable, so a newer per-board saved-layout feature may exist and is not confirmed here.
- Trello: no retrieved page describes multiple named board layouts with different list sets.
- Monday.com: no sentence was found that explicitly says two Kanban views on one board store different Divide-by or hidden-column settings. That is inferred from per-view settings, not quoted.

## Do they have swimlanes, and what can a swimlane group by?

### Takeaway

A second, horizontal grouping exists in Notion, Linear, Jira, Monday.com, and ClickUp. Only Jira and Monday.com use the word swimlane in the current feature docs; Linear uses it for the same row behavior. Trello’s retrieved docs do not describe one. Jira is the specialist: admin-only, company-managed, and the row can be a JQL query, an assignee, a parent issue, or a space rather than a free choice of any field.

### Cited Findings

#### Jira

- The swimlanes page is explicitly for company-managed spaces. A swimlane is a horizontal categorization of work items. Configuring it requires a space admin or board admin. — [Configure swimlanes](https://support.atlassian.com/jira-software-cloud/docs/configure-swimlanes/)
- The method dropdown is Queries, Stories, Assignees, Epics, Spaces, or No Swimlanes. Stories means one parent work item per lane containing its subtasks, with items that have no subtasks below. Assignees means one assignee per lane, with unassigned items placed above or below. Epics means one parent work item (epic by default) per lane; parents outside the board filter are hidden; lane order follows epic order on the backlog. Spaces means one space per lane. No Swimlanes removes horizontal categorization on a Kanban board and on the Active sprints view of a Scrum board. — [Configure swimlanes](https://support.atlassian.com/jira-software-cloud/docs/configure-swimlanes/)
- Query swimlanes are one JQL query each. Defaults are Expedite (`priority = Blocker`) and an undeletable Everything Else lane. Docs say further lanes can map other Priority values or another field. Examples given are component, `due <= "24h"`, and priority. `ORDER BY` in the JQL is ignored; lanes order by rank. There is no swimlane method named label, sprint, or priority; those are expressed as queries. — [Configure swimlanes](https://support.atlassian.com/jira-software-cloud/docs/configure-swimlanes/)

#### Linear

- Current board docs: board and list views can show an extra dimension, “lanes or rows on a board view, commonly known as swimlanes.” The examples named are teams, cycles, assignee, lead, initiative, and project health, “to name a few.” Creating them is display options, grouping by Rows. Shortcut `T` collapses a swimlane. — [Board layout](https://linear.app/docs/board-layout)
- Display options say sub-grouping is available in lists and on boards as rows, and that board rows are the swimlane-style structure. The same page says parent-issue grouping and sub-grouping are available only in board layout. — [Display options](https://linear.app/docs/display-options)
- The 3 April 2024 changelog introduced swimlanes as rows on the board, naming teams, projects, assignees, and other properties, created from display options by grouping by Rows. — [Swimlanes changelog](https://linear.app/changelog/2024-04-03-swimlanes)

#### Notion

- Board view has sub-groups: a second layer of groups inside the first. You pick the property in view settings under Sub-groups. The views article’s example is status groups sub-grouped by priority. Notion’s pages do not call this a swimlane. — [Board view](https://www.notion.com/help/boards); [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts)

#### Monday.com

- Kanban settings include Divide by. The documented values are the board’s groups, a Status column, or a Connect Boards column. After a Divide by is chosen, empty groups can be hidden, and the help text calls the remaining rows swim-lanes. — [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)
- The Kanban column axis is separate and is not a general swimlane axis: cards are generated only from labels of a Status column. — [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)

#### ClickUp

- Board subgroups put tasks into rows by a second field. The article’s examples are status columns with priority rows, status columns with team rows, and timeline columns with squad rows. Setup is Group, then Add subgroup, then a grouping option. The field used for columns is grayed out in the row menu, and choosing it swaps axes. ClickUp does not call subgroups swimlanes in that article. Subgroups are on every plan. Guests with edit or full permission can add them. — [Use subgroups in Board view](https://help.clickup.com/hc/en-us/articles/8352728309271-Use-subgroups-in-Board-view)
- The grouping options documented for a Board view are Status, Assignees, Priority, Tags, Due date, Task type, and Custom Field. Customize says groups are the columns, and points to the subgroups article for the second axis. — [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view); [Customize Board view](https://help.clickup.com/hc/en-us/articles/35342044832279-Customize-Board-view)

#### Trello

- The board-filter article and the search/filter/views index do not describe swimlanes, rows, or a second group-by. — [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/); [Search, filter, and custom views](https://support.atlassian.com/trello/docs/search-filter-and-custom-views/)

### Inferences

- Assignee lanes are first-class in Jira (Assignees method) and Linear (assignee is a named row example). ClickUp can put Assignees on the row axis because subgroups reuse the group-by list and the docs’ “team rows” example is consistent with that, but the word used in the setup steps is “grouping option,” not “assignee.”
- Epic or parent lanes are first-class in Jira (Epics method, and Stories for parent-plus-subtasks). Linear’s parent-issue grouping is board-only. Notion, Monday.com, and ClickUp do not document an epic swimlane. Monday.com’s closest documented row source is a Connect Boards column, which can point at another board’s items.
- Priority lanes are a documented example in Notion (sub-group by priority) and ClickUp (status by priority). In Jira, priority is a query (`priority = Blocker` is the default Expedite lane), not its own method. Linear’s board-layout swimlane examples do not include the word priority; priority is documented as a column grouping.
- Label lanes are not a named swimlane method in Jira. Linear documents Label and Label group as column groupings and does not repeat them in the swimlane example list. ClickUp tags are a group-by option and therefore available as the other axis. Monday.com Divide by can be a Status column, not a free label column.
- Sprint lanes: Jira does not list sprint as a swimlane method. Linear’s cycle is the documented sprint-like row example. ClickUp’s enumerated group fields do not include sprint; Sprint Points are a filter.

### Gaps

- Asana: no readable doc, so swimlanes are unknown.
- Trello: absence is only as far as the filter and views pages that were retrieved. A power-up or an unretrieved page could add rows.
- Jira team-managed swimlanes: the swimlanes page does not apply to team-managed spaces, and the guessed team-managed page URLs 404ed.
- Linear: the display-options sentence “Parent issue grouping and sub-grouping are available only in board layout” can be read as “all sub-grouping is board-only,” which conflicts with the previous sentence on that page (“Sub-grouping is available in lists and boards”) and with the board-layout page (list views also have the extra dimension). The row-property list is “to name a few,” not a closed list.
- ClickUp: the subgroup article does not reprint the seven group fields. The closed list is on the create-a-board article. “Team rows,” “timeline columns,” and “squad rows” are examples, not extra named fields.
- Notion: sub-group does not publish an allow-list of property types. See the relation/formula contradiction in the next section.

## What other grouping axes exist besides the column (status) axis?

### Takeaway

Status is the default column in Notion, Linear, Jira, Monday.com Kanban, and ClickUp, and it is not the only column axis except on Monday.com’s Kanban view and, in a different way, on Jira and Trello. Jira columns are always workflow statuses. Trello columns are lists on the board. Notion, Linear, and ClickUp can turn assignee, priority, labels, dates, or custom fields into the columns. Monday.com’s separate Group by does that for the table, while Kanban columns stay on a Status column.

### Cited Findings

#### Notion

- Board columns are the values of the property you group by. Docs say that can be status, assignee, priority, “and more,” and the setup path names status, select, person, multi-select, and relation. Group settings can hide empty groups, reorder groups, and hide individual groups. — [Board view](https://www.notion.com/help/boards); [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts)
- The same board article’s FAQ says grouping by a relation or a formula property is “not currently” supported. That contradicts the setup paragraph, which lists relation as a fallback group property. — [Board view](https://www.notion.com/help/boards)
- Sub-group is the second axis, independent of which property the columns use. — [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts)

#### Trello

- Retrieved docs do not describe grouping cards by a property. Lists are the board’s columns. Filters hide cards; they do not rebuild columns. Table, Calendar, Timeline, Map, and Dashboard are other layouts, not other group-bys of the lists. — [Search, filter, and custom views](https://support.atlassian.com/trello/docs/search-filter-and-custom-views/); [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/)

#### Linear

- Board views default to grouping by Status. Column grouping can be changed to Project, Priority, Cycle, Label, Label group, SLA status, “and more.” — [Board layout](https://linear.app/docs/board-layout)
- The display-options list for grouping issues is status, assignee, project, priority, cycle, label, parent issue, team, customer, release, and SLA status. No grouping removes categories. Focus is an additional grouping only on My Issues. Project and initiative views group by lead, member, status, health, start date, and target date; project views can also group by initiative. — [Display options](https://linear.app/docs/display-options)
- Dragging between groups writes the destination group’s properties onto the issue. Manual order on a board is shared with everyone, not stored per user. Empty groups can be shown. Columns can be hidden without ungrouping; hidden columns remain a drop target. — [Display options](https://linear.app/docs/display-options); [Board layout](https://linear.app/docs/board-layout)

#### Jira

- Columns represent workflow status. Defaults are To Do, In Progress, and Done on a Scrum board, and Backlog, Selected for Development, In Progress, and Done on a Kanban board. Several statuses can be mapped onto one column. Columns can be renamed and reordered without becoming a different field. — [Configure columns](https://support.atlassian.com/jira-software-cloud/docs/configure-columns/)
- The other axes on a company-managed board are the swimlane methods in the previous section, not a replacement for the status columns. — [Configure swimlanes](https://support.atlassian.com/jira-software-cloud/docs/configure-swimlanes/)
- Column constraints (min/max, optionally excluding subtasks) are a further column behavior. They count work items even when a custom filter hides some of them. — [Configure columns](https://support.atlassian.com/jira-software-cloud/docs/configure-columns/)

#### Monday.com

- Kanban columns come only from a Status column’s labels. The article says other column types are not yet used to generate those cards. Individual status labels can be hidden. Column order can be changed by dragging. Each Kanban column can have a task limit. — [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)
- Divide by is the Kanban row axis: board groups, Status, or Connect Boards. — [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)
- A separate Group by control rearranges the board’s groups by a chosen column and can be saved as a new view. Supported column types listed are Status, Rating, Date, Text, Numbers, Timeline, Connect Boards, People, Dropdown, Mirror, and Formula. People, Connect Boards, and Dropdown must be limited to one value. Mirror follows the connected board’s one-item limit. Group by can create up to 500 groups. The priority example is grouping on a Status or Rating column. — [Group your board by anything](https://support.monday.com/hc/en-us/articles/4452237638546-Group-your-board-by-anything)

#### ClickUp

- Board columns are whatever the Group control is set to: Status, Assignees, Priority, Tags, Due date, Task type, or Custom Field. The intro to views still describes Board as visualizing tasks by status and moving them through a workflow; the create-a-board article is the one that lists the other axes. — [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view); [Intro to views](https://help.clickup.com/hc/en-us/articles/6329880717719-Intro-to-views)
- Subgroups are the second axis, using another of those grouping options. Empty columns can be collapsed. A task created in a column takes that column’s status when the board is grouped that way; the create-a-board article states the new task adopts “the status of the Board in which it was created.” — [Use subgroups in Board view](https://help.clickup.com/hc/en-us/articles/8352728309271-Use-subgroups-in-Board-view); [Customize Board view](https://help.clickup.com/hc/en-us/articles/35342044832279-Customize-Board-view); [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view)

### Inferences

- Three column models show up. Property columns: Notion, Linear, and ClickUp retarget the columns at assignee, priority, label/tag, date, or a custom field. Status columns with a separate row axis: Jira, and Monday.com Kanban. Structural columns: Trello lists, which are not a field of the card.
- Monday.com is easy to misread. Kanban cannot group columns by person or priority. The table Group by can, including People and a priority-like Status or Rating, and that grouping is saved as a view. Those are different features.
- Jira’s “other axis” does not change what a column means. It adds rows. Mapping several statuses into one column is the only documented way to change the column set without changing the filter.

### Gaps

- Asana: unknown.
- Notion: the relation-grouping contradiction is unresolved in the docs. Formula grouping is stated as unsupported. The sub-group property allow-list is not published.
- Monday.com Group by: the article does not say whether that control also re-groups a Kanban view or only the table’s groups. It is written as a board-level Group by that is saved as a view.
- ClickUp: the create-in-column sentence talks about adopting a status even though columns can be a non-status field. The article does not say what is written onto the task when the board is grouped by assignee or priority.
- Linear: “and more” on the board-layout page means the column-axis list there is not closed. The longer list is on the display-options page.

## Which of these are shared by most products, and which are specialist?

### Takeaway

Shared across the six readable products: filter by person, by a label- or status-like value, by date, and by text, plus some way to keep that filter. Shared across five: a second grouping axis (everyone except Trello). Specialist: Jira’s admin query/epic/assignee/space swimlanes, Monday.com’s status-only Kanban columns, Trello’s list-columns and unnamed sticky filter, and Jira’s “another board” instead of “another view.”

### Cited Findings

- Person filter: Notion Person property, Trello members, Linear assignee, Jira `assignee` and `currentUser()`, Monday.com person filter, ClickUp assignee. — [Database properties](https://www.notion.com/help/database-properties); [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/); [Filters](https://linear.app/docs/filters); [JQL fields](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/); [The Board Filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters); [Use filters to search tasks](https://help.clickup.com/hc/en-us/articles/6308875427223-Use-filters-to-search-tasks)
- Label- or status-like filter: Notion Select, Multi-select, and Status; Trello labels and card status; Linear status, labels, and priority; Jira labels, priority, and status via JQL; Monday.com any filtered column, including Status; ClickUp status, tags, and priority. — [Database properties](https://www.notion.com/help/database-properties); [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/); [Filters](https://linear.app/docs/filters); [JQL fields](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/); [Advanced board filters](https://support.monday.com/hc/en-us/articles/25722908508946-Advanced-board-filters); [Filter tasks in Board View](https://help.clickup.com/hc/en-us/articles/6310208036503-Filter-tasks-in-Board-View)
- Date filter: Notion Date property, Trello due date category, Linear date filters, Jira due field, Monday.com Date column in advanced and AI filters, ClickUp due, start, created, updated, and closed. — [Database properties](https://www.notion.com/help/database-properties); [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/); [Filters](https://linear.app/docs/filters); [JQL fields](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/); [Advanced board filters](https://support.monday.com/hc/en-us/articles/25722908508946-Advanced-board-filters); [Filter tasks in Board View](https://help.clickup.com/hc/en-us/articles/6310208036503-Filter-tasks-in-Board-View)
- Text filter: Notion Text property, Trello keyword on card name or custom field, Linear Content category, Jira summary and `text ~`, Monday.com search bar and Text column, ClickUp task name, description, and custom-field search. — [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts); [Filtering for cards on a board](https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/); [Filters](https://linear.app/docs/filters); [JQL fields](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/); [The Board Filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters); [Use filters to search tasks](https://help.clickup.com/hc/en-us/articles/6308875427223-Use-filters-to-search-tasks)
- Named saved views over one data set, with their own filters: Notion database views, Linear custom views, Monday.com saved filter and Group by views plus up to 100 board views, ClickUp views on a hierarchy location. — [Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts); [Custom views](https://linear.app/docs/custom-views); [The board views](https://support.monday.com/hc/en-us/articles/360001267945-The-board-views); [Intro to views](https://help.clickup.com/hc/en-us/articles/6329880717719-Intro-to-views)
- A second grouping axis: Notion sub-groups, Linear rows, Jira swimlanes, Monday.com Kanban Divide by, ClickUp subgroups. — [Board view](https://www.notion.com/help/boards); [Board layout](https://linear.app/docs/board-layout); [Configure swimlanes](https://support.atlassian.com/jira-software-cloud/docs/configure-swimlanes/); [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View); [Use subgroups in Board view](https://help.clickup.com/hc/en-us/articles/8352728309271-Use-subgroups-in-Board-view)
- Columns that can be something other than status: Notion group-by property, Linear grouping properties, ClickUp Group field list, Monday.com Group by on supported columns. Not on the Kanban/board column axis: Jira status columns, Monday.com Kanban status labels, Trello lists. — [Board view](https://www.notion.com/help/boards); [Display options](https://linear.app/docs/display-options); [Create and share a Board view](https://help.clickup.com/hc/en-us/articles/6310080798615-Create-and-share-a-Board-view); [Group your board by anything](https://support.monday.com/hc/en-us/articles/4452237638546-Group-your-board-by-anything); [Configure columns](https://support.atlassian.com/jira-software-cloud/docs/configure-columns/); [The Kanban View](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View)

### Inferences

- Most of this set, meaning at least five of the six readable products, share person, label/status, date, and text filters, and share some persistence of that filter. Five share a row axis. Four (Notion, Linear, Monday.com, ClickUp) share the model “one data set, many saved views, more than one of them can be a board or a saved slice.”
- Jira swimlanes are specialist in implementation, not in the mere existence of rows. They are company-managed, admin-configured, and limited to queries, parent/subtask, assignee, epic parent, space, or none, with a mandatory catch-all query lane. Epic lanes and space lanes have no equivalent in the other retrieved docs. Query lanes are also how Jira expresses priority, due date, and component as rows.
- Monday.com Kanban is specialist in the other direction: the column field is locked to Status, while Divide by is a short list (groups, Status, Connect Boards). The general “group by anything” feature is real, and it is not the Kanban column control.
- Trello is specialist in treating lists as the columns and in persisting one unnamed personal filter across logout and across Calendar and the other layouts, without a documented named board view that stores its own filter and column set.
- Jira is specialist in using another board, built from another saved filter and its own column map, where Notion, ClickUp, Linear, and Monday.com would add a view.
- Smaller specialist details worth keeping: Monday.com’s single dynamic People view that changes with the viewer, and the team-assignment exception; Jira’s Kanban sub-filter that also changes reports; Linear’s rule that board and list on one view share ordering, and that view options are not part of the shared filter URL; ClickUp’s Me Mode and the rule that some active filters stamp their values onto newly created tasks.

### Gaps

- Asana could not be scored. The help URL exists and the article body did not render, so Asana may or may not match the majority pattern.
- “Most” here is five or six of the products whose docs were readable. It is not a claim about the whole market, and it is not a claim about Asana.
- Jira’s unread “Save and share views” page could move Jira toward the saved-view majority. Team-managed swimlane behavior is also unread.
- Plan gates that cut features off for some customers, and that should not be described as universal even inside one product: Monday.com quick filters, advanced filters, and AI text-to-filter are Standard and above; locking a Monday.com view is Pro and Enterprise. Linear saved initiative views are Enterprise. ClickUp Sprint Points filters require that ClickApp, and the filters article says some options vary by plan. Jira swimlanes, custom filters, and column editing require a board or space admin on company-managed boards.
