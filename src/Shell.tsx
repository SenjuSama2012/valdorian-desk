import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Bot, Lock, Palette, Search, Settings } from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { CommandPalette } from "@/components/CommandPalette";
import { CrashReporterModal } from "@/components/CrashReporterModal";
import { DeskStatusBar } from "@/components/DeskStatusBar";
import { ModeToggle } from "@/components/mode-toggle";
import { ErrorBoundary, RoomErrorBoundary } from "@/components/RoomErrorBoundary";
import { ShortcutSheetModal } from "@/components/ShortcutSheetModal";
import { FieldManualModal } from "@/help/FieldManualModal";
import {
  CURRENT_FIELD_MANUAL_VERSION,
  isFieldManualSectionId,
  type FieldManualSectionId,
} from "@/help/fieldManualData";
import { MasteryDrillModal } from "@/mastery/MasteryDrillModal";
import { useDesk, type CrashReportDto } from "@/desk";
import { CommandUndoProvider } from "@/desk/commandUndo";
import {
  APP_ZOOM_DEFAULT,
  APP_ZOOM_STEP,
  readRoomUiState,
  setAppZoomState,
  setTrayHintDismissed,
  stepAppZoom,
  useRoomUiSelector,
} from "@/desk/roomUiState";
import { invalidateBoardsCache } from "@/desk/boardsCache";
import { isSafeVoxRoute, VoxBellProvider, useVoxBell } from "@/desk/voxBell";
import { AmbientAudioProvider } from "@/focus/ambientAudio";
import { AudiobookPlayerProvider, useAudiobookControls } from "@/focus/audiobookPlayer";
import { MediaStatusProvider, useMediaControls } from "@/focus/mediaStatus";
import { migrateLegacyFocusOnce } from "@/focus/focusMigration";
import { FocusTimerProvider, useFocusTimerControls } from "@/focus/focusTimer";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { DeskToastProvider, useDeskToast } from "@/components/ui/toast";
import { McpListenerNotice } from "./McpListenerNotice";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  DISMISS_PRIORITY,
  useDismissLayer,
  useGlobalShortcuts,
} from "@/hooks/use-global-shortcuts";
import { DeskScopeProvider } from "./conclave/deskScope";
import { HomelabHealthProvider } from "./conclave/homelabHealth";
import { TurnRegistryProvider, useTurnAlerts } from "./conclave/turnRegistry";
import { FactionEmblem } from "./emblems";
import {
  FactionCrest,
  FactionMastheadOrnament,
  FactionRoomIcon,
  hasFactionSkin,
} from "./faction/FactionSeam";
import { LookProvider, useLook, wornName } from "./look";
import { deskRooms, roomByPath, roomNavTooltip } from "./rooms";
import {
  previewZoomFontSize,
  readTextSize,
  TEXT_SIZE_CHANGED_EVENT,
} from "./settings/settingsModel";
import "./shell.css";

const AgentDrawer = lazy(() =>
  import("./AgentDrawer").then((m) => ({ default: m.AgentDrawer })),
);

const mainRoomOrder = ["home", "focus", "boards", "calendar", "library", "writing-desk", "chat"] as const;

type ShellProps = {
  localLockEnabled?: boolean;
  onLockNow?: () => void;
};

export function Shell({ localLockEnabled = false, onLockNow }: ShellProps) {
  const desk = useDesk();
  useEffect(() => {
    void migrateLegacyFocusOnce(desk, localStorage, desk.isDesktop).catch(() => undefined);
  }, [desk]);

  return (
    <LookProvider>
      <VoxBellProvider>
        <DeskToastProvider>
          <CommandUndoProvider>
            <HomelabHealthProvider>
              <FocusTimerProvider>
              <MediaStatusProvider>
                <AudiobookPlayerProvider>
                  <AmbientAudioProvider>
                    <McpListenerNotice />
                    <TooltipProvider>
                      <SidebarProvider>
                        <ShellFrame localLockEnabled={localLockEnabled} onLockNow={onLockNow} />
                      </SidebarProvider>
                    </TooltipProvider>
                  </AmbientAudioProvider>
                </AudiobookPlayerProvider>
              </MediaStatusProvider>
            </FocusTimerProvider>
            </HomelabHealthProvider>
          </CommandUndoProvider>
        </DeskToastProvider>
      </VoxBellProvider>
    </LookProvider>
  );
}

function AgentsHeaderButton({
  agentDrawerOpen,
  onToggle,
}: {
  agentDrawerOpen: boolean;
  onToggle: () => void;
}) {
  const { pendingApprovalCount, activeCount: runningTurnCount } = useTurnAlerts();
  const hasApproval = pendingApprovalCount > 0;
  const hasRunning = runningTurnCount > 0;

  return (
    <button
      type="button"
      aria-label={agentDrawerOpen ? "Close Agent Drawer" : "Open Agent Drawer"}
      aria-pressed={agentDrawerOpen}
      className={`inline-flex h-7 items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.6)] border px-2 text-xs transition-colors ${
        hasApproval
          ? "border-amber-500/70 bg-amber-500/15 font-medium text-amber-800 hover:bg-amber-500/25 dark:text-amber-200"
          : "border-border bg-card text-foreground hover:bg-accent"
      }`}
      onClick={onToggle}
    >
      <Bot size={14} strokeWidth={1.5} aria-hidden="true" />
      <span>Agents</span>
      {hasApproval ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-semibold text-white">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
          Approval needed
        </span>
      ) : hasRunning && !agentDrawerOpen ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-medium text-primary">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
          {runningTurnCount} running
        </span>
      ) : null}
    </button>
  );
}

function ShellFrame({ localLockEnabled, onLockNow }: { localLockEnabled: boolean; onLockNow?: () => void }) {
  const host = useDesk();
  const { pushToast } = useDeskToast();
  const appZoom = useRoomUiSelector((s) => s.appZoom);
  const ultrawideStudio = useRoomUiSelector((s) => s.ultrawideStudio);
  const factionMotion = useRoomUiSelector((s) => s.factionMotion);
  const location = useLocation();
  const navigate = useNavigate();
  const { paint } = useLook();
  const { open: sidebarOpen, setOpen: setSidebarOpen, toggleSidebar } = useSidebar();
  const focusTimer = useFocusTimerControls();
  const voxBell = useVoxBell();
  const mediaCtx = useMediaControls();
  const audiobook = useAudiobookControls();

  useEffect(() => {
    const unsubStore = host.subscribe("store-changed", () => {
      invalidateBoardsCache();
    });
    const unsubSync = host.subscribe("sync-updated", () => {
      invalidateBoardsCache();
    });
    return () => {
      unsubStore();
      unsubSync();
    };
  }, [host]);
  const [agentDrawerOpen, setAgentDrawerOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutSheetOpen, setShortcutSheetOpen] = useState(false);
  const [fieldManualOpen, setFieldManualOpen] = useState(false);
  const [fieldManualSection, setFieldManualSection] = useState<FieldManualSectionId>("quick-start");
  const [appVersion, setAppVersion] = useState<string>(CURRENT_FIELD_MANUAL_VERSION);
  const [drawerPrompt, setDrawerPrompt] = useState<string | null>(null);
  const [drawerPlaybookMode, setDrawerPlaybookMode] = useState(false);
  const [drawerPreferredAgent, setDrawerPreferredAgent] = useState<string | null>(null);
  const [pendingCrash, setPendingCrash] = useState<CrashReportDto | null>(null);

  // Zen Lock & Focus Quiet Mode: auto-collapse sidebar & engage Quiet Mode on Focus Timer start
  const sidebarOpenRef = useRef(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const zenPriorOpenRef = useRef<boolean | null>(null);
  const autoQuietEngagedRef = useRef(false);
  const wasTimerRunningRef = useRef(false);

  useEffect(() => {
    const wasRunning = wasTimerRunningRef.current;
    wasTimerRunningRef.current = focusTimer.running;
    if (!wasRunning && focusTimer.running) {
      if (!voxBell.quietMode) {
        voxBell.setQuietMode(true);
        autoQuietEngagedRef.current = true;
      }
    } else if (!focusTimer.running && !focusTimer.paused && autoQuietEngagedRef.current) {
      autoQuietEngagedRef.current = false;
      voxBell.setQuietMode(false);
    }

    if (focusTimer.zenLockEnabled && !wasRunning && focusTimer.running) {
      if (zenPriorOpenRef.current === null) {
        zenPriorOpenRef.current = sidebarOpenRef.current;
      }
      if (sidebarOpenRef.current) {
        setSidebarOpen(false);
      }
    } else if (!focusTimer.running && !focusTimer.paused && zenPriorOpenRef.current !== null) {
      const prior = zenPriorOpenRef.current;
      zenPriorOpenRef.current = null;
      if (prior) {
        setSidebarOpen(true);
      }
    }
  }, [focusTimer.zenLockEnabled, focusTimer.running, focusTimer.paused, setSidebarOpen, voxBell]);

  const openAgentDrawer = useCallback(
    (initialPrompt?: string, options?: { preferredAgentName?: string; playbookMode?: boolean }) => {
      if (initialPrompt !== undefined && initialPrompt.trim().length > 0) {
        setDrawerPrompt(initialPrompt);
      }
      if (options?.preferredAgentName && options.preferredAgentName.trim().length > 0) {
        setDrawerPreferredAgent(options.preferredAgentName.trim());
      }
      setDrawerPlaybookMode(options?.playbookMode === true);
      setAgentDrawerOpen(true);
    },
    [],
  );

  const current = roomByPath(location.pathname);
  const title = wornName(current.name, current.seat, paint);
  const rooms = mainRoomOrder
    .map((id) => deskRooms.find((room) => room.id === id))
    .filter((room) => room !== undefined);
  const themesRoom = roomByPath("/themes");
  const themesLabel = wornName(themesRoom.name, themesRoom.seat, paint);
  const themesTooltip = roomNavTooltip(themesRoom, themesLabel);
  const settingsRoom = roomByPath("/settings");
  const settingsLabel = wornName(settingsRoom.name, settingsRoom.seat, paint);
  const settingsTooltip = roomNavTooltip(settingsRoom, settingsLabel);

  const closeAgentDrawer = useCallback(() => {
    setAgentDrawerOpen(false);
    setDrawerPrompt(null);
    setDrawerPreferredAgent(null);
    setDrawerPlaybookMode(false);
  }, []);
  const toggleAgentDrawer = useCallback(() => {
    setAgentDrawerOpen((open) => {
      if (open) {
        setDrawerPrompt(null);
        setDrawerPreferredAgent(null);
      }
      return !open;
    });
  }, []);
  const handleOpenDrawer = useCallback(() => setAgentDrawerOpen(true), []);
  useDismissLayer("agent-drawer", DISMISS_PRIORITY.agentDrawer, agentDrawerOpen, closeAgentDrawer, {
    occludesWebview: true,
  });

  const shortcutHandlers = useMemo(
    () => ({
      onNavigate: (path: string) => {
        void navigate(path);
      },
      onToggleSidebar: toggleSidebar,
      onToggleAgentDrawer: toggleAgentDrawer,
      onToggleFocusTimer: focusTimer.toggleStartPause,
      onToggleSystemMedia: () => {
        void mediaCtx.control("play-pause");
      },
      onToggleAudiobook: audiobook.togglePlay,
      onOpenCommandPalette: () => setCommandPaletteOpen(true),
      onOpenShortcutSheet: () => setShortcutSheetOpen(true),
      onOpenFieldManual: () => {
        window.dispatchEvent(new CustomEvent("valdorian:open-field-manual"));
      },
      onZoomIn: () => {
        stepAppZoom(APP_ZOOM_STEP);
      },
      onZoomOut: () => {
        stepAppZoom(-APP_ZOOM_STEP);
      },
      onZoomReset: () => {
        setAppZoomState(APP_ZOOM_DEFAULT);
      },
    }),
    [
      navigate,
      toggleSidebar,
      toggleAgentDrawer,
      focusTimer.toggleStartPause,
      mediaCtx.control,
      audiobook.togglePlay,
    ],
  );
  useGlobalShortcuts(shortcutHandlers);

  useEffect(() => {
    const onDeskNavigate = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const route =
        typeof event.detail === "object" && event.detail !== null
          ? Reflect.get(event.detail, "route")
          : null;
      if (typeof route !== "string") {
        return;
      }
      const isSafeEntityRoute =
        /^\/(boards|library|lyceum)\?[a-zA-Z0-9_=&%.-]{1,512}$/.test(route) &&
        !route.includes("..") &&
        !/%2e%2e/i.test(route);
      if (isSafeVoxRoute(route) || isSafeEntityRoute) {
        void navigate(route);
      }
    };
    window.addEventListener("valdorian:navigate", onDeskNavigate);
    return () => window.removeEventListener("valdorian:navigate", onDeskNavigate);
  }, [navigate]);

  useEffect(() => {
    const unsubMinimized = host.subscribe("minimized-to-tray", () => {
      if (!readRoomUiState().trayHintDismissed) {
        pushToast(
          "Valdorian Desk is running in the system tray so Desk MCP stays available. Use Tray → Quit or Ctrl+Q to exit.",
          "info",
        );
        setTrayHintDismissed(true);
      }
    });
    const unsubNavigate = host.subscribe("navigate", ({ path }) => {
      if (isSafeVoxRoute(path)) {
        void navigate(path);
      }
    });
    return () => {
      unsubMinimized();
      unsubNavigate();
    };
  }, [host, navigate, pushToast]);

  useEffect(() => {
    let cancelled = false;
    void host
      .updateStatus()
      .then((info) => {
        if (!cancelled && info.version.trim().length > 0) {
          setAppVersion(info.version);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [host]);

  useEffect(() => {
    const onOpenFieldManual = (event: Event) => {
      if (
        event instanceof CustomEvent &&
        typeof event.detail === "object" &&
        event.detail !== null
      ) {
        const rawSection: unknown = Reflect.get(event.detail, "section");
        if (isFieldManualSectionId(rawSection)) {
          setFieldManualSection(rawSection);
        }
      }
      setFieldManualOpen(true);
    };
    window.addEventListener("valdorian:open-field-manual", onOpenFieldManual);
    return () => window.removeEventListener("valdorian:open-field-manual", onOpenFieldManual);
  }, []);

  // Apply global app zoom (native Tauri webview zoom on desktop, CSS fontSize fallback in preview)
  useEffect(() => {
    if (host.isDesktop) {
      document.documentElement.style.fontSize = "";
      void host.setAppZoom(appZoom).catch(() => undefined);
      return;
    }
    const syncPreviewFontSize = () => {
      document.documentElement.style.fontSize = previewZoomFontSize(appZoom, readTextSize());
    };
    syncPreviewFontSize();
    window.addEventListener(TEXT_SIZE_CHANGED_EVENT, syncPreviewFontSize);
    return () => window.removeEventListener(TEXT_SIZE_CHANGED_EVENT, syncPreviewFontSize);
  }, [host, appZoom]);

  // Apply Ultrawide Studio layout attribute on root element
  useEffect(() => {
    document.documentElement.dataset.deskLayout = ultrawideStudio ? "ultrawide" : "standard";
  }, [ultrawideStudio]);

  // Apply opt-in Faction Motion toggle attribute on root element (#69/#292)
  useEffect(() => {
    if (factionMotion) {
      delete document.documentElement.dataset.factionMotion;
    } else {
      document.documentElement.dataset.factionMotion = "off";
    }
  }, [factionMotion]);

  // Load pending crash report on mount and subscribe to live crash-captured events
  useEffect(() => {
    let cancelled = false;
    void host
      .getPendingCrashReport()
      .then((report) => {
        if (!cancelled && report && report.promptRecovery) {
          setPendingCrash(report);
        }
      })
      .catch(() => undefined);
    const unsub = host.subscribe("crash-captured", (report) => {
      if (report.promptRecovery) {
        setPendingCrash(report);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [host]);

  return (
    <DeskScopeProvider pathname={location.pathname} onOpenAgentDrawer={openAgentDrawer}>
      <TurnRegistryProvider
        drawerOpen={agentDrawerOpen}
        pathname={location.pathname}
        onOpenDrawer={handleOpenDrawer}
      >
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <div className="rail-head">
            <div className="flex flex-1 items-center gap-2 px-2 py-1 text-sm font-medium group-data-[collapsible=icon]:hidden">
              {hasFactionSkin(paint) ? (
                <div className="flex w-full flex-col items-center gap-1 border-b border-[var(--desk-ornament-soft)] pb-2.5 pt-1 text-center">
                  <FactionCrest paint={paint} className="h-9 w-20 text-[var(--desk-ornament)] drop-shadow-sm" />
                  <span className="faction-masthead text-xs tracking-[0.16em] text-[var(--desk-ornament)]">
                    Valdorian Desk
                  </span>
                </div>
              ) : (
                <>
                  <FactionEmblem paint={paint} className="h-4 w-4 shrink-0 text-[var(--mark)]" />
                  <span>Valdorian Desk</span>
                </>
              )}
            </div>
            <SidebarTrigger className="rail-toggle self-start" />
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Rooms</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {rooms.map((room) => {
                  const Icon = room.icon;
                  const label = wornName(room.name, room.seat, paint);
                  const tooltipText = roomNavTooltip(room, label);
                  return (
                    <SidebarMenuItem key={room.id}>
                      <SidebarMenuButton
                        asChild
                        isActive={location.pathname === room.path}
                        tooltip={tooltipText}
                        title={tooltipText}
                      >
                        <NavLink to={room.path}>
                          {Icon ? (
                            <FactionRoomIcon
                              roomId={room.id}
                              paint={paint}
                              fallback={Icon}
                              className={hasFactionSkin(paint) ? "text-[var(--desk-ornament)]" : undefined}
                            />
                          ) : null}
                          <span className="truncate">{label}</span>
                          {label !== room.name ? (
                            <span className="ml-auto shrink-0 text-[10px] font-normal tracking-normal text-muted-foreground/80 group-data-[collapsible=icon]:hidden">
                              {room.name}
                            </span>
                          ) : null}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <ModeToggle />
          <SidebarMenu>
            {localLockEnabled && onLockNow ? (
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={onLockNow}
                  tooltip="Lock Desk"
                  className="bg-amber-500/15 font-medium text-amber-700 hover:bg-amber-500/25 hover:text-amber-800 dark:text-amber-300 dark:hover:text-amber-200"
                >
                  <Lock strokeWidth={1.75} />
                  <span>Lock Desk</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : null}
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={() => setFieldManualOpen(true)}
                isActive={fieldManualOpen}
                tooltip="Field Manual (F1)"
              >
                <BookOpen strokeWidth={1.5} />
                <span>Field Manual</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={location.pathname === "/themes"}
                tooltip={themesTooltip}
                title={themesTooltip}
              >
                <NavLink to="/themes">
                  <Palette strokeWidth={1.5} />
                  <span className="truncate">{themesLabel}</span>
                  {themesLabel !== themesRoom.name ? (
                    <span className="ml-auto shrink-0 text-[10px] font-normal tracking-normal text-muted-foreground/80 group-data-[collapsible=icon]:hidden">
                      {themesRoom.name}
                    </span>
                  ) : null}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={location.pathname === "/settings"}
                tooltip={settingsTooltip}
                title={settingsTooltip}
              >
                <NavLink to="/settings">
                  <Settings strokeWidth={1.5} />
                  <span className="truncate">{settingsLabel}</span>
                  {settingsLabel !== settingsRoom.name ? (
                    <span className="ml-auto shrink-0 text-[10px] font-normal tracking-normal text-muted-foreground/80 group-data-[collapsible=icon]:hidden">
                      {settingsRoom.name}
                    </span>
                  ) : null}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="shell-inset">
        <div className="shell-body">
          <div className="shell-main">
            <header className="shell-head justify-between">
              {hasFactionSkin(paint) ? (
                <div className="flex flex-1 items-center justify-center gap-3">
                  <FactionMastheadOrnament paint={paint} side="left" className="hidden h-5 w-28 text-[var(--desk-ornament)] sm:block" />
                  <span className="shell-room">{title}</span>
                  <FactionMastheadOrnament paint={paint} side="right" className="hidden h-5 w-28 text-[var(--desk-ornament)] sm:block" />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <FactionEmblem paint={paint} className="h-4 w-4 shrink-0 text-[var(--mark)]" />
                  <span className="shell-room">{title}</span>
                </div>
              )}
              <div className="flex items-center gap-2" data-slot="room-header-actions" />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCommandPaletteOpen(true)}
                  aria-label="Open Global Command Palette (Ctrl+K)"
                  className="inline-flex h-7 items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-card px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <Search size={13} strokeWidth={1.6} aria-hidden="true" />
                  <span className="hidden sm:inline">Command</span>
                  <kbd className="rounded bg-muted px-1 text-[10px]">Ctrl+K</kbd>
                </button>
                <AgentsHeaderButton
                  agentDrawerOpen={agentDrawerOpen}
                  onToggle={toggleAgentDrawer}
                />
              </div>
            </header>
            <div className="flex min-h-0 flex-1">
              <div className="desk-shell min-h-0 flex-1">
                <RoomErrorBoundary host={host} resetKey={location.pathname}>
                  <Outlet />
                </RoomErrorBoundary>
              </div>
              {agentDrawerOpen ? (
                <ErrorBoundary
                  host={host}
                  resetKey="agent-drawer"
                  variant="panel"
                  title="Agent Drawer hit an error"
                >
                  <Suspense
                    fallback={
                      <aside
                        aria-label="Loading Agent Drawer"
                        className="flex w-[410px] max-w-[92vw] shrink-0 items-center justify-center border-l border-border bg-card text-xs text-muted-foreground"
                      >
                        Loading Agent Drawer…
                      </aside>
                    }
                  >
                    <AgentDrawer
                      roomTitle={title}
                      pathname={location.pathname}
                      initialPrompt={drawerPrompt}
                      initialPlaybookMode={drawerPlaybookMode}
                      preferredAgentName={drawerPreferredAgent}
                      onConsumePrompt={() => setDrawerPrompt(null)}
                      onConsumePlaybookMode={() => setDrawerPlaybookMode(false)}
                      onConsumePreferredAgent={() => setDrawerPreferredAgent(null)}
                      onClose={closeAgentDrawer}
                    />
                  </Suspense>
                </ErrorBoundary>
              ) : null}
            </div>
          </div>
        </div>
      <DeskStatusBar />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenAgentDrawer={openAgentDrawer}
        onLockNow={localLockEnabled ? onLockNow : undefined}
      />
      <ShortcutSheetModal
        open={shortcutSheetOpen}
        onClose={() => setShortcutSheetOpen(false)}
      />
      <FieldManualModal
        open={fieldManualOpen}
        activeSection={fieldManualSection}
        onSelectSection={setFieldManualSection}
        currentVersion={appVersion}
        onClose={() => setFieldManualOpen(false)}
      />
      <MasteryDrillModal />
      <CrashReporterModal
        report={pendingCrash}
        onDismiss={() => setPendingCrash(null)}
      />
    </SidebarInset>
      </TurnRegistryProvider>
    </DeskScopeProvider>
  );
}
