import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme-provider";
import { coatFor } from "./coats";
import { FactionEmblem } from "./emblems";
import { FactionDivider } from "./faction/FactionSeam";
import { factionPaints, shieldHostOptions, skinOptions, standardPaints, useLook } from "./look";

export function Themes() {
  const { theme, setTheme } = useTheme();
  const { paint, skin, host, setPaint, setSkin, setHost } = useLook();
  const currentMode = theme ?? "system";
  const modes = [
    ["light", "Light"],
    ["dark", "Dark"],
    ["system", "System"],
  ] as const;

  return (
    <main className="work-room space-y-8">
      <div>
        <h1>Themes</h1>
        <p className="lede">
          Mode, Paint, and Skin apply across the entire desk.
        </p>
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

      <section className="settings-block space-y-2">
        <h2>Warhammer 40K Faction Paints</h2>
        <p className="text-xs text-muted-foreground">
          Each faction paint applies WCAG AA Light &amp; Dark palettes, faction room coats, and monochrome chrome emblems.
        </p>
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
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <FactionEmblem paint={option.id} className="h-4 w-4 shrink-0 text-[var(--mark)]" />
                    {option.label}
                  </span>
                  <span
                    className="h-3 w-3 shrink-0 rounded-full border border-border"
                    style={{ backgroundColor: option.swatch }}
                    aria-hidden="true"
                  />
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
        {paint === "custodes" ? (
          <div className="mt-4 space-y-2 pt-2">
            <FactionDivider paint={paint} className="mb-2" />
            <h3 className="custodes-masthead text-xs text-foreground">Shield Host Cloth &amp; Seal Accent</h3>
            <p className="text-xs text-muted-foreground">
              Changes the active ribbon bookmark and wax-seal priority accent while keeping Auramite Gold &amp; Obsidian/Vellum surfaces intact.
            </p>
            <div className="grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Shield Host">
              {shieldHostOptions.map((option) => {
                const active = host === option.id;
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
                    onClick={() => setHost(option.id)}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">{option.label}</span>
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-[var(--desk-gold)]"
                        style={{ backgroundColor: option.swatch }}
                        aria-hidden="true"
                      />
                    </div>
                    <span className="text-[11px] text-muted-foreground">{option.gist}</span>
                  </button>
                );
              })}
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
