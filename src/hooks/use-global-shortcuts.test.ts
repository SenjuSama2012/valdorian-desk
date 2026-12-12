import { expect, test } from "bun:test";
import {
  DISMISS_PRIORITY,
  GLOBAL_ROOM_SHORTCUTS,
  pickHighestDismiss,
  resolveGlobalShortcut,
} from "./use-global-shortcuts";

test("Ctrl/Cmd+1-7 maps to exact glossary sidebar room order", () => {
  expect(GLOBAL_ROOM_SHORTCUTS).toEqual([
    "/",
    "/focus",
    "/boards",
    "/calendar",
    "/library",
    "/lyceum",
    "/chat",
  ]);

  const hit = resolveGlobalShortcut({
    key: "6",
    metaKey: false,
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
    editable: false,
    hasBlockingModal: false,
  });
  expect(hit).toEqual({ kind: "navigate", path: "/lyceum" });
});

test("Ctrl/Cmd+B, Ctrl/Cmd+J, and Ctrl/Cmd+, resolve cleanly", () => {
  expect(
    resolveGlobalShortcut({
      key: "b",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      editable: false,
      hasBlockingModal: false,
    }),
  ).toEqual({ kind: "toggle-sidebar" });

  expect(
    resolveGlobalShortcut({
      key: "J",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      editable: false,
      hasBlockingModal: false,
    }),
  ).toEqual({ kind: "toggle-agent-drawer" });

  expect(
    resolveGlobalShortcut({
      key: ",",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      editable: false,
      hasBlockingModal: false,
    }),
  ).toEqual({ kind: "navigate", path: "/settings" });
});

test("Global shortcuts are suppressed inside editable inputs and blocking modals, except Escape", () => {
  expect(
    resolveGlobalShortcut({
      key: "1",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      editable: true,
      hasBlockingModal: false,
    }),
  ).toBeNull();

  expect(
    resolveGlobalShortcut({
      key: "j",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      editable: false,
      hasBlockingModal: true,
    }),
  ).toBeNull();

  expect(
    resolveGlobalShortcut({
      key: "Escape",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      editable: true,
      hasBlockingModal: true,
    }),
  ).toEqual({ kind: "dismiss" });
});

test("Deterministic Esc stack always dismisses highest priority layer first", () => {
  const closed: string[] = [];
  const top = pickHighestDismiss([
    { id: "card-pane", priority: DISMISS_PRIORITY.cardDetailPane, dismiss: () => closed.push("card") },
    { id: "drawer", priority: DISMISS_PRIORITY.agentDrawer, dismiss: () => closed.push("drawer") },
    { id: "modal", priority: DISMISS_PRIORITY.blockingModal, dismiss: () => closed.push("modal") },
    { id: "overlay", priority: DISMISS_PRIORITY.boardOverlay, dismiss: () => closed.push("overlay") },
  ]);
  top?.dismiss();
  expect(closed).toEqual(["modal"]);
});

test("Global zoom shortcuts run ahead of hasBlockingModal and editable guards, and F1 respects hasBlockingModal", () => {
  expect(
    resolveGlobalShortcut({
      key: "=",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      editable: true,
      hasBlockingModal: true,
    }),
  ).toEqual({ kind: "zoom-in" });

  expect(
    resolveGlobalShortcut({
      key: "+",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: true,
      editable: true,
      hasBlockingModal: true,
    }),
  ).toEqual({ kind: "zoom-in" });

  expect(
    resolveGlobalShortcut({
      key: "-",
      metaKey: false,
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      editable: true,
      hasBlockingModal: true,
    }),
  ).toEqual({ kind: "zoom-out" });

  expect(
    resolveGlobalShortcut({
      key: "0",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      editable: true,
      hasBlockingModal: true,
    }),
  ).toEqual({ kind: "zoom-reset" });

  expect(
    resolveGlobalShortcut({
      key: "F1",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      editable: true,
      hasBlockingModal: false,
    }),
  ).toEqual({ kind: "open-field-manual" });

  expect(
    resolveGlobalShortcut({
      key: "F1",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      editable: false,
      hasBlockingModal: true,
    }),
  ).toBeNull();
});
