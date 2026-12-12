import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme-provider";
import { Home as HomeIcon, Sparkles } from "lucide-react";
import { coatFor } from "./coats";
import { FactionEmblem } from "./emblems";
import {
  FactionCrest,
  FactionDivider,
  FactionEpigraph,
  FactionFrame,
  FactionRoomIcon,
  FactionSeal,
  FactionWatermark,
} from "./faction/FactionSeam";
import { getFactionManifest } from "./faction/registry";
import { factionPaints, skinOptions, standardPaints, useLook } from "./look";

export function Themes() {
  const { theme, setTheme } = useTheme();
  const {
    paint,
    skin,
    subFaction,
    showEpigraph,
    setPaint,
    setSkin,
    setSubFaction,
    setShowEpigraph,
  } = useLook();
  const manifest = getFactionManifest(paint);
  const activeSubFaction = manifest
    ? (manifest.subFactions.find((sf) => sf.id === subFaction) ?? manifest.subFactions[0])
    : null;
  const currentMode = theme ?? "system";
  const modes = [
    ["light", "Light"],
    ["dark", "Dark"],
    ["system", "System"],
  ] as const;

  return (
    <main className="work-room space-y-8">
      <div className="relative overflow-hidden rounded-[var(--desk-radius)] py-1">
        <FactionWatermark paint={paint} />
        <div className="relative z-10">
          <h1 className={manifest ? "faction-masthead" : undefined}>Themes</h1>
          <p className="lede">
            Mode, Paint, and Skin apply across the entire desk.
          </p>
        </div>
      </div>

      <section className="settings-block space-y-2">
        <h2>Mode</h2>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Mode">
          {modes.map(([id, label]) => (
            <Button
              key={id}
              type="button"
              role="radio"
              aria-checked={currentMode === id}
              variant={currentMode === id ? "default" : "outline"}
              onClick={() => setTheme(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </section>

      <section className="settings-block space-y-2">
        <h2>Paint (Quiet Palettes)</h2>
        <div className="grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Quiet Paint">
          {standardPaints.map((option) => {
            const active = paint === option.id || (paint === "quiet" && option.id === "neutral");
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={
                  active
                    ? "flex flex-col items-start rounded-[var(--desk-radius)] border border-primary bg-accent px-3 py-2.5 text-left"
                    : "flex flex-col items-start rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-left hover:border-primary/60"
                }
                onClick={() => setPaint(option.id)}
              >
                <span className="text-sm font-medium text-foreground">{option.label}</span>
                <span className="text-xs text-muted-foreground">{option.gist}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-block space-y-3">
        <div>
          <h2>Warhammer 40K Faction Paints</h2>
          <p className="text-xs text-muted-foreground">
            Each faction paint applies WCAG AA Light &amp; Dark palettes, faction room coats, and monochrome chrome emblems.
          </p>
        </div>

        {/* Live Faction Preview Card */}
        {manifest ? (
          <FactionFrame
            paint={paint}
            className="max-w-3xl rounded-[var(--desk-radius)] border border-border bg-card p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <FactionCrest
                  paint={paint}
                  className="h-9 w-9 shrink-0 text-[var(--desk-ornament)]"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="faction-masthead text-sm font-semibold text-foreground">
                      {manifest.label}
                    </span>
                    <span className="rounded border border-[var(--desk-ornament-soft)] bg-background/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--desk-ornament)]">
                      Full Skin
                    </span>
                    {activeSubFaction ? (
                      <span className="rounded border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--desk-cloth-ink)]">
                        {activeSubFaction.label}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Live surface preview — corners, crest, divider, active bookmark, and priority seal.
                  </p>
                </div>
              </div>
              <FactionSeal paint={paint} label="#1" />
            </div>

            <FactionDivider paint={paint} />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-[var(--desk-radius)] border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-3 py-1.5 text-xs font-medium text-[var(--desk-cloth-ink)] shadow-xs">
                <FactionRoomIcon
                  roomId="home"
                  paint={paint}
                  fallback={HomeIcon}
                  className="h-4 w-4 shrink-0"
                />
                <span>{coatFor(manifest.id, "home")}</span>
                <span className="text-[10px] opacity-80">· Active Sidebar</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Geometry: {manifest.geometry.radius} · Motion: {manifest.geometry.motionProfile}
              </span>
            </div>

            {showEpigraph ? <FactionEpigraph paint={paint} variant="compact" /> : null}
          </FactionFrame>
        ) : (
          <div className="flex max-w-3xl items-center gap-2.5 rounded-[var(--desk-radius)] border border-dashed border-border bg-card/60 px-3.5 py-2.5 text-xs text-muted-foreground">
            <Sparkles size={14} className="shrink-0 text-primary" aria-hidden="true" />
            <span>
              Select any <strong className="font-semibold text-foreground">Full Skin</strong> faction below to preview bespoke geometry, heraldic crests, room icons, watermarks, and custom controls.
            </span>
          </div>
        )}

        <div className="grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Faction Paint">
          {factionPaints.map((option) => {
            const active = paint === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={
                  active
                    ? "flex flex-col items-start gap-1 rounded-[var(--desk-radius)] border border-primary bg-accent px-3 py-2.5 text-left"
                    : "flex flex-col items-start gap-1 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2.5 text-left hover:border-primary/60"
                }
                onClick={() => setPaint(option.id)}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                    <FactionEmblem paint={option.id} className="h-4 w-4 shrink-0 text-[var(--mark)]" />
                    <span className="truncate">{option.label}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {option.fullSkin ? (
                      <span className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary">
                        Full Skin
                      </span>
                    ) : null}
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-border"
                      style={{ backgroundColor: option.swatch }}
                      aria-hidden="true"
                    />
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">{option.gist}</span>
                <span className="text-[11px] text-muted-foreground/80">
                  {coatFor(option.id, "home")} · {coatFor(option.id, "boards")} ·{" "}
                  {coatFor(option.id, "chat")}
                </span>
              </button>
            );
          })}
        </div>
        {manifest ? (
          <div className="mt-4 space-y-3 pt-2">
            <FactionDivider paint={paint} className="mb-2" />
            <h3 className="faction-masthead text-xs text-foreground">
              {manifest.subFactionTitle}
            </h3>
            <p className="text-xs text-muted-foreground">
              {manifest.subFactionDescription}
            </p>
            <div
              className="grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
              role="radiogroup"
              aria-label={manifest.subFactionTitle}
            >
              {manifest.subFactions.map((option) => {
                const active = (subFaction ?? manifest.defaultSubFaction) === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={
                      active
                        ? "flex flex-col items-start gap-1 rounded-[var(--desk-radius)] border border-primary bg-accent px-3 py-2 text-left"
                        : "flex flex-col items-start gap-1 rounded-[var(--desk-radius)] border border-border bg-card px-3 py-2 text-left hover:border-primary/60"
                    }
                    onClick={() => setSubFaction(option.id)}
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

            {/* Daily Faction Epigraph Toggle (#97) */}
            <div className="flex max-w-3xl items-center justify-between gap-3 rounded-[var(--desk-radius)] border border-border bg-card px-3.5 py-2.5">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-foreground">Daily Faction Epigraph</div>
                <p className="text-[11px] text-muted-foreground">
                  Show a curated daily lore line inside the Home masthead.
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
          </div>
        ) : null}
      </section>

      <section className="settings-block space-y-2">
        <h2>Skin</h2>
        <div className="grid max-w-2xl grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Skin">
          {skinOptions.map((option) => {
            const active = skin === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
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
