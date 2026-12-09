import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/theme-provider";

const ORDER = ["light", "dark", "system"] as const;
type ThemeChoice = (typeof ORDER)[number];

function choice(value: string | undefined): ThemeChoice {
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

export function ModeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const current = choice(theme);
  const shown = current === "system" ? resolvedTheme : current;
  const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
  const label = current === "system" ? "System" : current === "dark" ? "Dark" : "Light";
  return (
    <Button
      variant="outline"
      className="w-full justify-start group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
      onClick={() => setTheme(next)}
      aria-label={`Theme is ${label}. Switch to ${next}.`}
    >
      {shown === "dark" ? <Moon strokeWidth={1.5} /> : <Sun strokeWidth={1.5} />}
      <span className="group-data-[collapsible=icon]:hidden">{label}</span>
    </Button>
  );
}
