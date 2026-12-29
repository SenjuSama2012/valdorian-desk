import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DeskFrame } from "@/components/DeskFrame";
import { useTheme } from "@/components/theme-provider";
import {
  Check,
  Home as HomeIcon,
  KanbanSquare,
  MessageSquare,
  Moon,
  Play,
  Sparkles,
  Sun,
} from "lucide-react";
import { coatFor } from "./coats";
import { setCeremonies, setFactionMotion, useRoomUiState } from "./desk/roomUiState";
import { FactionEmblem } from "./emblems";
import {
  FactionCrest,
  FactionDivider,
  FactionEpigraph,
  FactionRoomIcon,
  FactionSeal,
  FactionWatermark,
} from "./faction/FactionSeam";
import {
  getFactionManifest,
  hasFactionSkin,
  listFactionManifests,
  resolveSubFaction,
  type FactionCategory,
} from "./faction/registry";
import {
  circadianPhaseOptions,
  factionPaints,
  frameModeOptions,
  isQuietPaint,
  skinOptions,
  standardPaints,
  useLook,
  type CircadianPhaseSetting,
  type FrameModeSetting,
  type PaintId,
  type PatinaSetting,
  type ResolvedFrameMode,
  type SkinId,
} from "./look";

export type ThemeCollectionId = "modern-minimalism" | "warhammer-40k";

export type ThemeCollectionDef = {
  readonly id: ThemeCollectionId;
  readonly label: string;
  readonly description: string;
  readonly count: number;
};

export const THEME_COLLECTIONS: readonly ThemeCollectionDef[] = [
  {
    id: "modern-minimalism",
    label: "Modern Minimalism",
    description: "Twelve calm studio & multi-stop ambient gradient palettes tuned for long sessions.",
    count: standardPaints.length,
  },
  {
    id: "warhammer-40k",
    label: "Warhammer 40K",
    description:
      "Twenty-seven full flagship faction skins spanning the Imperium, all 18 First Founding Legions, Chaos, and Xenos — with embossed crests, 9-slice frames, and daily decrees.",
    count: factionPaints.length,
  },
] as const;

type FactionFilterId = "all" | FactionCategory;

type PreviewDraft = {
  mode?: "light" | "dark" | "system";
  paint?: PaintId;
  subFaction?: string;
  skin?: SkinId;
  phase?: CircadianPhaseSetting;
  frameMode?: FrameModeSetting;
  patina?: PatinaSetting;
};

function resolveEffectiveDark(mode: string, systemDark: boolean): boolean {
  if (mode === "dark") {
    return true;
  }
  if (mode === "light") {
    return false;
  }
  return systemDark;
}

function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function labelForPaint(paintId: PaintId): string {
  const normalized = paintId === "quiet" ? "neutral" : paintId;
  const std = standardPaints.find((p) => p.id === normalized);
  if (std) {
    return std.label;
  }
  const fac = factionPaints.find((p) => p.id === normalized);
  if (fac) {
    return fac.label;
  }
  return "Neutral";
}

export function Themes() {
  const { theme, setTheme } = useTheme();
  const {
    paint,
    skin,
    subFaction,
    showEpigraph,
    phase,
    resolvedPhase,
    frameMode,
    patina,
    perfCompat,
    setPaint,
    setSkin,
    setSubFaction,
    setShowEpigraph,
    setPhase,
    setFrameMode,
    setPatina,
  } = useLook();
  const { state: roomUiState } = useRoomUiState();
  const factionMotion = roomUiState.factionMotion;
  const ceremoniesEnabled = roomUiState.ceremonies;

  const activePaint: PaintId = paint === "quiet" ? "neutral" : paint;
  const [activeCollection, setActiveCollection] = useState<ThemeCollectionId>(() =>
    isQuietPaint(activePaint) ? "modern-minimalism" : "warhammer-40k",
  );
  const [factionFilter, setFactionFilter] = useState<FactionFilterId>("all");
  const [draft, setDraft] = useState<PreviewDraft | null>(null);
  const [stageModeOverride, setStageModeOverride] = useState<"light" | "dark" | null>(null);

  const currentMode = theme ?? "system";
  const systemDark = getSystemPrefersDark();

  const previewMode = draft?.mode ?? stageModeOverride ?? currentMode;
  const previewDark = resolveEffectiveDark(previewMode, systemDark);
  const previewPaint: PaintId = draft?.paint ?? activePaint;
  const previewSkin: SkinId = draft?.skin ?? skin;
  const previewManifest = getFactionManifest(previewPaint);
  const previewPhaseSetting: CircadianPhaseSetting = draft?.phase ?? phase;
  const previewPhase =
    previewPhaseSetting === "auto" ? (resolvedPhase === "off" ? "morning" : resolvedPhase) : previewPhaseSetting;
  const previewFrameModeSetting: FrameModeSetting = draft?.frameMode ?? frameMode;
  const previewFrameMode: ResolvedFrameMode =
    previewFrameModeSetting === "auto"
      ? previewManifest
        ? "heirloom"
        : "minimal"
      : previewFrameModeSetting;
  const previewPatinaSetting: PatinaSetting = draft?.patina ?? patina;
  const previewPatina: number =
    previewFrameMode === "minimal" || perfCompat
      ? 0
      : previewPatinaSetting === "auto"
        ? 2
        : previewPatinaSetting;
  const previewSubFaction = previewManifest
    ? resolveSubFaction(
        previewPaint,
        draft?.subFaction ?? (previewPaint === activePaint ? subFaction : null),
      )
    : null;
  const previewSubFactionObj = previewManifest
    ? (previewManifest.subFactions.find((sf) => sf.id === previewSubFaction) ??
      previewManifest.subFactions[0])
    : null;

  const activeManifest = getFactionManifest(activePaint);
  const isHoverPreviewing =
    draft !== null &&
    (draft.paint !== undefined ||
      draft.subFaction !== undefined ||
      draft.skin !== undefined ||
      draft.mode !== undefined ||
      draft.phase !== undefined ||
      draft.frameMode !== undefined ||
      draft.patina !== undefined);

  const modes = [
    ["light", "Light"],
    ["dark", "Dark"],
    ["system", "System"],
  ] as const;

  const clearDraft = () => setDraft(null);

  return (
    <main className="work-room space-y-6 pb-10">
      {/* Header */}
      <div className="relative overflow-hidden rounded-[var(--desk-radius)] py-1">
        <FactionWatermark paint={activePaint} />
        <div className="relative z-10 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={activeManifest ? "faction-masthead" : undefined}>Themes</h1>
            <p className="lede">
              Hover or focus any palette, faction, or skin to preview live below — click to apply across the desk.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-card p-1" role="radiogroup" aria-label="Mode">
              {modes.map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  role="radio"
                  aria-checked={currentMode === id}
                  variant={currentMode === id ? "default" : "ghost"}
                  className="h-7 px-2.5 text-xs"
                  onMouseEnter={() => setDraft({ mode: id })}
                  onMouseLeave={clearDraft}
                  onFocus={() => setDraft({ mode: id })}
                  onBlur={clearDraft}
                  onClick={() => {
                    setStageModeOverride(null);
                    setTheme(id);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Live Interactive Mini-Desk Preview Stage */}
      <section
        aria-label="Live Mini-Desk Preview Stage"
        className="sticky top-2 z-20 space-y-2 rounded-[var(--desk-radius)] border border-border/80 bg-background/90 p-2.5 shadow-sm backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-foreground">
              {labelForPaint(previewPaint)}
            </span>
            {previewSubFactionObj ? (
              <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {previewSubFactionObj.label}
              </span>
            ) : null}
            <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {skinOptions.find((s) => s.id === previewSkin)?.label ?? "Command Studio"}
            </span>
            {isHoverPreviewing ? (
              <span className="inline-flex items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Live Preview
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Check className="h-3 w-3" aria-hidden="true" />
                Active
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={!previewDark ? "secondary" : "ghost"}
              className="h-6 gap-1 px-2 text-[11px]"
              aria-label="Preview Light mode"
              aria-pressed={!previewDark}
              onClick={() => setStageModeOverride(stageModeOverride === "light" ? null : "light")}
            >
              <Sun className="h-3 w-3" aria-hidden="true" />
              Light
            </Button>
            <Button
              type="button"
              size="sm"
              variant={previewDark ? "secondary" : "ghost"}
              className="h-6 gap-1 px-2 text-[11px]"
              aria-label="Preview Dark mode"
              aria-pressed={previewDark}
              onClick={() => setStageModeOverride(stageModeOverride === "dark" ? null : "dark")}
            >
              <Moon className="h-3 w-3" aria-hidden="true" />
              Dark
            </Button>
          </div>
        </div>

        {/* Scoped Preview Container — never mutates document.documentElement */}
        <div
          className={`theme-preview-scope ${previewDark ? "dark" : ""} overflow-hidden rounded-[var(--desk-radius)]`}
          data-paint={previewPaint}
          data-skin={previewSkin}
          data-phase={previewPhase === "off" ? undefined : previewPhase}
          data-frame-mode={previewFrameMode}
          data-patina={String(previewPatina)}
          data-subfaction={previewSubFaction ?? undefined}
          data-faction-skin={hasFactionSkin(previewPaint) ? "true" : undefined}
        >
          <DeskFrame
            frameId={previewManifest?.frameId ?? "heirloom-walnut"}
            patinaMaterial={previewManifest?.patinaMaterial ?? "wood"}
            frameMode={previewFrameMode}
            patinaLevel={previewPatina}
            variant="compact"
            className="overflow-hidden"
          >
            <div className="desk-preview-shell grid grid-cols-1 sm:grid-cols-[152px_1fr] min-h-[156px]">
            {/* Miniature Sidebar Rail */}
            <div
              className="hidden sm:flex flex-col justify-between border-r border-sidebar-border bg-sidebar/90 p-2.5 text-sidebar-foreground backdrop-blur-[2px]"
              aria-hidden="true"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2 border-b border-sidebar-border pb-1.5">
                  {previewManifest ? (
                    <FactionCrest
                      paint={previewPaint}
                      className="h-5 w-8 shrink-0 text-[var(--desk-ornament)]"
                    />
                  ) : (
                    <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                  )}
                  <span className="truncate text-[11px] font-semibold tracking-tight text-sidebar-foreground">
                    Valdorian Desk
                  </span>
                </div>
                <div className="space-y-1">
                  <div
                    className={
                      previewManifest
                        ? "flex items-center gap-1.5 rounded-[var(--desk-radius)] border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-1 text-[11px] font-medium text-[var(--desk-cloth-ink)]"
                        : "flex items-center gap-1.5 rounded-[var(--desk-radius)] bg-sidebar-accent px-2 py-1 text-[11px] font-medium text-sidebar-accent-foreground"
                    }
                  >
                    <FactionRoomIcon
                      roomId="home"
                      paint={previewPaint}
                      fallback={HomeIcon}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="truncate">
                      {previewManifest ? coatFor(previewManifest.id, "home") : "Home"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] text-muted-foreground">
                    <FactionRoomIcon
                      roomId="boards"
                      paint={previewPaint}
                      fallback={KanbanSquare}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="truncate">
                      {previewManifest ? coatFor(previewManifest.id, "boards") : "Boards"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] text-muted-foreground">
                    <FactionRoomIcon
                      roomId="chat"
                      paint={previewPaint}
                      fallback={MessageSquare}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="truncate">
                      {previewManifest ? coatFor(previewManifest.id, "chat") : "Chat"}
                    </span>
                  </div>
                </div>
              </div>
              <div className="text-[10px] text-muted-foreground">
                {previewManifest ? previewManifest.geometry.motionProfile : previewSkin}
              </div>
            </div>

            {/* Miniature Room Canvas */}
            <div className="flex flex-col justify-between gap-2.5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-sm font-semibold text-foreground ${previewManifest ? "faction-masthead" : ""}`}
                    style={{
                      fontFamily: previewManifest
                        ? "var(--desk-font-display-faction, var(--desk-font-display))"
                        : "var(--desk-font-display)",
                    }}
                  >
                    {previewManifest ? coatFor(previewManifest.id, "boards") : "Workspace"}
                  </span>
                  {previewManifest ? (
                    <span className="rounded border border-[var(--desk-ornament-soft)] bg-card/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--desk-ornament)]">
                      Full Skin
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center rounded-[var(--desk-radius)] bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
                    Primary Action
                  </span>
                  <span className="inline-flex items-center rounded-[var(--desk-radius)] border border-border bg-card/90 px-2 py-1 text-[11px] font-medium text-foreground">
                    Secondary
                  </span>
                  <span className="inline-flex items-center rounded-[var(--desk-radius)] border border-[var(--desk-warn)]/40 bg-[var(--desk-warn)]/12 px-2 py-1 text-[11px] font-medium text-[var(--desk-warn)]">
                    Danger
                  </span>
                </div>
              </div>

              {previewManifest ? <FactionDivider paint={previewPaint} /> : null}

              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <div className="rounded-[var(--desk-radius)] border border-border bg-card/92 p-2.5 shadow-xs backdrop-blur-[2px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-card-foreground">
                      Daily Priority Briefing
                    </span>
                    <FactionSeal paint={previewPaint} label="P1" />
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Surface contrast, typography, border radius, and accent tokens update live inside this stage.
                  </p>
                </div>

                <div className="flex flex-col justify-between rounded-[var(--desk-radius)] border border-border bg-card/92 p-2.5 shadow-xs backdrop-blur-[2px]">
                  {previewManifest && showEpigraph ? (
                    <FactionEpigraph paint={previewPaint} variant="compact" />
                  ) : (
                    <div className="space-y-1">
                      <span className="text-xs font-semibold text-card-foreground">
                        Ambient Canvas
                      </span>
                      <p className="text-[11px] text-muted-foreground">
                        {previewManifest
                          ? `Painterly ${previewDark ? "Dark" : "Light"} backdrop with ${previewSubFactionObj?.label ?? "default"} trim.`
                          : `Multi-stop ambient gradient in ${previewDark ? "Dark" : "Light"} mode.`}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
            </div>
          </DeskFrame>
        </div>
      </section>

      {/* Collection Tabs */}
      <section className="space-y-4">
        <div
          className="flex flex-wrap items-center gap-2 border-b border-border pb-2"
          role="tablist"
          aria-label="Theme Collections"
        >
          {THEME_COLLECTIONS.map((collection) => {
            const selected = activeCollection === collection.id;
            return (
              <button
                key={collection.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveCollection(collection.id)}
                className={
                  selected
                    ? "inline-flex items-center gap-2 rounded-[var(--desk-radius)] border border-primary bg-accent px-3.5 py-2 text-xs font-semibold text-foreground transition-colors"
                    : "inline-flex items-center gap-2 rounded-[var(--desk-radius)] border border-transparent px-3.5 py-2 text-xs font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground transition-colors"
                }
              >
                <span>{collection.label}</span>
                <span className="rounded-full bg-background/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {collection.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Modern Minimalism Tab Panel */}
        {activeCollection === "modern-minimalism" ? (
          <div className="space-y-3" role="tabpanel" aria-label="Modern Minimalism">
            <p className="text-xs text-muted-foreground">
              {THEME_COLLECTIONS[0]?.description}
            </p>
            <div
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              role="radiogroup"
              aria-label="Modern Minimalism Paint"
            >
              {standardPaints.map((option) => {
                const active = activePaint === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onMouseEnter={() => setDraft({ paint: option.id })}
                    onMouseLeave={clearDraft}
                    onFocus={() => setDraft({ paint: option.id })}
                    onBlur={clearDraft}
                    onClick={() => setPaint(option.id)}
                    className={
                      active
                        ? "group flex flex-col items-start gap-2 rounded-[var(--desk-radius)] border border-primary bg-accent p-2.5 text-left transition-colors"
                        : "group flex flex-col items-start gap-2 rounded-[var(--desk-radius)] border border-border bg-card p-2.5 text-left hover:border-primary/60 transition-colors"
                    }
                  >
                    {/* Live mini ambient gradient swatch */}
                    <div
                      className={`theme-preview-scope ${previewDark ? "dark" : ""} h-9 w-full overflow-hidden rounded-[calc(var(--desk-radius)*0.7)] border border-[var(--desk-border)]`}
                      data-paint={option.id}
                      aria-hidden="true"
                    >
                      <div className="desk-preview-shell flex h-full w-full items-center justify-between px-2.5">
                        <span className="h-2.5 w-10 rounded-full bg-card/90 border border-border" />
                        <span className="h-3.5 w-3.5 rounded-full bg-primary shadow-xs" />
                      </div>
                    </div>
                    <div className="w-full space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-foreground">{option.label}</span>
                        {active ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                        ) : null}
                      </div>
                      <span className="block text-xs text-muted-foreground">{option.gist}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Warhammer 40K Tab Panel */}
        {activeCollection === "warhammer-40k" ? (
          <div className="space-y-5" role="tabpanel" aria-label="Warhammer 40K">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {THEME_COLLECTIONS[1]?.description}
              </p>
              <div
                className="flex flex-wrap items-center gap-1"
                role="tablist"
                aria-label="Filter Warhammer 40K factions"
              >
                {(
                  [
                    ["all", `All (${factionPaints.length})`],
                    [
                      "imperium",
                      `Imperium (${listFactionManifests().filter((m) => m.category === "imperium").length})`,
                    ],
                    [
                      "loyalist-astartes",
                      `Loyalist Astartes (${listFactionManifests().filter((m) => m.category === "loyalist-astartes").length})`,
                    ],
                    [
                      "chaos",
                      `Chaos (${listFactionManifests().filter((m) => m.category === "chaos").length})`,
                    ],
                    [
                      "xenos",
                      `Xenos (${listFactionManifests().filter((m) => m.category === "xenos").length})`,
                    ],
                  ] as const
                ).map(([catId, label]) => (
                  <Button
                    key={catId}
                    type="button"
                    size="sm"
                    role="tab"
                    aria-selected={factionFilter === catId}
                    variant={factionFilter === catId ? "default" : "outline"}
                    className="h-7 px-2.5 text-[11px]"
                    onClick={() => setFactionFilter(catId)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <div
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              role="radiogroup"
              aria-label="Warhammer 40K Faction Paint"
            >
              {factionPaints
                .filter((option) => {
                  if (factionFilter === "all") return true;
                  return getFactionManifest(option.id)?.category === factionFilter;
                })
                .map((option) => {
                const active = activePaint === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onMouseEnter={() => setDraft({ paint: option.id })}
                    onMouseLeave={clearDraft}
                    onFocus={() => setDraft({ paint: option.id })}
                    onBlur={clearDraft}
                    onClick={() => setPaint(option.id)}
                    className={
                      active
                        ? "flex flex-col items-start gap-1.5 rounded-[var(--desk-radius)] border border-primary bg-accent px-3 py-2.5 text-left transition-colors"
                        : "flex flex-col items-start gap-1.5 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-left hover:border-primary/60 transition-colors"
                    }
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                        <FactionEmblem paint={option.id} className="h-4 w-4 shrink-0 text-[var(--mark)]" />
                        <span className="truncate">{option.label}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-border"
                          style={{ backgroundColor: option.swatch }}
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                    <span className="text-xs text-muted-foreground line-clamp-2">{option.gist}</span>
                    <span className="text-[11px] text-muted-foreground/80">
                      {coatFor(option.id, "home")} · {coatFor(option.id, "boards")} ·{" "}
                      {coatFor(option.id, "chat")}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Faction Sub-Faction Picker & Toggles */}
            {activeManifest ? (
              <div className="space-y-4 rounded-[var(--desk-radius)] border border-border bg-card/70 p-4">
                <div className="space-y-1">
                  <h2 className="faction-masthead text-sm font-semibold text-foreground">
                    {activeManifest.subFactionTitle}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {activeManifest.subFactionDescription}
                  </p>
                </div>

                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
                  role="radiogroup"
                  aria-label={activeManifest.subFactionTitle}
                >
                  {activeManifest.subFactions.map((option) => {
                    const active = (subFaction ?? activeManifest.defaultSubFaction) === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onMouseEnter={() => setDraft({ paint: activeManifest.id, subFaction: option.id })}
                        onMouseLeave={clearDraft}
                        onFocus={() => setDraft({ paint: activeManifest.id, subFaction: option.id })}
                        onBlur={clearDraft}
                        onClick={() => setSubFaction(option.id)}
                        className={
                          active
                            ? "flex flex-col items-start gap-1 rounded-[var(--desk-radius)] border border-primary bg-accent px-3 py-2 text-left"
                            : "flex flex-col items-start gap-1 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2 text-left hover:border-primary/60"
                        }
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">{option.label}</span>
                          <span
                            className="h-3 w-3 shrink-0 rounded-full border border-[var(--desk-ornament)]"
                            style={{ backgroundColor: option.swatch }}
                            aria-hidden="true"
                          />
                        </div>
                        <span className="text-[11px] text-muted-foreground">{option.gist}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {/* Daily Faction Epigraph Toggle (#97) */}
                  <div className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3.5 py-2.5">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-foreground">Daily Faction Epigraph</div>
                      <p className="text-[11px] text-muted-foreground">
                        Show a curated daily lore decree inside the Home masthead.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showEpigraph}
                      aria-label="Toggle Daily Faction Epigraph"
                      onClick={() => setShowEpigraph(!showEpigraph)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        showEpigraph
                          ? "border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)]"
                          : "border-border bg-muted"
                      }`}
                    >
                      <span
                        className={`pointer-events-none block h-3.5 w-3.5 rounded-full bg-background shadow-xs transition-transform ${
                          showEpigraph ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Opt-In Faction Motion Toggle (#69/#292) */}
                  <div className="flex items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3.5 py-2.5">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-foreground">Faction Motion &amp; Hover Effects</div>
                      <p className="text-[11px] text-muted-foreground">
                        Enable subtle faction animations and hover lifts (always respects OS reduced motion).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={factionMotion}
                      aria-label="Toggle Faction Motion"
                      onClick={() => setFactionMotion(!factionMotion)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        factionMotion
                          ? "border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)]"
                          : "border-border bg-muted"
                      }`}
                    >
                      <span
                        className={`pointer-events-none block h-3.5 w-3.5 rounded-full bg-background shadow-xs transition-transform ${
                          factionMotion ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Craft Controls: Frame Mode, Patina, Circadian Phase & Ceremonies */}
      <section className="settings-block space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Atmosphere, Framing &amp; Ceremonies</h2>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs"
            onClick={() => window.dispatchEvent(new CustomEvent("desk:replay-ceremony"))}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            Replay Ceremony
          </Button>
        </div>

        <div className="grid max-w-5xl grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-[var(--desk-radius)] border border-border bg-card p-3.5">
            <div className="text-xs font-semibold text-foreground">Frame Mode</div>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Frame Mode">
              {frameModeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={frameMode === opt.id}
                  onMouseEnter={() => setDraft({ frameMode: opt.id })}
                  onMouseLeave={clearDraft}
                  onFocus={() => setDraft({ frameMode: opt.id })}
                  onBlur={clearDraft}
                  onClick={() => setFrameMode(opt.id)}
                  className={
                    frameMode === opt.id
                      ? "rounded-[var(--desk-radius)] border border-primary bg-accent px-2.5 py-2 text-left text-xs font-medium text-foreground"
                      : "rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-2 text-left text-xs text-muted-foreground hover:border-primary/60"
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 pt-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="desk-patina-slider" className="font-semibold text-foreground">
                  Patina Wear ({patina === "auto" ? "Auto" : `${patina}/5`})
                </label>
                {patina !== "auto" ? (
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => setPatina("auto")}
                  >
                    Reset Auto
                  </button>
                ) : null}
              </div>
              <input
                id="desk-patina-slider"
                type="range"
                min={0}
                max={5}
                step={1}
                value={patina === "auto" ? 2 : patina}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  if (v === 0 || v === 1 || v === 2 || v === 3 || v === 4 || v === 5) {
                    setPatina(v);
                  }
                }}
                className="w-full accent-[var(--desk-accent)]"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-[var(--desk-radius)] border border-border bg-card p-3.5">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-foreground">Circadian Phase</div>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Circadian Phase">
                {circadianPhaseOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={phase === opt.id}
                    onMouseEnter={() => setDraft({ phase: opt.id })}
                    onMouseLeave={clearDraft}
                    onFocus={() => setDraft({ phase: opt.id })}
                    onBlur={clearDraft}
                    onClick={() => setPhase(opt.id)}
                    className={
                      phase === opt.id
                        ? "rounded-[var(--desk-radius)] border border-primary bg-accent px-2 py-1.5 text-left text-[11px] font-medium text-foreground"
                        : "rounded-[var(--desk-radius)] border border-border bg-background px-2 py-1.5 text-left text-[11px] text-muted-foreground hover:border-primary/60"
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-foreground">Boot, Lock &amp; Quit Ceremonies</div>
                <p className="text-[11px] text-muted-foreground">
                  Brief skippable transitions (always skipped under reduced motion or compat mode).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={ceremoniesEnabled}
                aria-label="Toggle Ceremonies"
                onClick={() => setCeremonies(!ceremoniesEnabled)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  ceremoniesEnabled
                    ? "border-primary bg-primary"
                    : "border-border bg-muted"
                }`}
              >
                <span
                  className={`pointer-events-none block h-3.5 w-3.5 rounded-full bg-background shadow-xs transition-transform ${
                    ceremoniesEnabled ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Structural Skin */}
      <section className="settings-block space-y-2">
        <h2>Structural Skin</h2>
        <div className="grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Skin">
          {skinOptions.map((option) => {
            const active = skin === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                onMouseEnter={() => setDraft({ skin: option.id })}
                onMouseLeave={clearDraft}
                onFocus={() => setDraft({ skin: option.id })}
                onBlur={clearDraft}
                className={
                  active
                    ? "flex flex-col items-start rounded-[var(--desk-radius)] border border-primary bg-accent px-3 py-2.5 text-left"
                    : "flex flex-col items-start rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-left hover:border-primary/60"
                }
                onClick={() => setSkin(option.id)}
              >
                <span className="text-sm font-medium text-foreground">{option.label}</span>
                <span className="text-xs text-muted-foreground">{option.gist}</span>
              </button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
