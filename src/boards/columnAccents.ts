import type { ColumnAccentId, ColumnAccentToken } from "@/desk/types";

export interface ColumnAccentOption {
  readonly id: ColumnAccentId;
  readonly label: string;
  readonly dotClass: string;
}

export const COLUMN_ACCENT_OPTIONS: readonly ColumnAccentOption[] = [
  { id: "neutral", label: "Neutral", dotClass: "bg-muted-foreground/40" },
  { id: "slate", label: "Slate", dotClass: "bg-slate-500" },
  { id: "indigo", label: "Indigo", dotClass: "bg-indigo-500" },
  { id: "sky", label: "Sky", dotClass: "bg-sky-500" },
  { id: "emerald", label: "Emerald", dotClass: "bg-emerald-500" },
  { id: "amber", label: "Amber", dotClass: "bg-amber-500" },
  { id: "coral", label: "Coral", dotClass: "bg-orange-500" },
  { id: "violet", label: "Violet", dotClass: "bg-violet-500" },
  { id: "rose", label: "Rose", dotClass: "bg-rose-500" },
];

export function normalizeColumnAccentId(raw: ColumnAccentToken | null | undefined): ColumnAccentId {
  return raw ?? "neutral";
}

export function columnAccentToWire(id: ColumnAccentId): ColumnAccentToken | null {
  return id === "neutral" ? null : id;
}

export function columnAccentLabel(raw: ColumnAccentToken | null | undefined): string {
  const id = normalizeColumnAccentId(raw);
  return COLUMN_ACCENT_OPTIONS.find((opt) => opt.id === id)?.label ?? "Neutral";
}
