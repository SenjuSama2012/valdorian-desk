import {
  Calendar,
  Columns3,
  Focus,
  House,
  Library,
  MessagesSquare,
  PenLine,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { CoatSeat } from "./coats";

export type DeskRoom = {
  id: string;
  path: string;
  name: string;
  seat: CoatSeat | null;
  gist: string;
  description: string;
  door: boolean;
  widget: boolean;
  word: boolean;
  icon: LucideIcon | null;
};

export const deskRooms: readonly DeskRoom[] = [
  {
    id: "home",
    path: "/",
    name: "Home",
    seat: "home",
    gist: "The dashboard.",
    description: "Dashboard overview of today's focus, due cards, recent drafts, and quick links.",
    door: false,
    widget: false,
    word: false,
    icon: House,
  },
  {
    id: "focus",
    path: "/focus",
    name: "Focus",
    seat: "focus",
    gist: "What is on the sheet.",
    description: "Daily focus checklist, pinned task, Pomodoro timer, and ambient soundscapes.",
    door: true,
    widget: true,
    word: false,
    icon: Focus,
  },
  {
    id: "boards",
    path: "/boards",
    name: "Boards",
    seat: "boards",
    gist: "The kanban.",
    description: "Kanban task boards with columns, co-assignees, due dates, and activity history.",
    door: true,
    widget: true,
    word: false,
    icon: Columns3,
  },
  {
    id: "writing-desk",
    path: "/lyceum",
    name: "Lyceum",
    seat: "writing-desk",
    gist: "The writing desk.",
    description: "Distraction-free writing desk for notes, drafts, and linked research.",
    door: true,
    widget: false,
    word: false,
    icon: PenLine,
  },
  {
    id: "library",
    path: "/library",
    name: "Library",
    seat: "library",
    gist: "Notes and highlights.",
    description: "Bookshelf for reading notes, highlights, and searchable study references.",
    door: true,
    widget: false,
    word: false,
    icon: Library,
  },
  {
    id: "chat",
    path: "/chat",
    name: "Chat",
    seat: "chat",
    gist: "One conversation at a time.",
    description: "Direct conversations and rooms with your connected AI agents.",
    door: true,
    widget: false,
    word: false,
    icon: MessagesSquare,
  },
  {
    id: "calendar",
    path: "/calendar",
    name: "Calendar",
    seat: "calendar",
    gist: "A short look at the month.",
    description: "Monthly schedule of dated board cards, recurring tasks, and calendar events.",
    door: false,
    widget: true,
    word: false,
    icon: Calendar,
  },
  {
    id: "settings",
    path: "/settings",
    name: "Settings",
    seat: null,
    gist: "Text size and what comes after.",
    description: "App preferences, text size, sync, local lock, and system diagnostics.",
    door: false,
    widget: false,
    word: false,
    icon: Settings,
  },
  {
    id: "themes",
    path: "/themes",
    name: "Themes",
    seat: null,
    gist: "The two switches.",
    description: "Switch between light/dark mode and customize desk visual coats.",
    door: false,
    widget: false,
    word: true,
    icon: null,
  },
];

export function roomByPath(pathname: string): DeskRoom {
  return deskRooms.find((room) => room.path === pathname) ?? deskRooms[0];
}

export function roomNavTooltip(room: DeskRoom, wornLabel: string): string {
  if (wornLabel !== room.name) {
    return `${wornLabel} (${room.name}) — ${room.description}`;
  }
  return `${room.name} — ${room.description}`;
}
