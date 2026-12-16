import { describe, expect, test } from "bun:test";
import { createInProcessBus, parseDockedWebviewErrorPayload } from "./eventBus";
import { createPreviewDeskClient } from "./previewAdapter";
import type { DockedWebviewErrorEvent } from "./types";

describe("Wave 3 DeskHost types, eventBus, and previewAdapter parity", () => {
  test("parseDockedWebviewErrorPayload validates slot/message and bus delivers docked-webview-error", () => {
    const valid: DockedWebviewErrorEvent = {
      slot: "lyceum-research",
      message: "Navigation failed for https://docs.example.test/page",
    };
    expect(parseDockedWebviewErrorPayload(valid)).toEqual(valid);
    expect(
      parseDockedWebviewErrorPayload({ slot: "  library-calibre  ", message: "  Timed out  " }),
    ).toEqual({ slot: "library-calibre", message: "Timed out" });

    expect(parseDockedWebviewErrorPayload(null)).toBeNull();
    expect(parseDockedWebviewErrorPayload({ slot: "", message: "err" })).toBeNull();
    expect(parseDockedWebviewErrorPayload({ slot: "lyceum-research", message: "   " })).toBeNull();
    expect(parseDockedWebviewErrorPayload({ slot: 123, message: "err" })).toBeNull();

    const bus = createInProcessBus();
    const received: DockedWebviewErrorEvent[] = [];
    const unsub = bus.subscribe("docked-webview-error", (payload) => {
      received.push(payload);
    });
    bus.emit("docked-webview-error", valid);
    expect(received).toEqual([valid]);
    unsub();
  });

  test("external MCP tokens validate labels, default to read_only, enforce cap 64, and revoke", async () => {
    const desk = createPreviewDeskClient();

    const initial = await desk.mcpTrustGetPolicy();
    expect(initial.externalTokens).toEqual([]);

    // Rejects empty, control chars, and >64 chars
    await expect(desk.mcpTrustCreateExternalToken("   ")).rejects.toThrow();
    await expect(desk.mcpTrustCreateExternalToken("bad\nlabel")).rejects.toThrow();
    await expect(desk.mcpTrustCreateExternalToken("a".repeat(65))).rejects.toThrow();

    // Default tier is read_only
    const createdRo = await desk.mcpTrustCreateExternalToken("  Antigravity RO  ");
    expect(createdRo.token.length).toBe(64);
    expect(createdRo.record.label).toBe("Antigravity RO");
    expect(createdRo.record.tier).toBe("read_only");

    const createdStd = await desk.mcpTrustCreateExternalToken("Claude Code", "standard");
    expect(createdStd.record.tier).toBe("standard");

    const policy = await desk.mcpTrustGetPolicy();
    expect(policy.externalTokens).toHaveLength(2);
    expect(policy.externalTokens.map((t) => t.label)).toEqual(["Antigravity RO", "Claude Code"]);

    expect(await desk.mcpTrustRevokeExternalToken(createdRo.record.id)).toBe(true);
    expect(await desk.mcpTrustRevokeExternalToken(createdRo.record.id)).toBe(false);
    expect((await desk.mcpTrustGetPolicy()).externalTokens).toHaveLength(1);

    // Fill up to 64 total external tokens and verify #65 is rejected
    for (let i = 0; i < 63; i += 1) {
      await desk.mcpTrustCreateExternalToken(`Client ${i}`);
    }
    expect((await desk.mcpTrustGetPolicy()).externalTokens).toHaveLength(64);
    await expect(desk.mcpTrustCreateExternalToken("Overflow")).rejects.toThrow(/64/);
  });

  test("Forgejo badge config, ref status, and board card forgejo_ref CRUD work end-to-end", async () => {
    const desk = createPreviewDeskClient();

    expect(await desk.getForgejoBadgeConfig()).toEqual({
      configured: false,
      base_url: null,
      allow_local_http: false,
    });

    // Unconfigured fetch fails
    await expect(desk.fetchForgejoRefStatus("org/repo#1")).rejects.toThrow(/not configured/i);

    // Plain http rejected without allowLocalHttp; userinfo/query/control token rejected
    await expect(
      desk.setForgejoBadgeConfig("http://forgejo.example.test", "tok_abc", false),
    ).rejects.toThrow();
    await expect(
      desk.setForgejoBadgeConfig("https://user:pass@forgejo.example.test", "tok_abc", false),
    ).rejects.toThrow();
    await expect(
      desk.setForgejoBadgeConfig("https://forgejo.example.test", "tok\r\nbad", false),
    ).rejects.toThrow();

    const saved = await desk.setForgejoBadgeConfig(
      "https://forgejo.example.test/",
      "tok_secret_123",
      false,
    );
    expect(saved).toEqual({
      configured: true,
      base_url: "https://forgejo.example.test",
      allow_local_http: false,
    });
    expect(JSON.stringify(saved)).not.toContain("tok_secret_123");

    const status = await desk.fetchForgejoRefStatus("  org-1/desk_repo#42  ");
    expect(status.forgejo_ref).toBe("org-1/desk_repo#42");
    expect(status.number).toBe(42);
    expect(status.state).toBe("open");
    expect(status.url).toBe("https://forgejo.example.test/org-1/desk_repo/issues/42");

    // Board card forgejo_ref
    const cards = await desk.addBoardCard(1, 1, "Link Forgejo issue");
    const card = cards[0];
    expect(card).toBeDefined();
    if (card) {
      await expect(desk.setBoardCardForgejoRef(card.id, "../evil/repo#1")).rejects.toThrow();
      const linked = await desk.setBoardCardForgejoRef(card.id, "  senju/valdorian-desk#39  ");
      expect(linked.forgejo_ref).toBe("senju/valdorian-desk#39");

      const cleared = await desk.setBoardCardForgejoRef(card.id, "   ");
      expect(cleared.forgejo_ref).toBeNull();
    }

    await desk.clearForgejoBadgeConfig();
    expect(await desk.getForgejoBadgeConfig()).toEqual({
      configured: false,
      base_url: null,
      allow_local_http: false,
    });
  });

  test("offline outbox CRUD, atomic claim, sending guard, and docked external open work", async () => {
    const desk = createPreviewDeskClient();
    const agent = await desk.addAgent(
      "Hermes Preview",
      "assistant",
      "https://hermes.example.test:8642/v1",
      "default",
      "default",
    );

    // Scope validation
    await expect(desk.enqueueOfflineTurn(agent.id, "agent", "extra", "hi")).rejects.toThrow();
    await expect(desk.enqueueOfflineTurn(agent.id, "room", null, "hi")).rejects.toThrow();
    await expect(desk.enqueueOfflineTurn(agent.id, "agent", null, "   ")).rejects.toThrow();

    const first = await desk.enqueueOfflineTurn(agent.id, "agent", null, "First queued turn");
    const second = await desk.enqueueOfflineTurn(agent.id, "room", "room-7", "Second queued turn");
    expect(first.gateway_origin).toBe("https://hermes.example.test:8642");
    expect(first.status).toBe("queued");
    expect(second.scope_kind).toBe("room");
    expect(second.scope_id).toBe("room-7");

    expect(await desk.listOfflineOutbox()).toHaveLength(2);

    // Claim oldest queued item for origin
    const claimed = await desk.claimNextOfflineOutboxItem("https://hermes.example.test:8642/chat");
    expect(claimed?.id).toBe(first.id);
    expect(claimed?.status).toBe("sending");

    // Cannot edit or delete while sending
    await expect(desk.updateOfflineOutboxPrompt(first.id, "Edited")).rejects.toThrow(/sending/i);
    expect(await desk.deleteOfflineOutboxItem(first.id)).toBe(false);

    // Mark failed, then editing prompt re-queues and clears last_error
    const failed = await desk.updateOfflineOutboxStatus(first.id, "failed", "Gateway timeout");
    expect(failed.status).toBe("failed");
    expect(failed.last_error).toBe("Gateway timeout");

    const edited = await desk.updateOfflineOutboxPrompt(first.id, "Retry turn");
    expect(edited.prompt).toBe("Retry turn");
    expect(edited.status).toBe("queued");
    expect(edited.last_error).toBeNull();

    // Delete non-sending items
    expect(await desk.deleteOfflineOutboxItem(first.id)).toBe(true);
    expect(await desk.deleteOfflineOutboxItem(second.id)).toBe(true);
    expect(await desk.listOfflineOutbox()).toEqual([]);

    // Docked external URL validation
    await expect(
      desk.openDockedSlotExternal("lyceum-research", "https://docs.example.test/guide"),
    ).resolves.toBeUndefined();
    await expect(
      desk.openDockedSlotExternal("invalid-slot", "https://docs.example.test/guide"),
    ).rejects.toThrow();
    await expect(
      desk.openDockedSlotExternal("library-calibre", "javascript:alert(1)"),
    ).rejects.toThrow();
  });
});
