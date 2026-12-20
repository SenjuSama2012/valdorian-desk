import { useEffect, useRef, useState, type KeyboardEvent as ReactKey, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ChevronRight, Plus, Trash2, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import { ConfirmDialog } from "./ConfirmDialog";
import { BoardTemplateModal } from "./boards/BoardTemplateModal";
import { findNearestGroupDropTarget } from "./boards/boardModel";
import { useDesk, errorMessage, type BoardGroup, type BoardRecord } from "./desk";
import { useRoomUiState } from "./desk/roomUiState";

type DropTarget = {
  groupId: number;
  targetBoardId: number | null;
  position: "before" | "after" | "end";
};

type GroupDropTarget = {
  targetGroupId: number;
  position: "before" | "after";
};

type DragGhost = {
  kind: "board" | "group";
  id: number;
  name: string;
  x: number;
  y: number;
};

type Drag = {
  kind: "board" | "group";
  id: number;
  name: string;
  x: number;
  y: number;
  active: boolean;
};

type PaneMenu = {
  x: number;
  y: number;
  kind: "board" | "group";
  id: number;
};

type Clip = {
  op: "cut" | "copy";
  boardId: number;
};

type NameEdit = {
  kind: "board" | "group";
  id: number;
  draft: string;
};

function BoardPaneMenu({
  menu,
  canPaste,
  onRename,
  onDuplicate,
  onCut,
  onCopy,
  onPaste,
  onDelete,
  onClose,
}: {
  menu: PaneMenu;
  canPaste: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDismissLayer("board-pane-menu", DISMISS_PRIORITY.contextMenu, true, onClose);
  useEffect(() => {
    function down(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && ref.current?.contains(target)) {
        return;
      }
      onClose();
    }
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("pointerdown", down);
    };
  }, [onClose]);
  const left = Math.min(Math.max(8, menu.x), window.innerWidth - 168);
  const top = Math.min(Math.max(8, menu.y), window.innerHeight - (menu.kind === "board" ? 236 : 132));
  return (
    <div
      ref={ref}
      className="fixed z-50 flex min-w-36 flex-col rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-xs text-popover-foreground shadow-lg"
      role="menu"
      aria-label="Board menu"
      style={{ left, top }}
    >
      <button type="button" role="menuitem" className="rounded px-2.5 py-1.5 text-left hover:bg-accent" onClick={onRename}>
        Rename
      </button>
      {menu.kind === "board" ? (
        <>
          <button type="button" role="menuitem" className="rounded px-2.5 py-1.5 text-left hover:bg-accent" onClick={onDuplicate}>
            Duplicate…
          </button>
          <button type="button" role="menuitem" className="rounded px-2.5 py-1.5 text-left hover:bg-accent" onClick={onCut}>
            Cut
          </button>
          <button type="button" role="menuitem" className="rounded px-2.5 py-1.5 text-left hover:bg-accent" onClick={onCopy}>
            Copy
          </button>
        </>
      ) : null}
      <button
        type="button"
        role="menuitem"
        disabled={!canPaste}
        className="rounded px-2.5 py-1.5 text-left hover:bg-accent disabled:opacity-40"
        onClick={onPaste}
      >
        Paste
      </button>
      <button
        type="button"
        role="menuitem"
        className="rounded px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/10"
        onClick={onDelete}
      >
        Delete
      </button>
    </div>
  );
}

export function BoardPane({
  corner,
  groups: sharedGroups,
  boards: sharedBoards,
  onMutated,
  onBoardSelected,
}: {
  corner?: ReactNode;
  groups?: readonly BoardGroup[];
  boards?: readonly BoardRecord[];
  onMutated?: () => Promise<void> | void;
  onBoardSelected?: () => void;
}) {
  const desk = useDesk();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const openId = Number(params.get("board") ?? "");
  const [localGroups, setLocalGroups] = useState<BoardGroup[]>([]);
  const [localBoards, setLocalBoards] = useState<BoardRecord[]>([]);
  const groups = sharedGroups ?? localGroups;
  const boards = sharedBoards ?? localBoards;
  const isControlled = sharedGroups !== undefined && sharedBoards !== undefined;
  const { state: roomUi, update: updateRoomUi, toggleBoardGroup } = useRoomUiState();
  const expandGroup = (groupId: number) => {
    const key = String(groupId);
    if (roomUi.collapsedBoardGroups[key] === true) {
      updateRoomUi((prev) => ({
        ...prev,
        collapsedBoardGroups: { ...prev.collapsedBoardGroups, [key]: false },
      }));
    }
  };
  const [deletedName, setDeletedName] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ kind: "board" | "group"; id: number; name: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [groupDropTarget, setGroupDropTarget] = useState<GroupDropTarget | null>(null);
  const [dragGhost, setDragGhost] = useState<DragGhost | null>(null);
  const [dragging, setDragging] = useState<{ kind: "board" | "group"; id: number } | null>(null);
  const [newBoardModal, setNewBoardModal] = useState<{
    groupId: number | null;
    triggerEl: HTMLElement | null;
    initialTab?: "templates" | "duplicate";
    initialSourceBoardId?: number | null;
  } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [menu, setMenu] = useState<PaneMenu | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [editing, setEditing] = useState<NameEdit | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const editSaved = useRef(false);

  function load() {
    if (onMutated) {
      void onMutated();
      return;
    }
    Promise.all([desk.listBoardGroups(), desk.listBoards()])
      .then(([nextGroups, nextBoards]) => {
        setLocalGroups(nextGroups);
        setLocalBoards(nextBoards);
        setMoveError(null);
      })
      .catch((err: unknown) => {
        setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
      });
  }

  useEffect(() => {
    if (!isControlled) {
      load();
    }
  }, [isControlled]);

  useEffect(() => {
    if (deletedName === null) {
      return;
    }
    const timer = window.setTimeout(() => setDeletedName(null), 4000);
    return () => window.clearTimeout(timer);
  }, [deletedName]);

  function openBoard(id: number) {
    const next = new URLSearchParams(params);
    next.set("board", String(id));
    next.delete("archive");
    next.delete("card");
    navigate({ pathname: "/boards", search: `?${next.toString()}` });
    onBoardSelected?.();
  }

  function openNewBoardModal(targetGroupId?: number, triggerEl?: HTMLElement | null) {
    const groupId = targetGroupId ?? homeGroupId() ?? groups[0]?.id ?? null;
    setNewBoardModal({ groupId, triggerEl: triggerEl ?? null });
  }

  function closeNewBoardModal() {
    const trigger = newBoardModal?.triggerEl ?? null;
    setNewBoardModal(null);
    if (trigger && trigger.isConnected) {
      window.requestAnimationFrame(() => trigger.focus());
    }
  }

  function handleBoardCreated(created: BoardRecord) {
    expandGroup(created.group_id);
    setMoveError(null);
    load();
    openBoard(created.id);
  }

  function homeGroupId(): number | null {
    const named = groups.find((group) => group.name === "General");
    return named?.id ?? groups[0]?.id ?? null;
  }

  async function removeGroup(id: number) {
    const name = groups.find((group) => group.id === id)?.name ?? "Group";
    try {
      await desk.deleteBoardGroup(id);
      setDeletedName(name);
      setMoveError(null);
      load();
    } catch (err: unknown) {
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
      load();
    }
  }

  async function addGroup() {
    const name = `Group ${groups.length + 1}`;
    try {
      await desk.createBoardGroup(name);
      setMoveError(null);
      load();
    } catch (err: unknown) {
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
      load();
    }
  }

  async function removeBoard(id: number) {
    const name = boards.find((board) => board.id === id)?.name ?? "Board";
    try {
      const left = await desk.deleteBoard(id);
      setDeletedName(name);
      setMoveError(null);
      if (clip?.boardId === id) {
        setClip(null);
      }
      load();
      if (openId === id && left[0]) {
        openBoard(left[0].id);
      }
    } catch (err: unknown) {
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
      load();
    }
  }

  function boardsIn(groupId: number): BoardRecord[] {
    return boards
      .filter((board) => board.group_id === groupId)
      .filter((board) => !(clip?.op === "cut" && clip.boardId === board.id))
      .sort((left, right) => left.position - right.position || left.id - right.id);
  }

  function closeMenu() {
    setMenu(null);
  }

  function beginEdit(kind: "board" | "group", id: number, name: string) {
    editSaved.current = false;
    setEditing({ kind, id, draft: name });
    setMenu(null);
  }

  async function commitEdit() {
    if (!editing || editSaved.current) {
      return;
    }
    const name = editing.draft.trim();
    if (name.length === 0) {
      setEditing(null);
      return;
    }
    editSaved.current = true;
    try {
      if (editing.kind === "board") {
        await desk.renameBoard(editing.id, name);
      } else {
        await desk.renameBoardGroup(editing.id, name);
      }
      setEditing(null);
      setMoveError(null);
      load();
    } catch (err: unknown) {
      editSaved.current = false;
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
    }
  }

  function cancelEdit() {
    editSaved.current = true;
    setEditing(null);
  }

  function onEditKey(event: ReactKey<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void commitEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelEdit();
    }
  }

  function renameFromMenu() {
    if (!menu) {
      return;
    }
    if (menu.kind === "board") {
      const board = boards.find((item) => item.id === menu.id);
      if (!board) {
        return;
      }
      openBoard(board.id);
      beginEdit("board", board.id, board.name);
      return;
    }
    const group = groups.find((item) => item.id === menu.id);
    if (!group) {
      return;
    }
    beginEdit("group", group.id, group.name);
  }

  function cutFromMenu() {
    if (!menu || menu.kind !== "board") {
      return;
    }
    setClip({ op: "cut", boardId: menu.id });
    setMenu(null);
  }

  function copyFromMenu() {
    if (!menu || menu.kind !== "board") {
      return;
    }
    setClip({ op: "copy", boardId: menu.id });
    setMenu(null);
  }

  function duplicateFromMenu() {
    if (!menu || menu.kind !== "board") {
      return;
    }
    const source = boards.find((board) => board.id === menu.id);
    const triggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu(null);
    setNewBoardModal({
      groupId: source?.group_id ?? null,
      triggerEl,
      initialTab: "duplicate",
      initialSourceBoardId: menu.id,
    });
  }

  async function pasteFromMenu() {
    if (!menu || !clip) {
      return;
    }
    const groupId = menu.kind === "group" ? menu.id : boards.find((board) => board.id === menu.id)?.group_id;
    if (groupId === undefined) {
      return;
    }
    const held = clip;
    try {
      if (held.op === "cut") {
        const index = boards.filter((board) => board.group_id === groupId && board.id !== held.boardId).length;
        await desk.moveBoard(held.boardId, groupId, index);
      } else {
        const created = await desk.copyBoard(held.boardId, groupId);
        openBoard(created.id);
      }
      setClip(null);
      setMenu(null);
      setMoveError(null);
      expandGroup(groupId);
      load();
    } catch (err: unknown) {
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
    }
  }

  function deleteFromMenu() {
    if (!menu) {
      return;
    }
    const id = menu.id;
    const kind = menu.kind;
    setMenu(null);
    if (kind === "board") {
      const name = boards.find((board) => board.id === id)?.name ?? "Board";
      setAsk({ kind: "board", id, name });
      return;
    }
    const name = groups.find((group) => group.id === id)?.name ?? "Group";
    setAsk({ kind: "group", id, name });
  }

  function placeInGroup(id: number, target: DropTarget): number | null {
    const siblings = boardsIn(target.groupId).filter((board) => board.id !== id);
    if (target.targetBoardId !== null && target.position !== "end") {
      const index = siblings.findIndex((board) => board.id === target.targetBoardId);
      if (index < 0) {
        return null;
      }
      return target.position === "after" ? index + 1 : index;
    }
    return siblings.length;
  }

  function readDrop(clientX: number, clientY: number, dragging: number): DropTarget | null {
    const dragged = document.querySelector(`[data-board="${dragging}"]`);
    if (dragged instanceof HTMLElement) {
      dragged.style.pointerEvents = "none";
    }
    const stack = document.elementsFromPoint(clientX, clientY);
    if (dragged instanceof HTMLElement) {
      dragged.style.pointerEvents = "";
    }
    let groupId: number | null = null;
    for (const node of stack) {
      if (!(node instanceof Element)) {
        continue;
      }
      if (dragged && (node === dragged || dragged.contains(node))) {
        continue;
      }
      const boardNode = node.closest("[data-board]");
      if (boardNode instanceof HTMLElement) {
        const targetBoardId = Number(boardNode.dataset.board);
        if (targetBoardId > 0 && targetBoardId !== dragging) {
          const groupNode = boardNode.closest("[data-group]");
          const landed = groupNode instanceof HTMLElement ? Number(groupNode.dataset.group) : Number.NaN;
          if (landed > 0) {
            const rect = boardNode.getBoundingClientRect();
            const position = clientY >= rect.top + rect.height / 2 ? "after" : "before";
            return { groupId: landed, targetBoardId, position };
          }
        }
        continue;
      }
      const groupNode = node.closest("[data-group]");
      if (groupNode instanceof HTMLElement && groupId === null) {
        const landed = Number(groupNode.dataset.group);
        if (landed > 0) {
          groupId = landed;
        }
      }
    }
    if (groupId === null) {
      return null;
    }
    return { groupId, targetBoardId: null, position: "end" };
  }

  async function dropBoard(id: number, target: DropTarget) {
    const slot = placeInGroup(id, target);
    expandGroup(target.groupId);
    if (slot === null) {
      setMoveError("That drop did not land on a board row.");
      setDragging(null);
      setDropTarget(null);
      setDragGhost(null);
      return;
    }
    try {
      await desk.moveBoard(id, target.groupId, slot);
      setMoveError(null);
    } catch (err: unknown) {
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
    }
    setDragging(null);
    setDropTarget(null);
    setDragGhost(null);
    load();
  }

  function readGroupDrop(
    clientX: number,
    clientY: number,
    draggingGroupId: number,
  ): GroupDropTarget | null {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const node of stack) {
      if (!(node instanceof Element)) {
        continue;
      }
      const headerNode = node.closest("[data-group-header]");
      if (headerNode instanceof HTMLElement) {
        const targetGroupId = Number(headerNode.dataset.groupHeader);
        if (targetGroupId > 0 && targetGroupId !== draggingGroupId) {
          const rect = headerNode.getBoundingClientRect();
          const position = clientY >= rect.top + rect.height / 2 ? "after" : "before";
          return { targetGroupId, position };
        }
      }
    }
    const rects: Array<{ id: number; top: number; height: number }> = [];
    for (const el of document.querySelectorAll("[data-group-header]")) {
      if (!(el instanceof HTMLElement)) {
        continue;
      }
      const id = Number(el.dataset.groupHeader);
      if (id > 0) {
        const rect = el.getBoundingClientRect();
        rects.push({ id, top: rect.top, height: rect.height });
      }
    }
    return findNearestGroupDropTarget(rects, clientY, draggingGroupId, 32);
  }

  async function dropGroup(id: number, target: GroupDropTarget) {
    const siblings = groups.filter((g) => g.id !== id);
    const targetIdx = siblings.findIndex((g) => g.id === target.targetGroupId);
    if (targetIdx < 0) {
      setDragging(null);
      setGroupDropTarget(null);
      setDragGhost(null);
      return;
    }
    const slot = target.position === "after" ? targetIdx + 1 : targetIdx;
    try {
      const updated = await desk.moveBoardGroup(id, slot);
      if (!isControlled) {
        setLocalGroups(updated);
      }
      setMoveError(null);
    } catch (err: unknown) {
      setMoveError(sanitizeDiagnosticsText(errorMessage(err)));
    }
    setDragging(null);
    setGroupDropTarget(null);
    setDragGhost(null);
    load();
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>, board: BoardRecord) {
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest("[data-no-drag]")) {
      return;
    }
    drag.current = {
      kind: "board",
      id: board.id,
      name: board.name,
      x: event.clientX,
      y: event.clientY,
      active: false,
    };
  }

  function onGroupPointerDown(event: React.PointerEvent<HTMLDivElement>, group: BoardGroup) {
    if (event.button !== 0) {
      return;
    }
    if (editing?.kind === "group" && editing.id === group.id) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest("[data-no-drag]")) {
      return;
    }
    drag.current = {
      kind: "group",
      id: group.id,
      name: group.name,
      x: event.clientX,
      y: event.clientY,
      active: false,
    };
  }

  function onPointerMove(event: PointerEvent) {
    const current = drag.current;
    if (!current) {
      return;
    }
    const distance = Math.hypot(event.clientX - current.x, event.clientY - current.y);
    if (!current.active && distance < 5) {
      return;
    }
    if (!current.active) {
      current.active = true;
      if (current.kind === "board") {
        document.querySelector(`[data-board="${current.id}"]`)?.classList.add("is-dragging");
      }
    }
    setDragging({ kind: current.kind, id: current.id });
    setDragGhost({
      kind: current.kind,
      id: current.id,
      name: current.name,
      x: event.clientX,
      y: event.clientY,
    });
    if (current.kind === "board") {
      setGroupDropTarget(null);
      const landing = readRef.current(event.clientX, event.clientY, current.id);
      setDropTarget(landing);
    } else {
      setDropTarget(null);
      const landing = readGroupRef.current(event.clientX, event.clientY, current.id);
      setGroupDropTarget(landing);
    }
  }

  function onPointerUp(event: PointerEvent) {
    const current = drag.current;
    if (!current) {
      return;
    }
    drag.current = null;
    if (current.kind === "board") {
      document.querySelector(`[data-board="${current.id}"]`)?.classList.remove("is-dragging");
    }
    if (!current.active) {
      setDragging(null);
      setDropTarget(null);
      setGroupDropTarget(null);
      setDragGhost(null);
      return;
    }
    suppressClick.current = true;
    if (current.kind === "board") {
      const landing = readRef.current(event.clientX, event.clientY, current.id);
      if (landing) {
        void dropRef.current(current.id, landing);
        return;
      }
    } else {
      const landing = readGroupRef.current(event.clientX, event.clientY, current.id);
      if (landing) {
        void dropGroupRef.current(current.id, landing);
        return;
      }
    }
    setDragging(null);
    setDropTarget(null);
    setGroupDropTarget(null);
    setDragGhost(null);
  }

  const readRef = useRef(readDrop);
  const dropRef = useRef(dropBoard);
  const readGroupRef = useRef(readGroupDrop);
  const dropGroupRef = useRef(dropGroup);
  readRef.current = readDrop;
  dropRef.current = dropBoard;
  readGroupRef.current = readGroupDrop;
  dropGroupRef.current = dropGroup;

  useEffect(() => {
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden text-xs">
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
        <div className="mb-1 flex items-center justify-between gap-1">
          <button
            type="button"
            className="inline-flex flex-1 items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.6)] border border-border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-accent"
            onClick={(event) => openNewBoardModal(undefined, event.currentTarget)}
          >
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
            New board
          </button>
          {corner}
        </div>
        {moveError ? (
          <p className="rounded bg-destructive/10 px-2 py-1 text-destructive" role="status">
            {moveError}
          </p>
        ) : null}
        <p className="px-2 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Projects
        </p>
        {groups.map((group) => {
          const nested = boardsIn(group.id);
          const isOpen = roomUi.collapsedBoardGroups[String(group.id)] !== true;
          const showGroupBefore =
            groupDropTarget?.targetGroupId === group.id && groupDropTarget.position === "before";
          const showGroupAfter =
            groupDropTarget?.targetGroupId === group.id && groupDropTarget.position === "after";
          const isGroupDragging = dragging?.kind === "group" && dragging.id === group.id;
          return (
            <section
              key={group.id}
              data-group={group.id}
              className={
                dropTarget?.groupId === group.id
                  ? "rounded-[calc(var(--desk-radius)*0.6)] bg-primary/5 ring-1 ring-primary/40"
                  : isGroupDragging
                    ? "opacity-45"
                    : undefined
              }
            >
              {showGroupBefore ? (
                <div className="mx-1.5 my-0.5 h-0.5 rounded bg-primary" aria-hidden="true" />
              ) : null}
              <div
                data-group-header={group.id}
                className="group flex cursor-grab items-center justify-between gap-1 rounded-[calc(var(--desk-radius)*0.6)] px-1.5 py-1 hover:bg-accent/50 active:cursor-grabbing"
                onPointerDown={(event) => onGroupPointerDown(event, group)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({ x: event.clientX, y: event.clientY, kind: "group", id: group.id });
                }}
              >
                {editing?.kind === "group" && editing.id === group.id ? (
                  <input
                    className="w-full rounded border border-primary bg-background px-1.5 py-0.5 text-xs text-foreground outline-none"
                    value={editing.draft}
                    autoFocus
                    aria-label={`Rename ${group.name}`}
                    onChange={(event) => setEditing({ kind: "group", id: group.id, draft: event.currentTarget.value })}
                    onKeyDown={onEditKey}
                    onBlur={() => void commitEdit()}
                    onPointerDown={(event) => event.stopPropagation()}
                  />
                ) : (
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium text-muted-foreground hover:text-foreground"
                    aria-expanded={isOpen}
                    onClick={() => {
                      if (suppressClick.current) {
                        suppressClick.current = false;
                        return;
                      }
                      toggleBoardGroup(String(group.id));
                    }}
                  >
                    <ChevronRight
                      className={isOpen ? "shrink-0 rotate-90 transition-transform" : "shrink-0 transition-transform"}
                      size={13}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span className="truncate">{group.name}</span>
                    <span className="ml-auto text-[11px] opacity-70">{nested.length}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-no-drag="1"
                  title={`New board in ${group.name}`}
                  className="rounded p-1 text-muted-foreground opacity-0 hover:bg-accent hover:text-foreground group-hover:opacity-100"
                  aria-label={`Add board to ${group.name}`}
                  onClick={(event) => openNewBoardModal(group.id, event.currentTarget)}
                >
                  <Plus size={12} strokeWidth={1.75} aria-hidden="true" />
                </button>
                {group.id === homeGroupId() ? null : (
                  <button
                    type="button"
                    data-no-drag="1"
                    className="rounded p-1 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100"
                    aria-label={`Delete ${group.name}`}
                    onClick={() => setAsk({ kind: "group", id: group.id, name: group.name })}
                  >
                    <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                )}
              </div>
              {isOpen ? (
                <div className="ml-2.5 space-y-0.5 border-l border-border/60 pl-1.5">
                  {nested.map((board) => {
                    const showBefore =
                      dropTarget?.groupId === group.id &&
                      dropTarget.targetBoardId === board.id &&
                      dropTarget.position === "before";
                    const showAfter =
                      dropTarget?.groupId === group.id &&
                      dropTarget.targetBoardId === board.id &&
                      dropTarget.position === "after";
                    return (
                      <div key={board.id} className="relative">
                        {showBefore ? (
                          <div
                            className="pointer-events-none absolute -top-0.5 inset-x-0 z-20 flex items-center"
                            aria-hidden="true"
                          >
                            <span className="-ml-1 h-2 w-2 rounded-full bg-primary" />
                            <span className="h-[2px] flex-1 bg-primary" />
                          </div>
                        ) : null}
                        <div
                          className={[
                            "group flex cursor-grab items-center justify-between gap-1 rounded-[calc(var(--desk-radius)*0.6)] px-2 py-1.5 transition-[background-color,color,transform,opacity] active:cursor-grabbing",
                            board.id === openId
                              ? "bg-accent font-medium text-accent-foreground"
                              : "text-foreground/85 hover:bg-accent/50",
                            dragging?.kind === "board" && dragging.id === board.id
                              ? "scale-[0.98] opacity-35 ring-1 ring-primary/40"
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          data-board={board.id}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            setMenu({ x: event.clientX, y: event.clientY, kind: "board", id: board.id });
                          }}
                          onPointerDown={(event) => onPointerDown(event, board)}
                          onClick={() => {
                            if (suppressClick.current) {
                              suppressClick.current = false;
                              return;
                            }
                            openBoard(board.id);
                          }}
                        >
                          {editing?.kind === "board" && editing.id === board.id ? (
                            <input
                              className="w-full rounded border border-primary bg-background px-1.5 py-0.5 text-xs text-foreground outline-none"
                              value={editing.draft}
                              autoFocus
                              aria-label={`Rename ${board.name}`}
                              onFocus={(event) => event.currentTarget.select()}
                              onChange={(event) => setEditing({ kind: "board", id: board.id, draft: event.currentTarget.value })}
                              onKeyDown={onEditKey}
                              onBlur={() => void commitEdit()}
                              onPointerDown={(event) => event.stopPropagation()}
                            />
                          ) : (
                            <button
                              type="button"
                              className="min-w-0 flex-1 truncate text-left"
                              onClick={(event) => {
                                event.stopPropagation();
                                if (suppressClick.current) {
                                  suppressClick.current = false;
                                  return;
                                }
                                if (board.id === openId) {
                                  beginEdit("board", board.id, board.name);
                                  return;
                                }
                                openBoard(board.id);
                              }}
                            >
                              {board.name}
                            </button>
                          )}
                          <button
                            type="button"
                            data-no-drag="1"
                            className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100"
                            aria-label={`Delete ${board.name}`}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={() => setAsk({ kind: "board", id: board.id, name: board.name })}
                          >
                            <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                        </div>
                        {showAfter ? (
                          <div
                            className="pointer-events-none absolute -bottom-0.5 inset-x-0 z-20 flex items-center"
                            aria-hidden="true"
                          >
                            <span className="-ml-1 h-2 w-2 rounded-full bg-primary" />
                            <span className="h-[2px] flex-1 bg-primary" />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  <div className="relative h-2" data-drop-end="">
                    {dropTarget?.groupId === group.id && dropTarget.position === "end" ? (
                      <div
                        className="pointer-events-none absolute top-0.5 inset-x-0 z-20 flex items-center"
                        aria-hidden="true"
                      >
                        <span className="-ml-1 h-2 w-2 rounded-full bg-primary" />
                        <span className="h-[2px] flex-1 bg-primary" />
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {showGroupAfter ? (
                <div className="mx-1.5 my-0.5 h-0.5 rounded bg-primary" aria-hidden="true" />
              ) : null}
            </section>
          );
        })}
        <button
          type="button"
          className="mt-2 inline-flex w-full items-center gap-1.5 rounded-[calc(var(--desk-radius)*0.6)] border border-dashed border-border px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() => void addGroup()}
        >
          <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          New group
        </button>
      </div>
      {menu ? (
        <BoardPaneMenu
          menu={menu}
          canPaste={clip !== null}
          onRename={renameFromMenu}
          onDuplicate={duplicateFromMenu}
          onCut={cutFromMenu}
          onCopy={copyFromMenu}
          onPaste={() => void pasteFromMenu()}
          onDelete={deleteFromMenu}
          onClose={closeMenu}
        />
      ) : null}
      {ask ? (
        <ConfirmDialog
          title={ask.kind === "board" ? `Delete ${ask.name}?` : `Delete group ${ask.name}?`}
          body={
            ask.kind === "board"
              ? "This removes the board and its columns and cards."
              : "Boards in this group move to General. General itself stays."
          }
          confirmLabel="Delete"
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const next = ask;
            setAsk(null);
            if (next.kind === "board") {
              void removeBoard(next.id);
              return;
            }
            void removeGroup(next.id);
          }}
        />
      ) : null}
      {dragGhost ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 max-w-48 truncate rounded-[var(--desk-radius)] border border-primary bg-card/95 px-2.5 py-1.5 text-xs font-medium text-foreground shadow-lg ring-1 ring-primary/30"
          style={{ left: dragGhost.x + 12, top: dragGhost.y - 14 }}
        >
          {dragGhost.name}
        </div>
      ) : null}
      {newBoardModal ? (
        <BoardTemplateModal
          open
          groups={groups}
          boards={boards}
          activeBoardId={Number.isFinite(openId) && openId > 0 ? openId : null}
          initialGroupId={newBoardModal.groupId}
          initialTab={newBoardModal.initialTab}
          initialSourceBoardId={newBoardModal.initialSourceBoardId ?? null}
          onClose={closeNewBoardModal}
          onCreated={handleBoardCreated}
        />
      ) : null}
      {deletedName ? (
        <div className="toaster" role="status">
          <p>{deletedName} was deleted.</p>
          <button type="button" aria-label="Dismiss" onClick={() => setDeletedName(null)}>
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
