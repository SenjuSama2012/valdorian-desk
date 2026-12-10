import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "@/desk/previewAdapter";
import { docKey } from "./lyceumModel";
import { createLyceumWorkspace } from "./lyceumWorkspace";

function createFakeScheduler() {
  let nextId = 1;
  const tasks = new Map<number, () => void>();
  return {
    schedule: (fn: () => void, _ms: number) => {
      const id = nextId++;
      tasks.set(id, fn);
      return id;
    },
    cancel: (id: unknown) => {
      if (typeof id === "number") {
        tasks.delete(id);
      }
    },
    flushTimers: () => {
      const pending = Array.from(tasks.entries());
      tasks.clear();
      for (const [, fn] of pending) {
        fn();
      }
    },
  };
}

describe("LyceumWorkspace headless engine", () => {
  test("enforces single-flight save lock + trailing dirty flush without false self-CONFLICT", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(vault.id, "alpha.md", "Initial body");

    let releaseFirstWrite: (() => void) | null = null;
    const origWrite = host.vaultWriteNote.bind(host);
    let writeCalls = 0;
    host.vaultWriteNote = async (vaultId, relPath, body, expectedMtimeMs) => {
      writeCalls += 1;
      if (writeCalls === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstWrite = resolve;
        });
      }
      return origWrite(vaultId, relPath, body, expectedMtimeMs);
    };

    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({ host, schedule: sched.schedule, cancel: sched.cancel });
    await ws.loadInitial();
    const ref = { kind: "vault" as const, vaultId: vault.id, relPath: "alpha.md" };
    const key = docKey(ref);
    await ws.openDocument(ref);

    // Edit 1 + trigger save (in-flight)
    ws.editBuffer(key, { body: "First edit" });
    sched.flushTimers();
    expect(writeCalls).toBe(1);

    // Edit 2 arrives WHILE save 1 is in flight -> must NOT fire a concurrent write!
    ws.editBuffer(key, { body: "Second edit mid-flight" });
    expect(writeCalls).toBe(1);

    // Release save 1 -> trailing save automatically fires with the updated mtimeMs (zero CONFLICT!)
    releaseFirstWrite?.();
    await ws.flushBuffer(key);

    expect(writeCalls).toBe(2);
    expect(Object.keys(ws.getState().conflicts)).toEqual([]);
    const onDisk = await host.vaultReadNote(vault.id, "alpha.md");
    expect(onDisk.body).toBe("Second edit mid-flight");
    expect(ws.getState().buffers[key]?.dirty).toBe(false);
  });

  test("resolves Vault CONFLICT TOCTOU-safely on Keep Mine (passing incomingMtimeMs) and deletes frontmatter on Apply Disk", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(
      vault.id,
      "spec.md",
      "---\ntitle: Spec\ntags: [a]\n---\n\nOriginal body",
    );

    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({ host, schedule: sched.schedule, cancel: sched.cancel });
    await ws.loadInitial();
    const ref = { kind: "vault" as const, vaultId: vault.id, relPath: "spec.md" };
    const key = docKey(ref);
    await ws.openDocument(ref);
    expect(ws.getState().buffers[key]?.rawFrontmatter).toContain("title: Spec");

    // External edit #1 modifies file on disk AND removes frontmatter completely
    const ext1 = await host.vaultWriteNote(vault.id, "spec.md", "Disk v1 without frontmatter");

    // Local edit -> triggers CONFLICT
    ws.editBuffer(key, { body: "My local edit" });
    const outcome = await ws.flushBuffer(key);
    expect(outcome).toBe("conflict");
    expect(ws.getState().conflicts[key]?.incomingMtimeMs).toBe(ext1.mtime_ms);
    expect(ws.getState().conflicts[key]?.incomingRawFrontmatter).toBeNull();

    // External edit #2 happens BEFORE user clicks "Keep Mine" (TOCTOU race!)
    const ext2 = await host.vaultWriteNote(vault.id, "spec.md", "Disk v2 third change");

    // "Keep Mine" passes ext1.mtime_ms (NEVER null) -> catches ext2 and re-prompts cleanly!
    await ws.resolveConflict(key, "keep-mine");
    expect(ws.getState().conflicts[key]?.incomingMtimeMs).toBe(ext2.mtime_ms);
    expect(ws.getState().conflicts[key]?.incomingBody).toBe("Disk v2 third change");

    // Now user clicks "Apply Disk" -> replaces rawFrontmatter with null (does NOT resurrect old frontmatter!)
    await ws.resolveConflict(key, "apply-disk");
    expect(ws.getState().conflicts[key]).toBeUndefined();
    expect(ws.getState().buffers[key]?.rawFrontmatter).toBeNull();
    expect(ws.getState().buffers[key]?.properties).toEqual([]);
    expect(ws.getState().buffers[key]?.body).toBe("Disk v2 third change");
    expect(ws.getState().buffers[key]?.dirty).toBe(false);
  });

  test("binds queued agent actions to paneId+docKey, drains after lazy mount, and clears on tab switch or readOnly", async () => {
    const host = createPreviewDeskClient();
    const d1 = await host.saveDraftMeta(null, "Draft 1", "Body 1", "", []);
    const d2 = await host.saveDraftMeta(null, "Draft 2", "Body 2", "", []);
    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({ host, schedule: sched.schedule, cancel: sched.cancel });
    await ws.loadInitial(d1.id);

    const key1 = docKey({ kind: "draft", draftId: d1.id });
    const key2 = docKey({ kind: "draft", draftId: d2.id });
    await ws.openDocument({ kind: "draft", draftId: d2.id });
    ws.setActiveTab("pane-1", key1);

    // Queue insert while CodeMirror hasn't mounted yet
    await ws.queueAgentAction({ kind: "insert", text: "Hello from Hermes" });
    // Mismatched docKey cannot consume it
    expect(ws.consumePendingEditorAction("pane-1", key2)).toBeNull();
    // Matching paneId + docKey consumes it once
    const consumed = ws.consumePendingEditorAction("pane-1", key1);
    expect(consumed?.text).toBe("Hello from Hermes");
    expect(ws.consumePendingEditorAction("pane-1", key1)).toBeNull();

    // Switching tabs clears any unconsumed queued action
    await ws.queueAgentAction({ kind: "replace", text: "Should be cleared" });
    ws.setActiveTab("pane-1", key2);
    expect(ws.consumePendingEditorAction("pane-1", key1)).toBeNull();
  });

  test("flushAll returns failedKeys and surfaces toast + frontend error log instead of swallowing", async () => {
    const host = createPreviewDeskClient();
    const d1 = await host.saveDraftMeta(null, "Draft 1", "Body", "", []);
    const toasts: string[] = [];
    const logged: string[] = [];
    host.saveDraftMeta = async () => {
      throw new Error("Disk full");
    };
    host.logFrontendError = async (_level, _source, message) => {
      logged.push(message);
    };

    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({
      host,
      schedule: sched.schedule,
      cancel: sched.cancel,
      onToast: (msg) => toasts.push(msg),
    });
    await ws.loadInitial(d1.id);
    const key1 = docKey({ kind: "draft", draftId: d1.id });
    ws.editBuffer(key1, { body: "Unsaved work" });

    const res = await ws.flushAll();
    expect(res.failedKeys).toEqual([key1]);
    expect(toasts.some((t) => t.includes("could not be saved"))).toBe(true);
    expect(logged.length).toBe(1);
  });
});
