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
    door: false,
    widget: false,
    word: true,
    icon: null,
  },
];

export function roomByPath(pathname: string): DeskRoom {
  return deskRooms.find((room) => room.path === pathname) ?? deskRooms[0];
}
