import { useEffect, type ReactNode } from "react";
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";

const CLASS_MAP = { light: "light", dark: "dark" } as const;

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      themes={["light", "dark"]}
      value={CLASS_MAP}
      defaultTheme="system"
      enableSystem
      storageKey="app-theme"
      disableTransitionOnChange
    >
      <TauriThemeSync />
      {children}
    </NextThemesProvider>
  );
}

function TauriThemeSync() {
  const { theme, resolvedTheme } = useTheme();
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) {
      return;
    }
    const next = theme === "system" ? null : resolvedTheme === "light" ? "light" : "dark";
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(next))
      .catch(() => undefined);
  }, [theme, resolvedTheme]);
  return null;
}

export { useTheme };
