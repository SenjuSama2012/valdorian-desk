import { describe, expect, test } from "bun:test";
import { composeDeskClient, type DeskClientSlices, type DeskHost, type DeskSliceName } from "./client";
import { createInProcessBus } from "./eventBus";
import { createPreviewDeskClient, createPreviewDeskSlices } from "./previewAdapter";
import type {
  BoardsHost,
  ConclaveHost,
  FocusHost,
  LibraryHost,
  LyceumHost,
  SyncHost,
  SystemHost,
} from "./slices";
import { createTauriDeskSlices } from "./tauri/slices";

const DESK_HOST_ONLY_KEYS: ReadonlySet<string> = new Set([
  "isDesktop",
  "subscribe",
  "subscribeReady",
  "pickFile",
  "pickDirectory",
  "saveFile",
  "openExternalUrl",
  "setWindowTheme",
  "mcpApprove",
  "mcpDeny",
  "mcpListenerError",
]);

const ALL_SLICE_NAMES: readonly DeskSliceName[] = [
  "boards",
  "conclave",
  "focus",
  "library",
  "lyceum",
  "sync",
  "system",
];

function collectSliceKeys(slices: DeskClientSlices): {
  perSlice: Record<DeskSliceName, string[]>;
  all: string[];
  duplicates: string[];
} {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const perSlice: Record<DeskSliceName, string[]> = {
    boards: [],
    conclave: [],
    focus: [],
    library: [],
    lyceum: [],
    sync: [],
    system: [],
  };

  for (const name of ALL_SLICE_NAMES) {
    const keys = Object.keys(slices[name]).sort();
    perSlice[name] = keys;
    for (const key of keys) {
      if (seen.has(key)) {
        duplicates.push(`${name}.${key}`);
      }
      seen.add(key);
    }
  }

  return {
    perSlice,
    all: [...seen].sort(),
    duplicates,
  };
}

describe("DeskHost domain slices", () => {
  test("all seven slices are disjoint and cover every DeskClient method", () => {
    const previewSlices = createPreviewDeskSlices();
    const collected = collectSliceKeys(previewSlices);

    expect(collected.duplicates).toEqual([]);
    for (const name of ALL_SLICE_NAMES) {
      expect(collected.perSlice[name].length).toBeGreaterThan(0);
    }

    const composed = composeDeskClient(previewSlices);
    expect(Object.keys(composed).sort()).toEqual(collected.all);

    const previewHost = createPreviewDeskClient();
    const hostClientKeys = Object.keys(previewHost)
      .filter((key) => !DESK_HOST_ONLY_KEYS.has(key))
      .sort();
    expect(hostClientKeys).toEqual(collected.all);
  });

  test("Tauri and Preview domain slices expose identical method sets per slice", () => {
    const previewCollected = collectSliceKeys(createPreviewDeskSlices());
    const tauriCollected = collectSliceKeys(createTauriDeskSlices(createInProcessBus()));

    expect(tauriCollected.duplicates).toEqual([]);
    for (const name of ALL_SLICE_NAMES) {
      expect(tauriCollected.perSlice[name]).toEqual(previewCollected.perSlice[name]);
    }
    expect(tauriCollected.all).toEqual(previewCollected.all);
  });

  test("DeskHost is directly assignable to every narrow domain slice interface", async () => {
    const host: DeskHost = createPreviewDeskClient();

    async function countBoards(boards: BoardsHost): Promise<number> {
      return (await boards.listBoards()).length;
    }
    async function countAgents(conclave: ConclaveHost): Promise<number> {
      return (await conclave.listAgents()).length;
    }
    async function countFocusLines(focus: FocusHost): Promise<number> {
      return (await focus.listFocusLines()).length;
    }
    async function countBooks(library: LibraryHost): Promise<number> {
      return (await library.listBooks()).length;
    }
    async function countDrafts(lyceum: LyceumHost): Promise<number> {
      return (await lyceum.listDrafts()).length;
    }
    async function isSignedIn(sync: SyncHost): Promise<boolean> {
      return (await sync.authGetStatus()).signed_in;
    }
    async function readPort(system: SystemHost): Promise<number> {
      return (await system.deskSettings()).mcp_port;
    }

    expect(await countBoards(host)).toBe(1);
    expect(await countAgents(host)).toBe(3);
    expect(await countFocusLines(host)).toBe(0);
    expect(await countBooks(host)).toBe(1);
    expect(await countDrafts(host)).toBe(0);
    expect(await isSignedIn(host)).toBe(false);
    expect(await readPort(host)).toBe(14210);
  });

  test("modular preview slices preserve cross-domain state coordination", async () => {
    const host = createPreviewDeskClient();

    // Focus -> Boards: graduating a Focus line creates a board card
    const line = await host.addFocusLine("Ship Candidate 03");
    const graduated = await host.graduateFocusLine(line.id, 1, 1);
    const cardsAfterGraduate = await host.listBoardCards(1);
    expect(cardsAfterGraduate.some((c) => c.id === graduated.id && c.title === "Ship Candidate 03")).toBe(true);

    // Lyceum -> Boards: pushing a draft creates a board card
    const draft = await host.saveDraft(null, "Architecture Note", "Body text");
    const pushed = await host.pushDraftToBoardColumn(draft.id, 1, 2, true);
    const cardsAfterPush = await host.listBoardCards(1);
    expect(cardsAfterPush.some((c) => c.id === pushed.id && c.title === "Architecture Note")).toBe(true);

    // Conclave -> Boards & System: newly added agent appears in assignee roster and MCP trust accepts it
    const agent = await host.addAgent("Benimaru", "ops", "http://127.0.0.1:8642/v1", "hermes-agent", "benimaru");
    const roster = await host.listAssigneeRoster();
    expect(roster.some((entry) => entry.slug === "benimaru" && entry.agent_id === agent.id)).toBe(true);
    const token = await host.mcpTrustCreateAgentToken(agent.id, "standard");
    expect(token.agentId).toBe(agent.id);

    // Lyceum Vault Explorer preview parity
    const vault = await host.vaultMount("Test Vault", "/example/vault", false);
    expect(await host.vaultCreateFolder(vault.id, "Research/Empty")).toBe("Research/Empty");
    expect(await host.vaultListFolders(vault.id)).toEqual(["Research", "Research/Empty"]);
    await host.vaultCreateNote(vault.id, "Research/Alpha.md", "# Alpha");
    const renamed = await host.vaultRenameNote(vault.id, "Research/Alpha.md", "Research/Beta.md");
    expect(renamed.title).toBe("Beta");
    expect(await host.vaultRenameFolder(vault.id, "Research", "Research2")).toBe("Research2");
    await expect(host.vaultDeleteFolder(vault.id, "Research2")).rejects.toThrow("empty folders");
    await host.vaultDeleteNote(vault.id, "Research2/Beta.md");
    await host.vaultDeleteFolder(vault.id, "Research2/Empty");
    await host.vaultDeleteFolder(vault.id, "Research2");
    await host.vaultRevealInOs(vault.id, null);
  });
});
