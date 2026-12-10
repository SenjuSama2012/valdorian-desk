import { useEffect, useState } from "react";
import { Palette } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { AccountSecuritySection } from "./settings/AccountSecuritySection";
import { DiagnosticsSection } from "./settings/DiagnosticsSection";
import { HermesHomelabSection } from "./settings/HermesHomelabSection";
import { McpSection } from "./settings/McpSection";
import { PreferencesSection } from "./settings/PreferencesSection";
import {
  isSettingsSectionId,
  readSettingsSection,
  SETTINGS_NAV_GROUPS,
  writeSettingsSection,
  type SettingsSectionId,
} from "./settings/settingsModel";
import { UpdateSection } from "./settings/UpdateSection";

export function SettingsRoom() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get("section");

  const [storedSection, setStoredSection] = useState<SettingsSectionId>(() =>
    readSettingsSection(),
  );
  const section: SettingsSectionId = isSettingsSectionId(sectionParam)
    ? sectionParam
    : storedSection;

  // Persist deep-linked ?section= to external localStorage without mirroring into React state.
  useEffect(() => {
    if (isSettingsSectionId(sectionParam)) {
      writeSettingsSection(sectionParam);
    }
  }, [sectionParam]);

  function selectSection(next: SettingsSectionId) {
    setStoredSection(next);
    writeSettingsSection(next);
    setSearchParams({ section: next }, { replace: true });
  }

  return (
    <main className="work-room settings-room">
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label="Settings subcategories"
          className="flex shrink-0 flex-row gap-4 overflow-x-auto border-b border-border pb-3 md:w-56 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:pb-0 md:pr-5"
        >
          {SETTINGS_NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex shrink-0 flex-row items-center gap-1 md:flex-col md:items-stretch md:gap-1">
              <span className="hidden px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground md:block">
                {group.label}
              </span>
              {group.items.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => selectSection(item.id)}
                    className={
                      active
                        ? "whitespace-nowrap rounded-[var(--desk-radius)] bg-accent px-2.5 py-1.5 text-left text-xs font-medium text-accent-foreground"
                        : "whitespace-nowrap rounded-[var(--desk-radius)] px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          ))}

          <div className="ml-auto flex shrink-0 items-center md:ml-0 md:mt-2 md:border-t md:border-border md:pt-3">
            <button
              type="button"
              onClick={() => void navigate("/themes")}
              className="inline-flex w-full items-center gap-1.5 whitespace-nowrap rounded-[var(--desk-radius)] px-2.5 py-1.5 text-left text-xs text-primary hover:bg-accent/50"
            >
              <Palette size={13} aria-hidden="true" />
              <span>Open Themes →</span>
            </button>
          </div>
        </nav>

        <div className="min-w-0 flex-1">
          {section === "preferences" ? <PreferencesSection /> : null}
          {section === "account" ? <AccountSecuritySection /> : null}
          {section === "updates" ? <UpdateSection /> : null}
          {section === "hermes" ? <HermesHomelabSection /> : null}
          {section === "mcp" ? <McpSection /> : null}
          {section === "diagnostics" ? <DiagnosticsSection /> : null}
        </div>
      </div>
    </main>
  );
}
