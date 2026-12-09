import type { ScopeType } from "../desk";

export type DeskScope = { scopeType: ScopeType; scopeId: string; label: string };

export function scopeForPath(pathname: string): DeskScope {
  if (pathname === "/calendar" || pathname.startsWith("/calendar/")) {
    return { scopeType: "calendar", scopeId: "global", label: "Calendar" };
  }
  if (pathname === "/focus" || pathname.startsWith("/focus/")) {
    return { scopeType: "focus", scopeId: "global", label: "Focus" };
  }
  if (pathname === "/boards" || pathname.startsWith("/boards/")) {
    return { scopeType: "board", scopeId: "global", label: "Boards" };
  }
  if (pathname === "/library" || pathname.startsWith("/library/")) {
    return { scopeType: "book", scopeId: "global", label: "Library" };
  }
  if (
    pathname === "/lyceum" ||
    pathname.startsWith("/lyceum/") ||
    pathname.startsWith("/writing-desk")
  ) {
    return { scopeType: "draft", scopeId: "global", label: "Lyceum" };
  }
  return { scopeType: "home", scopeId: "global", label: "Home" };
}

export function itemScope(scopeType: DeskScope["scopeType"], scopeId: string, label: string): DeskScope {
  const id = scopeId.trim();
  if (id.length === 0) {
    return { scopeType, scopeId: "global", label };
  }
  return { scopeType, scopeId: id, label };
}

export function newSessionId(): string {
  const time = Date.now().toString(36);
  const extra = Math.floor(Math.random() * 1_000_000).toString(36);
  return `desk-${time}-${extra}`;
}
