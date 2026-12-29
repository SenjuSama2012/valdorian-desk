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

  test("flushDirtyBuffers returns failedKeys and surfaces toast + frontend error log instead of swallowing", async () => {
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

    const res = await ws.flushDirtyBuffers();
    expect(res.failedKeys).toEqual([key1]);
    expect(toasts.some((t) => t.includes("could not be saved"))).toBe(true);
    expect(logged.length).toBe(1);
  });

  test("handleVaultChanged reloads clean buffer with parseFrontmatter without duplicating YAML", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(
      vault.id,
      "guide.md",
      "---\ntitle: Guide\nstatus: draft\n---\n\nInitial body",
    );

    const toasts: Array<{ msg: string; tone: string }> = [];
    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({
      host,
      schedule: sched.schedule,
      cancel: sched.cancel,
      onToast: (msg, tone) => toasts.push({ msg, tone }),
    });
    await ws.loadInitial();
    const ref = { kind: "vault" as const, vaultId: vault.id, relPath: "guide.md" };
    const key = docKey(ref);
    await ws.openDocument(ref);

    // External edit changes both frontmatter and body
    const updated = await host.vaultWriteNote(
      vault.id,
      "guide.md",
      "---\ntitle: Guide\nstatus: published\n---\n\nExternal body update",
    );

    await ws.handleVaultChanged({
      vaultId: vault.id,
      changedRelPaths: ["guide.md"],
      overflow: false,
    });

    const buf = ws.getState().buffers[key];
    expect(buf?.body).toBe("\nExternal body update");
    expect(buf?.body).not.toContain("status: published");
    expect(buf?.rawFrontmatter).toContain("status: published");
    expect(buf?.properties.find((p) => p.key === "status")?.value).toBe("published");
    expect(buf?.mtimeMs).toBe(updated.mtime_ms);
    expect(buf?.dirty).toBe(false);
    expect(buf?.detached).toBe(false);
    expect(toasts.some((t) => t.tone === "info" && t.msg.includes("from disk"))).toBe(true);
  });

  test("handleVaultChanged suppresses echoes during inFlightSaves and when mtimeMs matches", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(vault.id, "echo.md", "Original");

    let releaseWrite: (() => void) | null = null;
    const origWrite = host.vaultWriteNote.bind(host);
    const origRead = host.vaultReadNote.bind(host);
    let readCount = 0;
    host.vaultReadNote = async (vaultId, relPath) => {
      readCount += 1;
      return origRead(vaultId, relPath);
    };
    host.vaultWriteNote = async (vaultId, relPath, body, expectedMtimeMs) => {
      await new Promise<void>((resolve) => {
        releaseWrite = resolve;
      });
      return origWrite(vaultId, relPath, body, expectedMtimeMs);
    };

    const toasts: string[] = [];
    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({
      host,
      schedule: sched.schedule,
      cancel: sched.cancel,
      onToast: (msg) => toasts.push(msg),
    });
    await ws.loadInitial();
    const ref = { kind: "vault" as const, vaultId: vault.id, relPath: "echo.md" };
    const key = docKey(ref);
    await ws.openDocument(ref);
    readCount = 0;

    // Trigger in-flight save
    ws.editBuffer(key, { body: "Local write in progress" });
    sched.flushTimers();

    // Watcher fires while save is in flight -> must skip read completely
    await ws.handleVaultChanged({
      vaultId: vault.id,
      changedRelPaths: ["echo.md"],
      overflow: false,
    });
    expect(readCount).toBe(0);
    expect(ws.getState().conflicts[key]).toBeUndefined();

    // Complete save -> mtimeMs now matches disk
    releaseWrite?.();
    await ws.flushBuffer(key);

    // Delayed watcher echo arrives with same mtimeMs -> must ignore without toast
    await ws.handleVaultChanged({
      vaultId: vault.id,
      changedRelPaths: ["echo.md"],
      overflow: false,
    });
    expect(readCount).toBe(1);
    expect(toasts).toEqual([]);
    expect(ws.getState().buffers[key]?.body).toBe("Local write in progress");
  });

  test("handleVaultChanged opens ProseCompareModal conflict for dirty buffers while preserving local edits", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(vault.id, "conflict.md", "Base content");

    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({ host, schedule: sched.schedule, cancel: sched.cancel });
    await ws.loadInitial();
    const ref = { kind: "vault" as const, vaultId: vault.id, relPath: "conflict.md" };
    const key = docKey(ref);
    await ws.openDocument(ref);

    // User has unsaved local edits
    ws.editBuffer(key, { body: "Unsaved local prose" });

    // External process updates file on disk
    const ext = await host.vaultWriteNote(
      vault.id,
      "conflict.md",
      "---\ntags: [ext]\n---\n\nExternal disk prose",
    );

    await ws.handleVaultChanged({
      vaultId: vault.id,
      changedRelPaths: ["conflict.md"],
      overflow: false,
    });

    const conflict = ws.getState().conflicts[key];
    expect(conflict).toBeDefined();
    expect(conflict?.incomingBody).toBe("\nExternal disk prose");
    expect(conflict?.incomingRawFrontmatter).toContain("tags: [ext]");
    expect(conflict?.incomingMtimeMs).toBe(ext.mtime_ms);
    // Local dirty edits remain untouched until user chooses
    expect(ws.getState().buffers[key]?.body).toBe("Unsaved local prose");
    expect(ws.getState().buffers[key]?.dirty).toBe(true);
  });

  test("handleVaultChanged handles external deletion for clean (detached) and dirty (preserved) buffers", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(vault.id, "clean.md", "Clean content");
    await host.vaultCreateNote(vault.id, "dirty.md", "Dirty content");

    const toasts: Array<{ msg: string; tone: string }> = [];
    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({
      host,
      schedule: sched.schedule,
      cancel: sched.cancel,
      onToast: (msg, tone) => toasts.push({ msg, tone }),
    });
    await ws.loadInitial();
    const cleanRef = { kind: "vault" as const, vaultId: vault.id, relPath: "clean.md" };
    const dirtyRef = { kind: "vault" as const, vaultId: vault.id, relPath: "dirty.md" };
    const cleanKey = docKey(cleanRef);
    const dirtyKey = docKey(dirtyRef);
    await ws.openDocument(cleanRef);
    await ws.openDocument(dirtyRef);
    ws.editBuffer(dirtyKey, { body: "Unsaved precious work" });

    // Simulate external deletion of both files
    host.vaultReadNote = async () => {
      throw new Error("Vault note not found");
    };

    await ws.handleVaultChanged({
      vaultId: vault.id,
      changedRelPaths: ["clean.md", "dirty.md"],
      overflow: false,
    });

    expect(ws.getState().buffers[cleanKey]?.detached).toBe(true);
    expect(ws.getState().buffers[dirtyKey]?.body).toBe("Unsaved precious work");
    expect(ws.getState().buffers[dirtyKey]?.dirty).toBe(true);
    expect(
      toasts.some((t) => t.tone === "info" && t.msg.includes("moved or removed on disk")),
    ).toBe(true);
    expect(
      toasts.some((t) => t.tone === "error" && t.msg.includes("unsaved edits are still open")),
    ).toBe(true);
  });

  test("handleVaultChanged fans out across all open vault buffers when overflow is true", async () => {
    const host = createPreviewDeskClient();
    const vault = await host.vaultMount("Notes", "/mock/vault", false);
    await host.vaultCreateNote(vault.id, "one.md", "One v1");
    await host.vaultCreateNote(vault.id, "two.md", "Two v1");

    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({ host, schedule: sched.schedule, cancel: sched.cancel });
    await ws.loadInitial();
    const ref1 = { kind: "vault" as const, vaultId: vault.id, relPath: "one.md" };
    const ref2 = { kind: "vault" as const, vaultId: vault.id, relPath: "two.md" };
    await ws.openDocument(ref1);
    await ws.openDocument(ref2);

    await host.vaultWriteNote(vault.id, "one.md", "One v2");
    await host.vaultWriteNote(vault.id, "two.md", "Two v2");

    // Empty changedRelPaths + overflow: true -> must reload both open buffers
    await ws.handleVaultChanged({
      vaultId: vault.id,
      changedRelPaths: [],
      overflow: true,
    });

    expect(ws.getState().buffers[docKey(ref1)]?.body).toBe("One v2");
    expect(ws.getState().buffers[docKey(ref2)]?.body).toBe("Two v2");
  });
});

describe("Wave 2 Vault Explorer & Storage Bridge", () => {
  test("supports exactFileName create, initialActiveVaultId restore, rename remap, copy bridge, and delete-first", async () => {
    const host = createPreviewDeskClient();
    const v = await host.vaultMount("Bridge Vault", "/example/bridge", false);
    const sched = createFakeScheduler();
    const ws = createLyceumWorkspace({
      host,
      schedule: sched.schedule,
      cancel: sched.cancel,
    });
    await ws.loadInitial();
    ws.setActiveVault(v.id);
    await ws.createVaultFolder(v.id, "Inbox");
    await ws.createNoteInFolder("Inbox", "My Idea", "# My Idea\n", { exactFileName: true });
    expect(ws.getState().vaultFiles[v.id]?.some((f) => f.title === "My Idea")).toBe(true);

    const remapped: Array<readonly [string, string]> = [];
    const ws2 = createLyceumWorkspace({
      host,
      initialActiveVaultId: v.id,
      schedule: sched.schedule,
      cancel: sched.cancel,
      onDocKeysRemapped: (pairs) => remapped.push(...pairs),
    });
    await ws2.loadInitial();
    expect(ws2.getState().activeVaultId).toBe(v.id);
    await ws2.openDocument({ kind: "vault", vaultId: v.id, relPath: "Inbox/My Idea.md" });
    expect(await ws2.renameVaultNote(v.id, "Inbox/My Idea.md", "Inbox/Renamed Idea.md")).toBe(true);
    expect(remapped).toEqual([
      [`vault:${v.id}:Inbox/My Idea.md`, `vault:${v.id}:Inbox/Renamed Idea.md`],
    ]);
    expect(ws2.getState().panes[0]?.activeKey).toBe(`vault:${v.id}:Inbox/Renamed Idea.md`);

    // Bridge: Vault note -> Desk Draft (with YAML flow array tags)
    await host.vaultWriteNote(
      v.id,
      "Inbox/Renamed Idea.md",
      "---\ntags: [stoic, notes]\n---\nHello bridge",
    );
    const createdDraft = await ws2.copyVaultNoteToDrafts(v.id, "Inbox/Renamed Idea.md");
    expect(createdDraft?.tags).toEqual(["stoic", "notes"]);
    expect(createdDraft?.body.trim()).toBe("Hello bridge");

    // Bridge: Desk Draft -> Vault
    expect(createdDraft).not.toBeNull();
    if (createdDraft) {
      const copied = await ws2.copyDraftToVault(createdDraft.id, v.id, "Archive");
      expect(copied?.rel_path).toMatch(/^Archive\/renamed-idea.*\.md$/);
      expect(copied?.body).toContain("tags:");
    }

    // Delete-first keeps tab intact when backend delete rejects
    await ws2.openDocument({ kind: "vault", vaultId: v.id, relPath: "Inbox/Renamed Idea.md" });
    expect(await ws2.deleteVaultNote(v.id, "Inbox/Missing.md")).toBe(false);
    expect(ws2.getState().panes[0]?.tabs.includes(`vault:${v.id}:Inbox/Renamed Idea.md`)).toBe(true);
    expect(await ws2.deleteVaultNote(v.id, "Inbox/Renamed Idea.md")).toBe(true);
    expect(ws2.getState().panes[0]?.tabs.includes(`vault:${v.id}:Inbox/Renamed Idea.md`)).toBe(false);
  });
});
