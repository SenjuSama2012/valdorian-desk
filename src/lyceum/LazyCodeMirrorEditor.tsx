import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import { ErrorBoundary } from "@/components/RoomErrorBoundary";
import { useDesk } from "@/desk";
import type { CodeMirrorEditorHandle, CodeMirrorEditorProps } from "./CodeMirrorEditor";
import type { PendingEditorAction, PendingScroll } from "./lyceumWorkspace";

const CodeMirrorEditor = lazy(() =>
  import("./CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor })),
);

export type LazyCodeMirrorEditorProps = CodeMirrorEditorProps & {
  /** Nonce that increments when a pending editor action is queued for this pane. */
  pendingActionNonce: number;
  consumePendingAction: (paneId: string, docKey: string) => PendingEditorAction | null;
  /** Nonce that increments when a pending scroll-to-line is queued for this pane. */
  pendingScrollNonce: number;
  consumePendingScroll: (paneId: string, docKey: string) => PendingScroll | null;
  onHandleReady?: (paneId: string, handle: CodeMirrorEditorHandle | null) => void;
};

function EditorSkeleton() {
  return (
    <div
      aria-label="Loading editor"
      className="flex h-full min-h-[240px] flex-col gap-3 p-6 text-xs text-muted-foreground"
    >
      <div className="h-4 w-1/3 animate-pulse rounded bg-muted" />
      <div className="h-3 w-4/5 animate-pulse rounded bg-muted/70" />
      <div className="h-3 w-3/4 animate-pulse rounded bg-muted/70" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-muted/60" />
    </div>
  );
}

/**
 * Lazy-loaded CodeMirror 6 seam wrapped in `<ErrorBoundary variant="panel">` + non-shifting
 * skeleton `<Suspense>` fallback. Drains queued agent actions & scroll requests both on
 * initial lazy mount AND on subsequent updates.
 */
export function LazyCodeMirrorEditor({
  paneId,
  docKey,
  docTitle,
  value,
  livePreview,
  focusDim,
  readOnly,
  placeholder,
  wikiCandidates,
  citeCandidates,
  customSnippets,
  onOpenSnippetManager,
  onUploadImage,
  onInsertCitationFootnote,
  isWikiLinkResolved,
  wikiVersion,
  onWikiLinkClick,
  onChange,
  onSelectionAction,
  onCommentSelection,
  pendingActionNonce,
  consumePendingAction,
  pendingScrollNonce,
  consumePendingScroll,
  onHandleReady,
}: LazyCodeMirrorEditorProps) {
  const host = useDesk();
  const handleRef = useRef<CodeMirrorEditorHandle | null>(null);
  const callbacksRef = useRef({
    paneId,
    docKey,
    consumePendingAction,
    consumePendingScroll,
    onHandleReady,
  });
  callbacksRef.current = {
    paneId,
    docKey,
    consumePendingAction,
    consumePendingScroll,
    onHandleReady,
  };

  const drainPending = useCallback(() => {
    const handle = handleRef.current;
    if (!handle) {
      return;
    }
    const {
      paneId: curPaneId,
      docKey: curDocKey,
      consumePendingAction: consumeAction,
      consumePendingScroll: consumeScroll,
    } = callbacksRef.current;
    const action = consumeAction(curPaneId, curDocKey);
    if (action) {
      if (action.kind === "replace") {
        handle.replaceSelection(action.text);
      } else {
        handle.insertAtCursor(`\n${action.text}\n`);
      }
    }
    const scroll = consumeScroll(curPaneId, curDocKey);
    if (scroll) {
      handle.scrollToLine(scroll.line);
    }
  }, []);

  const setEditorRef = useCallback(
    (handle: CodeMirrorEditorHandle | null) => {
      handleRef.current = handle;
      callbacksRef.current.onHandleReady?.(callbacksRef.current.paneId, handle);
      if (handle) {
        drainPending();
      }
    },
    [drainPending],
  );

  useEffect(() => {
    drainPending();
  }, [paneId, docKey, pendingActionNonce, pendingScrollNonce, drainPending]);

  return (
    <ErrorBoundary
      host={host}
      resetKey={`${paneId}:${docKey}`}
      variant="panel"
      title="Editor hit an error"
    >
      <Suspense fallback={<EditorSkeleton />}>
        <CodeMirrorEditor
          ref={setEditorRef}
          paneId={paneId}
          docKey={docKey}
          docTitle={docTitle}
          value={value}
          livePreview={livePreview}
          focusDim={focusDim}
          readOnly={readOnly}
          placeholder={placeholder}
          wikiCandidates={wikiCandidates}
          citeCandidates={citeCandidates}
          customSnippets={customSnippets}
          onOpenSnippetManager={onOpenSnippetManager}
          onUploadImage={onUploadImage}
          onInsertCitationFootnote={onInsertCitationFootnote}
          isWikiLinkResolved={isWikiLinkResolved}
          wikiVersion={wikiVersion}
          onWikiLinkClick={onWikiLinkClick}
          onChange={onChange}
          onSelectionAction={onSelectionAction}
          onCommentSelection={onCommentSelection}
        />
      </Suspense>
    </ErrorBoundary>
  );
}
