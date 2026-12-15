# Implement Roving `tabindex` or `aria-activedescendant` for Composite Widgets

Complex widgets (tabs, toolbars, menus, listboxes, treeviews, radio groups, grids) must occupy a single `Tab` stop and navigate internal items with Arrow keys, `Home`, and `End`.

## Why

Putting `tabIndex={0}` on every item in a 50-item toolbar or listbox forces keyboard users through 50 Tab presses just to pass the widget.

## Rule

- Use **roving `tabindex`** (active item gets `tabIndex={0}`, inactive items get `tabIndex={-1}`, Arrow keys move both active state and DOM focus) for tabs, toolbars, menus, and radio groups.
- Use `aria-activedescendant` when DOM focus must remain on a text input (such as a combobox or `Cmd+K` command palette).
- Match arrow orientation to visual layout (`ArrowLeft`/`ArrowRight` for horizontal tabs/toolbars, `ArrowUp`/`ArrowDown` for vertical menus/lists) and respect RTL directionality.
