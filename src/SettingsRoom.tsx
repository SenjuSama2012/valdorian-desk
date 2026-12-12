import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Bot,
  Cloud,
  Lock,
  Palette,
  Plug,
  Tag,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useDesk, type UpdateChannel, type UpdateStatusInfo } from "./desk";
import {
  getUnreadErrorCount,
  subscribeUnreadErrors,
  type SystemHealthSummary,
} from "./diagnostics";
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

type HealthSnapshot = {
  version: string;
  updateChannel: UpdateChannel;
  isPrerelease: boolean;
  appLock: "enabled" | "disabled" | "unknown";
  sync: "active" | "paused" | "disabled" | "unknown";
  mcp: "ok" | "error" | "unknown";
  mcpPort: number | null;
  hermesAgentsConfigured: number;
};

const INITIAL_HEALTH: HealthSnapshot = {
  version: "…",
  updateChannel: "stable",
  isPrerelease: false,
  appLock: "unknown",
  sync: "unknown",
  mcp: "unknown",
  mcpPort: null,
  hermesAgentsConfigured: 0,
};

function pillToneClass(tone: "ok" | "warn" | "error" | "muted"): string {
  if (tone === "error") {
    return "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15";
  }
  if (tone === "warn") {
    return "border-[var(--desk-warn)]/40 bg-[var(--desk-warn)]/10 text-[var(--desk-warn)] hover:bg-[var(--desk-warn)]/15";
  }
  if (tone === "ok") {
    return "border-border bg-card text-foreground hover:bg-accent/60";
  }
  return "border-border bg-card/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground";
}

export function SettingsRoom() {
  const desk = useDesk();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get("section");

  const [storedSection, setStoredSection] = useState<SettingsSectionId>(() =>
    readSettingsSection(),
  );
  const [health, setHealth] = useState<HealthSnapshot>(INITIAL_HEALTH);
  const [unreadErrors, setUnreadErrors] = useState<number>(() => getUnreadErrorCount());

  const section: SettingsSectionId = isSettingsSectionId(sectionParam)
    ? sectionParam
    : storedSection;

  // Persist deep-linked ?section= to external localStorage without mirroring into React state.
  useEffect(() => {
    if (isSettingsSectionId(sectionParam)) {
      writeSettingsSection(sectionParam);
    }
  }, [sectionParam]);

  // Subscribe to live unread error count for the Errors pill
  useEffect(() => {
    return subscribeUnreadErrors(setUnreadErrors);
  }, []);

  // Load strictly local state for System Health Strip (zero live network probes on mount)
  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      desk.updateStatus(),
      desk.authGetStatus(),
      desk.syncGetStatus(),
      desk.mcpListenerError(),
      desk.deskSettings(),
      desk.listAgents(),
    ]).then(([updRes, authRes, syncRes, mcpErrRes, settingsRes, agentsRes]) => {
      if (cancelled) {
        return;
      }
      const version =
        updRes.status === "fulfilled" && updRes.value.version.trim().length > 0
          ? updRes.value.version.trim()
          : "unknown";
      const updateChannel: UpdateChannel =
        updRes.status === "fulfilled" ? updRes.value.channel : "stable";
      const isPrerelease =
        updRes.status === "fulfilled" ? updRes.value.is_prerelease : false;
      const appLock: HealthSnapshot["appLock"] =
        authRes.status === "fulfilled"
          ? authRes.value.local_lock_enabled
            ? "enabled"
            : "disabled"
          : "unknown";
      let sync: HealthSnapshot["sync"] = "unknown";
      if (syncRes.status === "fulfilled") {
        if (!syncRes.value.enabled) {
          sync = "disabled";
        } else if (syncRes.value.last_error || !syncRes.value.key_loaded) {
          sync = "paused";
        } else {
          sync = "active";
        }
      }
      const mcp: HealthSnapshot["mcp"] =
        mcpErrRes.status === "fulfilled"
          ? mcpErrRes.value === null
            ? "ok"
            : "error"
          : "unknown";
      const mcpPort =
        settingsRes.status === "fulfilled" ? settingsRes.value.mcp_port : null;
      const hermesAgentsConfigured =
        agentsRes.status === "fulfilled"
          ? agentsRes.value.filter(
              (agent) => agent.endpoint !== null && agent.endpoint.trim().length > 0,
            ).length
          : 0;
      setHealth({
        version,
        updateChannel,
        isPrerelease,
        appLock,
        sync,
        mcp,
        mcpPort,
        hermesAgentsConfigured,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [desk]);

  const handleUpdateInfoChange = useCallback((next: UpdateStatusInfo) => {
    setHealth((prev) => ({
      ...prev,
      version: next.version.trim().length > 0 ? next.version.trim() : prev.version,
      updateChannel: next.channel,
      isPrerelease: next.is_prerelease,
    }));
  }, []);

  function selectSection(next: SettingsSectionId) {
    setStoredSection(next);
    writeSettingsSection(next);
    setSearchParams({ section: next }, { replace: true });
  }

  const healthSummary: SystemHealthSummary = {
    appLock: health.appLock,
    sync: health.sync,
    mcp: health.mcp,
    hermesAgentsConfigured: health.hermesAgentsConfigured,
    recentErrors: unreadErrors,
  };

  return (
    <main className="work-room settings-room space-y-5">
      {/* System Health Strip (local state only — zero live network probes) */}
      <section
        aria-label="System health summary"
        className="flex flex-wrap items-center gap-2 border-b border-border pb-3 text-[11px]"
      >
        <button
          type="button"
          onClick={() => selectSection("updates")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${pillToneClass("ok")}`}
        >
          <Tag size={11} aria-hidden="true" />
          <span>Version: {health.version}</span>
          {health.updateChannel === "nightly" || health.isPrerelease ? (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0 text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
              Nightly
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => selectSection("account")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${pillToneClass(
            health.appLock === "enabled" ? "ok" : "muted",
          )}`}
        >
          <Lock size={11} aria-hidden="true" />
          <span>
            App Lock:{" "}
            {health.appLock === "enabled"
              ? "On"
              : health.appLock === "disabled"
                ? "Off"
                : "…"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectSection("account")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${pillToneClass(
            health.sync === "active"
              ? "ok"
              : health.sync === "paused"
                ? "warn"
                : "muted",
          )}`}
        >
          <Cloud size={11} aria-hidden="true" />
          <span>
            Sync:{" "}
            {health.sync === "active"
              ? "Active"
              : health.sync === "paused"
                ? "Paused"
                : health.sync === "disabled"
                  ? "Off"
                  : "…"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectSection("mcp")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${pillToneClass(
            health.mcp === "error" ? "error" : health.mcp === "ok" ? "ok" : "muted",
          )}`}
        >
          <Plug size={11} aria-hidden="true" />
          <span>
            Desk MCP:{" "}
            {health.mcp === "error"
              ? "Error"
              : health.mcp === "ok"
                ? health.mcpPort !== null
                  ? `Ready (:${health.mcpPort})`
                  : "Ready"
                : "…"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectSection("hermes")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${pillToneClass(
            health.hermesAgentsConfigured > 0 ? "ok" : "muted",
          )}`}
        >
          <Bot size={11} aria-hidden="true" />
          <span>Hermes: {health.hermesAgentsConfigured} configured</span>
        </button>

        <button
          type="button"
          onClick={() => selectSection("diagnostics")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors ${pillToneClass(
            unreadErrors > 0 ? "error" : "muted",
          )}`}
        >
          <AlertCircle size={11} aria-hidden="true" />
          <span>Errors: {unreadErrors}</span>
        </button>
      </section>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label="Settings subcategories"
          className="flex shrink-0 flex-row gap-4 overflow-x-auto border-b border-border pb-3 md:w-56 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:pb-0 md:pr-5"
        >
          {SETTINGS_NAV_GROUPS.map((group) => (
            <div
              key={group.label}
              className="flex shrink-0 flex-row items-center gap-1 md:flex-col md:items-stretch md:gap-1"
            >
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
          {section === "updates" ? (
            <UpdateSection onUpdateInfoChange={handleUpdateInfoChange} />
          ) : null}
          {section === "hermes" ? <HermesHomelabSection /> : null}
          {section === "mcp" ? <McpSection /> : null}
          {section === "diagnostics" ? (
            <DiagnosticsSection healthSummary={healthSummary} />
          ) : null}
        </div>
      </div>
    </main>
  );
}
