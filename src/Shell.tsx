import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Lock, Palette, PanelLeft, PanelLeftClose, Settings } from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { DeskStatusBar } from "@/components/DeskStatusBar";
import { ModeToggle } from "@/components/mode-toggle";
import { RoomErrorBoundary } from "@/components/RoomErrorBoundary";
import { desk, deskBridge } from "@/desk";
import { installGlobalErrorHandlers } from "@/diagnostics";
import { AmbientAudioProvider } from "@/focus/ambientAudio";
import { MediaStatusProvider } from "@/focus/mediaStatus";
import { migrateLegacyFocusOnce } from "@/focus/focusMigration";
import { FocusTimerProvider } from "@/focus/focusTimer";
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
import { DeskToastProvider } from "@/components/ui/toast";
import { McpListenerNotice } from "./McpListenerNotice";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  DISMISS_PRIORITY,
  DismissStackProvider,
  useDismissLayer,
  useGlobalShortcuts,
} from "@/hooks/use-global-shortcuts";
import { AgentDrawer } from "./AgentDrawer";
import { DeskScopeProvider } from "./conclave/deskScope";
import { TurnRegistryProvider, useTurnRegistry } from "./conclave/turnRegistry";
import { BoardPane } from "./BoardPane";
import { FactionEmblem } from "./emblems";
import {
  CustodesCrest,
  CustodesMastheadWing,
  FactionRoomIcon,
  isCustodesSkin,
} from "./faction/FactionSeam";
import { LookProvider, useLook, wornName } from "./look";
import { deskRooms, roomByPath } from "./rooms";
import "./shell.css";

const mainRoomOrder = ["home", "focus", "boards", "calendar", "library", "writing-desk", "chat"] as const;

function RoomPane({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(true);
  if (pathname !== "/boards") {
    return null;
  }
  const toggle = (
    <button
      type="button"
      className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--desk-radius)*0.6)] text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-expanded={open}
      aria-label={open ? "Collapse board list" : "Expand board list"}
      onClick={() => setOpen((current) => !current)}
    >
      {open ? <PanelLeftClose size={16} strokeWidth={1.5} /> : <PanelLeft size={16} strokeWidth={1.5} />}
    </button>
  );
  return (
    <aside
      className={
        open
          ? "flex w-56 shrink-0 flex-col border-r border-border bg-card/70"
          : "flex w-10 shrink-0 flex-col items-center border-r border-border bg-card/70 py-2"
      }
      aria-label="Boards"
    >
      {open ? <BoardPane corner={toggle} /> : toggle}
    </aside>
  );
}

type ShellProps = {
  localLockEnabled?: boolean;
  onLockNow?: () => void;
};

export function Shell({ localLockEnabled = false, onLockNow }: ShellProps) {
  useEffect(() => {
    installGlobalErrorHandlers();
    void migrateLegacyFocusOnce(desk, localStorage, deskBridge()).catch(() => undefined);
  }, []);

  return (
    <LookProvider>
      <DismissStackProvider>
        <DeskToastProvider>
          <FocusTimerProvider>
            <MediaStatusProvider>
              <AmbientAudioProvider>
                <McpListenerNotice />
                <TooltipProvider>
                  <SidebarProvider>
                    <ShellFrame localLockEnabled={localLockEnabled} onLockNow={onLockNow} />
                  </SidebarProvider>
                </TooltipProvider>
              </AmbientAudioProvider>
            </MediaStatusProvider>
          </FocusTimerProvider>
        </DeskToastProvider>
      </DismissStackProvider>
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
  const { pendingApprovalCount, runningTurnCount } = useTurnRegistry();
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
  const location = useLocation();
  const navigate = useNavigate();
  const { paint } = useLook();
  const { toggleSidebar } = useSidebar();
  const [agentDrawerOpen, setAgentDrawerOpen] = useState(false);
  const [drawerPrompt, setDrawerPrompt] = useState<string | null>(null);
  const [drawerPreferredAgent, setDrawerPreferredAgent] = useState<string | null>(null);

  const openAgentDrawer = useCallback(
    (initialPrompt?: string, options?: { preferredAgentName?: string }) => {
      if (initialPrompt !== undefined && initialPrompt.trim().length > 0) {
        setDrawerPrompt(initialPrompt);
      }
      if (options?.preferredAgentName && options.preferredAgentName.trim().length > 0) {
        setDrawerPreferredAgent(options.preferredAgentName.trim());
      }
      setAgentDrawerOpen(true);
    },
    [],
  );

  const current = roomByPath(location.pathname);
  const title = wornName(current.name, current.seat, paint);
  const rooms = mainRoomOrder
    .map((id) => deskRooms.find((room) => room.id === id))
    .filter((room) => room !== undefined);

  const closeAgentDrawer = useCallback(() => setAgentDrawerOpen(false), []);
  const handleOpenDrawer = useCallback(() => setAgentDrawerOpen(true), []);
  useDismissLayer("agent-drawer", DISMISS_PRIORITY.agentDrawer, agentDrawerOpen, closeAgentDrawer);

  const shortcutHandlers = useMemo(
    () => ({
      onNavigate: (path: string) => {
        void navigate(path);
      },
      onToggleSidebar: toggleSidebar,
      onToggleAgentDrawer: () => setAgentDrawerOpen((open) => !open),
    }),
    [navigate, toggleSidebar],
  );
  useGlobalShortcuts(shortcutHandlers);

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
              {isCustodesSkin(paint) ? (
                <div className="flex w-full flex-col items-center gap-1 border-b border-[var(--desk-gold-soft)] pb-2.5 pt-1 text-center">
                  <CustodesCrest className="h-9 w-20 text-[var(--desk-gold)] drop-shadow-sm" />
                  <span className="custodes-masthead text-xs tracking-[0.16em] text-[var(--desk-gold)]">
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
                  const name = wornName(room.name, room.seat, paint);
                  return (
                    <SidebarMenuItem key={room.id}>
                      <SidebarMenuButton
                        asChild
                        isActive={location.pathname === room.path}
                        tooltip={name}
                      >
                        <NavLink to={room.path}>
                          {Icon ? (
                            <FactionRoomIcon
                              roomId={room.id}
                              paint={paint}
                              fallback={Icon}
                              className={isCustodesSkin(paint) ? "text-[var(--desk-gold)]" : undefined}
                            />
                          ) : null}
                          <span>{name}</span>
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
              <SidebarMenuButton asChild isActive={location.pathname === "/themes"} tooltip="Themes">
                <NavLink to="/themes">
                  <Palette strokeWidth={1.5} />
                  <span>Themes</span>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={location.pathname === "/settings"} tooltip="Settings">
                <NavLink to="/settings">
                  <Settings strokeWidth={1.5} />
                  <span>Settings</span>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="shell-inset">
        <div className="shell-body">
          <RoomPane pathname={location.pathname} />
          <div className="shell-main">
            <header className="shell-head justify-between">
              {isCustodesSkin(paint) ? (
                <div className="flex flex-1 items-center justify-center gap-3">
                  <CustodesMastheadWing side="left" className="hidden h-5 w-28 text-[var(--desk-gold)] sm:block" />
                  <span className="shell-room">{title}</span>
                  <CustodesMastheadWing side="right" className="hidden h-5 w-28 text-[var(--desk-gold)] sm:block" />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <FactionEmblem paint={paint} className="h-4 w-4 shrink-0 text-[var(--mark)]" />
                  <span className="shell-room">{title}</span>
                </div>
              )}
              <div className="flex items-center gap-2" data-slot="room-header-actions" />
              <div className="flex items-center gap-1">
                <AgentsHeaderButton
                  agentDrawerOpen={agentDrawerOpen}
                  onToggle={() => setAgentDrawerOpen((open) => !open)}
                />
              </div>
            </header>
            <div className="flex min-h-0 flex-1">
              <div className="desk-shell min-h-0 flex-1">
                <RoomErrorBoundary resetKey={location.pathname}>
                  <Outlet />
                </RoomErrorBoundary>
              </div>
              {agentDrawerOpen ? (
                <AgentDrawer
                  roomTitle={title}
                  pathname={location.pathname}
                  initialPrompt={drawerPrompt}
                  preferredAgentName={drawerPreferredAgent}
                  onConsumePrompt={() => setDrawerPrompt(null)}
                  onConsumePreferredAgent={() => setDrawerPreferredAgent(null)}
                  onClose={closeAgentDrawer}
                />
              ) : null}
            </div>
          </div>
        </div>
      <DeskStatusBar />
    </SidebarInset>
      </TurnRegistryProvider>
    </DeskScopeProvider>
  );
}
