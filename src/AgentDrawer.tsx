import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  Bot,
  Compass,
  ExternalLink,
  Paperclip,
  Pin,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { useNavigate } from "react-router";
import { useDeskToast } from "@/components/ui/toast";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { listAllPlaybooks, renderPlaybookPrompt, type AgentPlaybook } from "./conclave/agentPlaybooks";
import { ConversationThread, type DraftRequest } from "./conclave/ConversationThread";
import type { TranscriptItem } from "./conclave/conversationModel";
import {
  buildFencedDeskContext,
  isRemoteGatewayEndpoint,
  type DeskContextScope,
} from "./conclave/deskContext";
import {
  contextLine,
  useActiveLyceumDoc,
  useDeskContextGetter,
  useDeskScope,
  useStoreRefresh,
} from "./conclave/deskScope";
import { useHomelabHealth } from "./conclave/homelabHealth";
import {
  defaultCardTitleFromReply,
  inferAgentCapabilities,
  inferHostLabel,
} from "./conclave/homelabModel";
import { newSessionId, scopeForPath } from "./conclave/scope";
import { ModelSwitcher } from "./conclave/ModelSwitcher";
import { SessionBadge } from "./conclave/SessionBadge";
import { parseTargetKey } from "./conclave/turnEngine";
import {
  useTurnAlerts,
  useTurnNavigation,
  useTurnTarget,
  type TurnTarget,
} from "./conclave/turnRegistry";
import {
  useDesk,
  errorMessage,
  type AgentSummary,
  type ScopedMessage,
  type ScopedThread,
} from "./desk";
import {
  AGENT_DRAWER_WIDTH_DEFAULT,
  AGENT_DRAWER_WIDTH_MAX,
  AGENT_DRAWER_WIDTH_MIN,
  clampAgentDrawerWidth,
  useRoomUiActions,
  useRoomUiSelector,
} from "./desk/roomUiState";
import { FactionCorners, FactionCrest, hasFactionSkin } from "./faction/FactionSeam";
import { emitLyceumEditorAction, LYCEUM_DEFAULT_AGENT_KEY } from "./lyceum/lyceumModel";
import { VoiceProfileModal } from "./lyceum/VoiceProfileModal";
import {
  readVoiceAssignments,
  resolveAssignedVoiceProfileId,
  setVoiceAssignment,
  writeVoiceAssignments,
} from "./lyceum/voiceAssignments";
import type { LyceumVoiceProfile, LyceumVoiceProfileInput } from "./desk";
import { useLook } from "./look";

const LIBRARY_DEFAULT_AGENT_KEY = "desk-library-default-agent";

function normalizeScopedRole(role: string): "user" | "assistant" | "system" {
  if (role === "user" || role === "system") {
    return role;
  }
  return "assistant";
}

export function AgentDrawer({
  roomTitle,
  pathname,
  initialPrompt,
  initialPlaybookMode = false,
  preferredAgentName,
  onConsumePrompt,
  onConsumePlaybookMode,
  onConsumePreferredAgent,
  onClose,
}: {
  roomTitle: string;
  pathname: string;
  initialPrompt?: string | null;
  initialPlaybookMode?: boolean;
  preferredAgentName?: string | null;
  onConsumePrompt?: () => void;
  onConsumePlaybookMode?: () => void;
  onConsumePreferredAgent?: () => void;
  onClose: () => void;
}) {
  const desk = useDesk();
  const { paint } = useLook();
  const hasSkin = hasFactionSkin(paint);
  const inLyceum = pathname.startsWith("/lyceum");
  const inLibrary = pathname.startsWith("/library");
  const navigate = useNavigate();
  const { pushToast } = useDeskToast();

  const { activeTurns, focusTarget } = useTurnAlerts();
  const { drawerTarget, followRoom, setDrawerTarget, setFollowRoom } = useTurnNavigation();
  const agentDrawerWidthPx = useRoomUiSelector((s) => s.agentDrawerWidthPx);
  const { setAgentDrawerWidthPx } = useRoomUiActions();
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const dragOriginRef = useRef<{ startX: number; startWidth: number; pointerId: number } | null>(
    null,
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const stopResize = useCallback((commit: boolean) => {
    dragOriginRef.current = null;
    setResizing(false);
    setDraftWidth((prev) => {
      if (commit && prev !== null) {
        setAgentDrawerWidthPx(prev);
      }
      return null;
    });
  }, [setAgentDrawerWidthPx]);

  useEffect(() => {
    if (!resizing) {
      return;
    }
    const onWindowBlur = () => stopResize(false);
    window.addEventListener("blur", onWindowBlur);
    return () => window.removeEventListener("blur", onWindowBlur);
  }, [resizing, stopResize]);

  const maxDrawerWidth = Math.min(
    AGENT_DRAWER_WIDTH_MAX,
    Math.max(0, Math.floor(viewportWidth * 0.8)),
  );
  const effectiveMinDrawerWidth = Math.min(AGENT_DRAWER_WIDTH_MIN, maxDrawerWidth);
  const renderedWidth = clampAgentDrawerWidth(
    draftWidth ?? agentDrawerWidthPx,
    viewportWidth,
  );

  const { hosts } = useHomelabHealth();
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [agentId, setAgentId] = useState<number | null>(() => drawerTarget?.agentId ?? null);
  const [syncedDrawerThreadId, setSyncedDrawerThreadId] = useState<number | null>(
    () => drawerTarget?.threadId ?? null,
  );
  const [thread, setThread] = useState<ScopedThread | null>(null);
  const [messages, setMessages] = useState<ScopedMessage[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [includeContext, setIncludeContext] = useState(true);
  const [contextScope, setContextScope] = useState<DeskContextScope>("metadata");
  const [playbooksOpen, setPlaybooksOpen] = useState(false);
  const [playbookMode, setPlaybookMode] = useState(initialPlaybookMode);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceProfiles, setVoiceProfiles] = useState<LyceumVoiceProfile[]>([]);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceAssignments, setVoiceAssignments] = useState<Record<string, number>>(() =>
    readVoiceAssignments(),
  );
  const [pinningDraft, setPinningDraft] = useState<{
    content: string;
    title: string;
    note: string;
  } | null>(null);
  const [pinSaving, setPinSaving] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [handoffNonce, setHandoffNonce] = useState(0);
  const [draftRequest, setDraftRequest] = useState<DraftRequest | null>(() =>
    initialPrompt && initialPrompt.trim().length > 0 ? { text: initialPrompt, nonce: 1 } : null,
  );
  const draftNonceRef = useRef(draftRequest ? 1 : 0);

  // Render-time sync when drawerTarget switches externally (e.g. Active Threads or Approval Toast).
  if (drawerTarget && drawerTarget.threadId !== syncedDrawerThreadId) {
    setSyncedDrawerThreadId(drawerTarget.threadId);
    if (drawerTarget.agentId !== agentId) {
      setAgentId(drawerTarget.agentId);
    }
  }

  const published = useDeskScope();
  const getDeskContextPayload = useDeskContextGetter();
  const activeLyceumDoc = useActiveLyceumDoc();
  const allPlaybooks = useMemo(() => listAllPlaybooks(), []);
  const liveRoomScope = published ?? { ...scopeForPath(pathname), dirty: false };

  // When followRoom is false (default sticky), keep pinned drawerTarget's scope across room changes.
  const effectiveScope = useMemo(() => {
    if (followRoom || !drawerTarget) {
      return {
        scopeType: liveRoomScope.scopeType,
        scopeId: liveRoomScope.scopeId,
        label: liveRoomScope.scopeId === "global" ? roomTitle : liveRoomScope.label,
        dirty: liveRoomScope.dirty,
      };
    }
    const sameLiveScope =
      drawerTarget.scopeType === liveRoomScope.scopeType &&
      drawerTarget.scopeId === liveRoomScope.scopeId;
    return {
      scopeType: drawerTarget.scopeType,
      scopeId: drawerTarget.scopeId,
      label: sameLiveScope
        ? liveRoomScope.scopeId === "global"
          ? roomTitle
          : liveRoomScope.label
        : drawerTarget.roomTitle,
      dirty: sameLiveScope ? liveRoomScope.dirty : false,
    };
  }, [followRoom, drawerTarget, liveRoomScope, roomTitle]);

  const turnTarget = useMemo<TurnTarget | null>(
    () => (thread ? { kind: "drawer", id: thread.id } : null),
    [thread],
  );
  const {
    turn: activeTurn,
    revision,
    send: dispatchTurn,
    clearError: clearTurnError,
    bumpRevision,
  } = useTurnTarget(turnTarget);
  const targetKey = thread ? `drawer:${thread.id}` : null;
  const busy = activeTurn?.busy === true;
  const usage = activeTurn?.usage ?? null;
  const agent = agents.find((item) => item.id === agentId) ?? null;

  // Explicit handoff prompt switches drawer to the caller's live scope while background threads keep running.
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim().length > 0) {
      draftNonceRef.current += 1;
      setDraftRequest({ text: initialPrompt, nonce: draftNonceRef.current });
      setHandoffNonce((n) => n + 1);
      if (initialPlaybookMode) {
        setPlaybookMode(true);
        onConsumePlaybookMode?.();
      }
      onConsumePrompt?.();
    } else if (initialPlaybookMode) {
      setPlaybookMode(true);
      onConsumePlaybookMode?.();
    }
  }, [initialPrompt, initialPlaybookMode, onConsumePrompt, onConsumePlaybookMode]);

  // Reset playbookMode on active doc switch or drawer unmount so it never persists silently.
  const activeDocKeyForVoice = activeLyceumDoc
    ? `${activeLyceumDoc.docKind}:${activeLyceumDoc.docRef}`
    : null;
  const prevDocKeyRef = useRef<string | null>(activeDocKeyForVoice);
  useEffect(() => {
    if (prevDocKeyRef.current !== activeDocKeyForVoice) {
      prevDocKeyRef.current = activeDocKeyForVoice;
      setPlaybookMode(false);
    }
  }, [activeDocKeyForVoice]);

  useEffect(() => {
    if (!inLyceum && !voiceModalOpen) return;
    let cancelled = false;
    setVoiceLoading(true);
    setVoiceError(null);
    desk
      .listLyceumVoiceProfiles()
      .then((rows) => {
        if (!cancelled) setVoiceProfiles(rows);
      })
      .catch((err) => {
        if (!cancelled) setVoiceError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setVoiceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [desk, inLyceum, voiceModalOpen]);

  const activeVoiceProfileId = useMemo(
    () => resolveAssignedVoiceProfileId(voiceAssignments, activeDocKeyForVoice, null),
    [voiceAssignments, activeDocKeyForVoice],
  );
  const activeVoiceProfile = useMemo(
    () => voiceProfiles.find((p) => p.id === activeVoiceProfileId) ?? null,
    [voiceProfiles, activeVoiceProfileId],
  );
  const formattedVoiceProfileText = useMemo(() => {
    if (!activeVoiceProfile) return "";
    const parts: string[] = [`Profile: ${activeVoiceProfile.name}`];
    if (activeVoiceProfile.audience.trim()) parts.push(`Audience: ${activeVoiceProfile.audience.trim()}`);
    if (activeVoiceProfile.pov.trim()) parts.push(`POV: ${activeVoiceProfile.pov.trim()}`);
    if (activeVoiceProfile.cadence.trim()) parts.push(`Cadence: ${activeVoiceProfile.cadence.trim()}`);
    if (activeVoiceProfile.banned_phrases.trim()) {
      parts.push(`Avoid: ${activeVoiceProfile.banned_phrases.trim()}`);
    }
    if (activeVoiceProfile.sample_excerpt.trim()) {
      parts.push(`Sample:\n${activeVoiceProfile.sample_excerpt.trim()}`);
    }
    return parts.join("\n");
  }, [activeVoiceProfile]);

  const handleUpsertVoiceProfile = useCallback(
    async (input: LyceumVoiceProfileInput) => {
      const saved = await desk.upsertLyceumVoiceProfile(input);
      setVoiceProfiles((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [...prev, saved];
      });
      pushToast(`Saved voice profile "${saved.name}".`, "success");
    },
    [desk, pushToast],
  );

  const handleDeleteVoiceProfile = useCallback(
    async (id: number) => {
      await desk.deleteLyceumVoiceProfile(id);
      setVoiceProfiles((prev) => prev.filter((p) => p.id !== id));
      if (activeDocKeyForVoice && activeVoiceProfileId === id) {
        const updated = writeVoiceAssignments(
          setVoiceAssignment(voiceAssignments, activeDocKeyForVoice, null),
        );
        setVoiceAssignments(updated);
      }
      pushToast("Deleted voice profile.", "info");
    },
    [desk, activeDocKeyForVoice, activeVoiceProfileId, voiceAssignments, pushToast],
  );

  const selectAgent = useCallback(
    (nextId: number) => {
      setAgentId(nextId);
      const storageKey = inLyceum
        ? LYCEUM_DEFAULT_AGENT_KEY
        : inLibrary
          ? LIBRARY_DEFAULT_AGENT_KEY
          : null;
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, String(nextId));
        } catch {
          // ignore storage errors
        }
      }
    },
    [inLyceum, inLibrary],
  );

  const loadAgents = useCallback(async () => {
    try {
      const rows = await desk.listAgents();
      setAgents(rows);
      setAgentId((current) => {
        if (current !== null && rows.some((item) => item.id === current)) {
          return current;
        }
        const storageKey = inLyceum
          ? LYCEUM_DEFAULT_AGENT_KEY
          : inLibrary
            ? LIBRARY_DEFAULT_AGENT_KEY
            : null;
        if (storageKey) {
          try {
            const saved = Number(localStorage.getItem(storageKey));
            if (Number.isFinite(saved) && rows.some((item) => item.id === saved)) {
              return saved;
            }
          } catch {
            // ignore storage errors
          }
        }
        return rows[0]?.id ?? null;
      });
    } catch (err: unknown) {
      setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
    }
  }, [desk, inLyceum, inLibrary]);

  useEffect(() => {
    if (!preferredAgentName || preferredAgentName.trim().length === 0 || agents.length === 0) {
      return;
    }
    const targetName = preferredAgentName.trim().toLowerCase();
    const matched =
      agents.find((item) => item.name.trim().toLowerCase() === targetName) ??
      agents.find((item) => item.name.trim().toLowerCase().includes(targetName));
    if (matched) {
      setAgentId(matched.id);
    }
    onConsumePreferredAgent?.();
  }, [preferredAgentName, agents, onConsumePreferredAgent]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  useStoreRefresh(() => {
    void loadAgents();
  }, ["agents"]);

  const targetScopeType = handoffNonce > 0 ? liveRoomScope.scopeType : effectiveScope.scopeType;
  const targetScopeId = handoffNonce > 0 ? liveRoomScope.scopeId : effectiveScope.scopeId;
  const targetRoomLabel =
    handoffNonce > 0
      ? liveRoomScope.scopeId === "global"
        ? roomTitle
        : liveRoomScope.label
      : effectiveScope.label;

  useEffect(() => {
    if (agentId === null) {
      return;
    }
    let cancelled = false;
    desk
      .openScopedThread(targetScopeType, targetScopeId, agentId)
      .then(async (opened) => {
        const lines = await desk.scopedMessages(opened.id);
        if (!cancelled) {
          setThread(opened);
          setMessages(lines);
          setDrawerTarget({
            scopeType: targetScopeType,
            scopeId: targetScopeId,
            roomTitle: targetRoomLabel,
            agentId,
            threadId: opened.id,
          });
          if (handoffNonce > 0) {
            setHandoffNonce(0);
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [desk, agentId, targetScopeType, targetScopeId, targetRoomLabel, handoffNonce, setDrawerTarget]);

  // Reload SQLite messages whenever the TurnRegistry completes a step/turn for this thread.
  useEffect(() => {
    if (!thread || revision === 0) {
      return;
    }
    let cancelled = false;
    Promise.all([desk.scopedMessages(thread.id), desk.scopedThread(thread.id)])
      .then(([lines, refreshed]) => {
        if (!cancelled) {
          setMessages(lines);
          setThread(refreshed);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [desk, thread?.id, revision]);

  const builtDeskContext = useMemo(
    () =>
      includeContext
        ? buildFencedDeskContext(
            contextScope,
            {
              ...getDeskContextPayload(),
              voiceProfileText: formattedVoiceProfileText,
            },
            { playbookMode },
          )
        : { block: "", truncated: false, capBytes: 0 },
    [
      includeContext,
      contextScope,
      getDeskContextPayload,
      effectiveScope.scopeId,
      formattedVoiceProfileText,
      playbookMode,
    ],
  );

  const buildLiveContextPrefix = useCallback((): string | null => {
    if (!includeContext) {
      return null;
    }
    const parts: string[] = [];
    if (effectiveScope.scopeId !== "global") {
      parts.push(
        contextLine({
          scopeType: effectiveScope.scopeType,
          scopeId: effectiveScope.scopeId,
          label: effectiveScope.label,
        }),
      );
    }
    const liveBuilt = buildFencedDeskContext(
      contextScope,
      {
        ...getDeskContextPayload(),
        voiceProfileText: formattedVoiceProfileText,
      },
      { playbookMode },
    );
    if (liveBuilt.block) {
      parts.push(liveBuilt.block);
    }
    return parts.length > 0 ? parts.join("\n\n") : null;
  }, [
    includeContext,
    effectiveScope.scopeType,
    effectiveScope.scopeId,
    effectiveScope.label,
    contextScope,
    getDeskContextPayload,
    formattedVoiceProfileText,
    playbookMode,
  ]);

  const contextPrefix = useMemo(() => {
    if (!includeContext) {
      return null;
    }
    const parts: string[] = [];
    if (effectiveScope.scopeId !== "global") {
      parts.push(
        contextLine({
          scopeType: effectiveScope.scopeType,
          scopeId: effectiveScope.scopeId,
          label: effectiveScope.label,
        }),
      );
    }
    if (builtDeskContext.block) {
      parts.push(builtDeskContext.block);
    }
    return parts.length > 0 ? parts.join("\n\n") : null;
  }, [
    includeContext,
    effectiveScope.scopeType,
    effectiveScope.scopeId,
    effectiveScope.label,
    builtDeskContext.block,
  ]);

  const isRemoteGateway = useMemo(
    () => isRemoteGatewayEndpoint(agent?.endpoint),
    [agent?.endpoint],
  );

  const handleApplyPlaybook = useCallback(
    (pb: AgentPlaybook) => {
      setPlaybooksOpen(false);
      const payload = getDeskContextPayload();
      const contextText =
        !includeContext || contextScope === "metadata"
          ? ""
          : contextScope === "selection"
            ? (payload.selection ?? "")
            : contextScope === "note_body"
              ? (payload.noteBody ?? "")
              : [payload.bookTitle, payload.bookAdlerSummary, payload.bookHighlights]
                  .filter(Boolean)
                  .join("\n\n");
      const prompt = renderPlaybookPrompt(pb, contextText);
      if (pb.isWritingPlaybook) {
        setPlaybookMode(true);
      }
      draftNonceRef.current += 1;
      setDraftRequest({ text: prompt, nonce: draftNonceRef.current });
    },
    [getDeskContextPayload, includeContext, contextScope],
  );

  const handleConfirmPinTakeaway = useCallback(async () => {
    if (!pinningDraft || !activeLyceumDoc) {
      return;
    }
    setPinSaving(true);
    try {
      await desk.addLyceumResearchItem({
        doc_kind: activeLyceumDoc.docKind,
        doc_ref: activeLyceumDoc.docRef,
        item_kind: "takeaway",
        title: (pinningDraft.title.trim() || "Hermes takeaway").slice(0, 300),
        url: null,
        excerpt: pinningDraft.content.slice(0, 8192),
        note: pinningDraft.note.slice(0, 4096),
        author: agent?.name ?? "Hermes",
        source_meta: "",
      });
      setPinningDraft(null);
      pushToast(`Pinned takeaway to "${activeLyceumDoc.title}".`, "success");
    } catch (err: unknown) {
      pushToast(sanitizeDiagnosticsText(errorMessage(err)), "error");
    } finally {
      setPinSaving(false);
    }
  }, [pinningDraft, activeLyceumDoc, desk, agent?.name, pushToast]);

  const runClearMessages = useCallback(async () => {
    if (!thread || busy) {
      return;
    }
    setLocalError(null);
    try {
      await desk.clearScopedMessages(thread.id);
      setMessages([]);
      bumpRevision();
      pushToast("Cleared local drawer messages (Hermes session kept).", "info");
    } catch (err: unknown) {
      setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
    }
  }, [desk, thread, busy, bumpRevision, pushToast]);

  const runNewSession = useCallback(async () => {
    if (!thread || busy) {
      return;
    }
    setLocalError(null);
    try {
      const next = await desk.setScopedSession(thread.id, newSessionId());
      setThread(next);
      await dispatchTurn({
        kind: "drawer",
        text: "/new session",
        label: `${agent?.name ?? "Agent"} · ${effectiveScope.label}`,
        speaker: agent?.name ?? "Agent",
      });
    } catch (err: unknown) {
      setLocalError(sanitizeDiagnosticsText(errorMessage(err)));
    }
  }, [desk, thread, busy, dispatchTurn, agent?.name, effectiveScope.label]);

  const runRetryLatest = useCallback(async () => {
    if (!thread || busy) {
      return;
    }
    setLocalError(null);
    clearTurnError();
    await dispatchTurn({
      kind: "drawer",
      text: "",
      label: `${agent?.name ?? "Agent"} · ${effectiveScope.label}`,
      speaker: agent?.name ?? "Agent",
      skipUserAppend: true,
    });
  }, [thread, busy, clearTurnError, dispatchTurn, agent?.name, effectiveScope.label]);

  const handleSlashCommand = useCallback(
    async (cmd: "new" | "retry" | "clear") => {
      if (cmd === "new") {
        await runNewSession();
      } else if (cmd === "retry") {
        await runRetryLatest();
      } else if (cmd === "clear") {
        await runClearMessages();
      }
    },
    [runNewSession, runRetryLatest, runClearMessages],
  );

  const handleSend = useCallback(
    async (rawText: string) => {
      if (!thread) {
        return { ok: false, persisted: false };
      }
      const text = rawText.trim();
      setLocalError(null);
      clearTurnError();
      const outcome = await dispatchTurn({
        kind: "drawer",
        text,
        contextPrefix: buildLiveContextPrefix(),
        label: `${agent?.name ?? "Agent"} · ${effectiveScope.label}`,
        speaker: agent?.name ?? "Agent",
      });
      setPlaybookMode(false);
      return { ok: outcome.ok, persisted: false };
    },
    [thread, clearTurnError, dispatchTurn, buildLiveContextPrefix, agent?.name, effectiveScope.label],
  );

  const transcriptItems = useMemo<TranscriptItem[]>(
    () =>
      messages.map((message) => ({
        id: message.id,
        role: normalizeScopedRole(message.role),
        speaker: message.role === "user" ? "You" : (agent?.name ?? "Agent"),
        content: message.content,
        reasoning: message.reasoning,
        toolCalls: message.tool_calls,
        promptTokens: message.prompt_tokens,
        completionTokens: message.completion_tokens,
        elapsedMs: message.elapsed_ms,
        stopped: message.stopped,
        createdAt: message.created_at,
      })),
    [messages, agent?.name],
  );

  const promptTokens = usage?.prompt ?? thread?.prompt_tokens ?? 0;
  const completionTokens = usage?.completion ?? thread?.completion_tokens ?? 0;
  const spokenCount = messages.filter((message) => message.role !== "system").length;
  const contextBadge = effectiveScope.label;
  const hostLabel = agent ? inferHostLabel(agent.endpoint, hosts) : null;
  const capabilities = agent ? inferAgentCapabilities(agent) : [];

  const composerPlugin = useMemo(
    () => ({
      contextPrefix,
      getContextPrefix: buildLiveContextPrefix,
      disabled: thread === null,
      placeholder: agent
        ? `Message ${agent.name}… (/ for commands, Enter to send)`
        : "Message…",
      busyPlaceholder: `Queue follow-up for ${agent?.name ?? "Agent"}… (Enter to queue)`,
      headerSlot: (
        <div className="mb-1.5 space-y-1.5">
          {effectiveScope.scopeId !== "global" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {includeContext ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                  <Paperclip size={10} aria-hidden="true" />
                  <span className="max-w-[200px] truncate">Context: {contextBadge}</span>
                  <button
                    type="button"
                    aria-label="Detach room context"
                    onClick={() => setIncludeContext(false)}
                    className="rounded-full p-0.5 hover:bg-primary/20"
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setIncludeContext(true)}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                >
                  <Paperclip size={10} aria-hidden="true" />
                  <span>Attach {contextBadge} context</span>
                </button>
              )}

              <select
                aria-label="Context Scope"
                value={contextScope}
                disabled={!includeContext}
                onChange={(e) => {
                  const val = e.target.value;
                  if (
                    val === "metadata" ||
                    val === "selection" ||
                    val === "note_body" ||
                    val === "book_study"
                  ) {
                    setContextScope(val);
                  }
                }}
                className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-foreground disabled:opacity-40"
              >
                <option value="metadata">Metadata only</option>
                <option value="selection">Selection (16 KiB)</option>
                <option value="note_body">Active Note Body (32 KiB)</option>
                <option value="book_study">Book Highlights &amp; Adler (24 KiB)</option>
              </select>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setPlaybooksOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Sparkles size={10} aria-hidden="true" />
                  Playbooks
                </button>
                {playbooksOpen ? (
                  <div
                    role="menu"
                    aria-label="Writing Playbooks"
                    className="absolute bottom-6 right-0 z-40 max-h-60 w-56 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-[11px] shadow-lg"
                  >
                    {allPlaybooks.map((pb) => (
                      <button
                        key={pb.id}
                        type="button"
                        role="menuitem"
                        onClick={() => handleApplyPlaybook(pb)}
                        className="flex w-full rounded px-2 py-1 text-left hover:bg-accent"
                      >
                        <span className="truncate">{pb.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {inLyceum ? (
                <button
                  type="button"
                  onClick={() => setVoiceModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <span>{activeVoiceProfile ? `Voice: ${activeVoiceProfile.name}` : "Voice"}</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {includeContext && contextScope !== "metadata" && isRemoteGateway ? (
            <div className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-foreground">
              <AlertTriangle size={10} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>Sending note prose to remote gateway</span>
            </div>
          ) : null}

          {includeContext && builtDeskContext.truncated ? (
            <span className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
              Context truncated to {Math.round(builtDeskContext.capBytes / 1024)} KiB
            </span>
          ) : null}

          {pinningDraft && activeLyceumDoc ? (
            <form
              className="flex flex-wrap items-center gap-1 rounded border border-primary/40 bg-primary/5 p-1.5 text-[10px]"
              onSubmit={(e) => {
                e.preventDefault();
                void handleConfirmPinTakeaway();
              }}
            >
              <BookMarked size={10} className="shrink-0 text-primary" aria-hidden="true" />
              <input
                type="text"
                value={pinningDraft.title}
                onChange={(e) =>
                  setPinningDraft((cur) => (cur ? { ...cur, title: e.target.value } : null))
                }
                placeholder="Takeaway title"
                maxLength={300}
                className="min-w-[110px] flex-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px]"
              />
              <input
                type="text"
                value={pinningDraft.note}
                onChange={(e) =>
                  setPinningDraft((cur) => (cur ? { ...cur, note: e.target.value } : null))
                }
                placeholder="Note (optional)"
                maxLength={500}
                className="min-w-[90px] flex-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px]"
              />
              <button
                type="submit"
                disabled={pinSaving}
                className="rounded bg-primary px-1.5 py-0.5 font-medium text-primary-foreground disabled:opacity-40"
              >
                {pinSaving ? "Pinning…" : "Pin"}
              </button>
              <button
                type="button"
                onClick={() => setPinningDraft(null)}
                className="rounded border border-border px-1 py-0.5 hover:bg-accent"
              >
                Cancel
              </button>
            </form>
          ) : null}
        </div>
      ),
      footerSlot: agent ? (
        <ModelSwitcher
          key={`${agent.id}:${agent.endpoint ?? ""}`}
          agent={agent}
          busy={busy}
          compact
          placement="up"
          onModelUpdated={(updated) => {
            setAgents((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item)),
            );
          }}
        />
      ) : null,
    }),
    [
      contextPrefix,
      buildLiveContextPrefix,
      thread,
      agent,
      busy,
      effectiveScope.scopeId,
      includeContext,
      contextBadge,
      contextScope,
      playbooksOpen,
      allPlaybooks,
      handleApplyPlaybook,
      isRemoteGateway,
      builtDeskContext.truncated,
      builtDeskContext.capBytes,
      pinningDraft,
      activeLyceumDoc,
      pinSaving,
      handleConfirmPinTakeaway,
      inLyceum,
      activeVoiceProfile,
    ],
  );

  return (
    <aside
      data-agent-drawer="true"
      style={{ width: renderedWidth }}
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          setSearchOpen(true);
        }
      }}
      className={`relative flex shrink-0 flex-col border-l border-border bg-card text-card-foreground shadow-xl ${
        resizing ? "select-none" : ""
      } ${hasSkin ? "faction-framed" : ""}`}
      aria-label="Agent Drawer"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Agent Drawer"
        aria-valuemin={effectiveMinDrawerWidth}
        aria-valuemax={maxDrawerWidth}
        aria-valuenow={renderedWidth}
        tabIndex={0}
        onDoubleClick={() =>
          setAgentDrawerWidthPx(clampAgentDrawerWidth(AGENT_DRAWER_WIDTH_DEFAULT, viewportWidth))
        }
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            setAgentDrawerWidthPx(clampAgentDrawerWidth(renderedWidth + 24, viewportWidth));
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setAgentDrawerWidthPx(clampAgentDrawerWidth(renderedWidth - 24, viewportWidth));
          } else if (event.key === "Home") {
            event.preventDefault();
            setAgentDrawerWidthPx(effectiveMinDrawerWidth);
          } else if (event.key === "End") {
            event.preventDefault();
            setAgentDrawerWidthPx(maxDrawerWidth);
          } else if (event.key === "Enter") {
            event.preventDefault();
            setAgentDrawerWidthPx(clampAgentDrawerWidth(AGENT_DRAWER_WIDTH_DEFAULT, viewportWidth));
          }
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) {
            return;
          }
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          dragOriginRef.current = {
            startX: event.clientX,
            startWidth: renderedWidth,
            pointerId: event.pointerId,
          };
          setDraftWidth(renderedWidth);
          setResizing(true);
        }}
        onPointerMove={(event) => {
          const origin = dragOriginRef.current;
          if (!origin || origin.pointerId !== event.pointerId) {
            return;
          }
          const delta = origin.startX - event.clientX;
          setDraftWidth(clampAgentDrawerWidth(origin.startWidth + delta, viewportWidth));
        }}
        onPointerUp={(event) => {
          const origin = dragOriginRef.current;
          if (!origin || origin.pointerId !== event.pointerId) {
            return;
          }
          stopResize(true);
        }}
        onPointerCancel={() => stopResize(false)}
        onLostPointerCapture={() => {
          if (dragOriginRef.current) {
            stopResize(false);
          }
        }}
        className={`absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize transition-colors hover:bg-primary/30 focus:bg-primary/40 focus:outline-none ${
          resizing ? "bg-primary/40" : ""
        }`}
      />
      <FactionCorners paint={paint} />

      {/* Header */}
      <header className="flex flex-col gap-2 border-b border-border px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {hasSkin ? (
              <FactionCrest paint={paint} className="h-5 w-10 shrink-0 text-[var(--desk-ornament)]" />
            ) : (
              <Bot size={16} strokeWidth={1.6} className="shrink-0 text-primary" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <h2
                className={`truncate text-xs font-semibold text-foreground ${
                  hasSkin ? "faction-masthead" : ""
                }`}
              >
                {hasSkin ? "Vox-Link" : "Agent Drawer"}
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                {contextBadge} · {effectiveScope.scopeType}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Agent Drawer"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--desk-radius)] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title={
              followRoom
                ? "Following room switches automatically (click to pin active chat)"
                : "Sticky conversation pinned across rooms (click to follow room switches)"
            }
            aria-pressed={followRoom}
            onClick={() => setFollowRoom(!followRoom)}
            className={`inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border px-2 text-[10px] transition-colors ${
              followRoom
                ? "border-primary/50 bg-primary/10 font-medium text-primary"
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            {followRoom ? (
              <Compass size={11} aria-hidden="true" />
            ) : (
              <Pin size={11} aria-hidden="true" />
            )}
            <span>{followRoom ? "Follow" : "Pinned"}</span>
          </button>
          <button
            type="button"
            title="Search in thread (Ctrl+F)"
            aria-label="Search in thread"
            aria-pressed={searchOpen}
            onClick={() => setSearchOpen((prev) => !prev)}
            className={`inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border px-2 text-[10px] transition-colors ${
              searchOpen
                ? "border-primary/50 bg-primary/10 font-medium text-primary"
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            <Search size={11} aria-hidden="true" />
            <span>Search</span>
          </button>
          <button
            type="button"
            title="Open full Conclave (Chat)"
            aria-label="Open full Conclave"
            onClick={() => {
              onClose();
              void navigate(agentId !== null ? `/chat?agent=${agentId}` : "/chat");
            }}
            className="inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ExternalLink size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>Conclave</span>
          </button>
          <button
            type="button"
            title="Start new session"
            aria-label="New session"
            disabled={busy || thread === null}
            onClick={() => void runNewSession()}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-background px-2 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <RotateCcw size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>New Session</span>
          </button>
        </div>
      </header>

      {/* Active Background Threads Strip */}
      {activeTurns.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-border bg-primary/5 px-4 py-1.5"
          aria-label="Active background threads"
        >
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Active:
          </span>
          {activeTurns.map((turn) => {
            const isCurrent = turn.targetKey === targetKey;
            const needsApproval = turn.pendingApproval !== null;
            return (
              <button
                key={turn.targetKey}
                type="button"
                onClick={() => {
                  const parsed = parseTargetKey(turn.targetKey);
                  if (parsed) {
                    focusTarget(parsed);
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  needsApproval
                    ? "border-amber-500/70 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                    : isCurrent
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-card text-foreground hover:bg-accent"
                }`}
              >
                {needsApproval ? (
                  <ShieldAlert size={10} aria-hidden="true" />
                ) : (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
                )}
                <span className="max-w-[140px] truncate">{turn.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Hermes Agent Selector, Host & Capabilities */}
      <div className="space-y-2 border-b border-border bg-background/40 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <select
            aria-label="Agent"
            value={agentId ?? ""}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              if (Number.isInteger(next)) {
                selectAgent(next);
              }
            }}
            className="min-w-0 flex-1 rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground outline-none focus:border-primary"
          >
            {agents.length === 0 ? (
              <option value="">No Hermes agents configured</option>
            ) : (
              agents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {inferHostLabel(item.endpoint, hosts)}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            title="Manage Hermes Homelab gateways & agents"
            onClick={() => {
              onClose();
              void navigate("/settings?section=hermes");
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-card px-2 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Server size={11} strokeWidth={1.6} aria-hidden="true" />
            <span>Homelab</span>
          </button>
        </div>

        {agents.length > 1 && agents.length <= 5 ? (
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Quick agent switch">
            {agents.map((item) => {
              const active = item.id === agentId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={`${item.name} (${inferHostLabel(item.endpoint, hosts)})${item.role ? ` — ${item.role}` : ""}`}
                  onClick={() => selectAgent(item.id)}
                  className={
                    active
                      ? hasSkin
                        ? "rounded-[var(--desk-radius)] border border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] px-2 py-0.5 text-[11px] font-semibold text-[var(--desk-cloth-ink)] shadow-xs"
                        : "rounded-[var(--desk-radius)] border border-primary bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground shadow-xs"
                      : "rounded-[var(--desk-radius)] border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                  }
                >
                  {item.name}
                </button>
              );
            })}
          </div>
        ) : null}

        {agent ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {hostLabel ? (
              <span className="rounded-[var(--desk-radius)] border border-border bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                {hostLabel}
              </span>
            ) : null}
            {capabilities.map((cap) => (
              <span
                key={cap}
                className="rounded-[var(--desk-radius)] border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
              >
                {cap}
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <SessionBadge
            label={agent?.name ?? "Agent"}
            model={agent?.model ?? null}
            turns={spokenCount}
            promptTokens={promptTokens}
            completionTokens={completionTokens}
            onNewSession={() => void runNewSession()}
            busy={busy || thread === null}
          />
        </div>
      </div>

      {/* Unified Transcript + Composer */}
      <ConversationThread
        items={transcriptItems}
        target={turnTarget}
        agentId={agentId}
        density="drawer"
        custodes={hasSkin}
        ariaLabel="Drawer transcript"
        defaultSpeaker={agent?.name ?? "Agent"}
        draftRequest={draftRequest}
        searchOpen={searchOpen}
        onSearchOpenChange={setSearchOpen}
        error={localError}
        onClearError={() => setLocalError(null)}
        errorAction={
          <button
            type="button"
            onClick={() => {
              onClose();
              void navigate("/settings?section=hermes");
            }}
            className="underline underline-offset-2 hover:opacity-80"
          >
            Homelab
          </button>
        }
        boardDropVariant="inline"
        onBoardCardSaved={(_boardId, _cardId, boardName) => {
          pushToast(`Added card to ${boardName}.`, "success");
        }}
        onSend={handleSend}
        onSlashCommand={handleSlashCommand}
        composerPlugin={composerPlugin}
        emptyState={
          <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center text-muted-foreground">
            <Bot size={22} strokeWidth={1.4} className="opacity-50" aria-hidden="true" />
            <p className="text-xs font-medium text-foreground">
              {agent ? `Speak with ${agent.name}` : "Ask a Hermes agent"}
            </p>
            <p className="max-w-[260px] text-[11px] text-muted-foreground">
              Messages here route directly to{" "}
              <span className="font-medium text-foreground">{hostLabel ?? "Hermes"}</span>.
              Conversations stay running in the background while you switch rooms.
            </p>
          </div>
        }
        renderMessageActions={(item) =>
          item.role === "assistant" && inLyceum ? (
            <>
              <button
                type="button"
                onClick={() => emitLyceumEditorAction({ kind: "insert", text: item.content })}
                className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                Insert
              </button>
              <button
                type="button"
                onClick={() => emitLyceumEditorAction({ kind: "replace", text: item.content })}
                className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={() =>
                  emitLyceumEditorAction({
                    kind: "open-tab",
                    title: defaultCardTitleFromReply(item.content),
                    text: item.content,
                  })
                }
                className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                Open Tab
              </button>
              {activeLyceumDoc ? (
                <button
                  type="button"
                  onClick={() =>
                    setPinningDraft({
                      content: item.content,
                      title: defaultCardTitleFromReply(item.content),
                      note: "",
                    })
                  }
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <BookMarked size={10} aria-hidden="true" />
                  Pin to Sources
                </button>
              ) : null}
            </>
          ) : null
        }
        onLinkClick={
          inLyceum
            ? (href, event) => {
                event.preventDefault();
                emitLyceumEditorAction({
                  kind: "open-research",
                  url: href,
                  external: event.shiftKey,
                });
              }
            : undefined
        }
      />
      {voiceModalOpen ? (
        <VoiceProfileModal
          profiles={voiceProfiles}
          activeProfileId={activeVoiceProfileId}
          loading={voiceLoading}
          error={voiceError}
          onSelectForActiveNote={
            activeDocKeyForVoice
              ? (profileId) => {
                  const updated = writeVoiceAssignments(
                    setVoiceAssignment(voiceAssignments, activeDocKeyForVoice, profileId),
                  );
                  setVoiceAssignments(updated);
                }
              : undefined
          }
          onUpsert={handleUpsertVoiceProfile}
          onDelete={handleDeleteVoiceProfile}
          onClose={() => setVoiceModalOpen(false)}
        />
      ) : null}
    </aside>
  );
}
