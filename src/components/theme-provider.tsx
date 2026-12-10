import { useEffect, type ReactNode } from "react";
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import { useDesk } from "@/desk";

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
      {children}
    </NextThemesProvider>
  );
}

export function TauriThemeSync() {
  const host = useDesk();
  const { theme, resolvedTheme } = useTheme();
  useEffect(() => {
    if (!host.isDesktop) {
      return;
    }
    const next = theme === "system" ? null : resolvedTheme === "light" ? "light" : "dark";
    void host.setWindowTheme(next).catch(() => undefined);
  }, [host, theme, resolvedTheme]);
  return null;
}

export { useTheme };
