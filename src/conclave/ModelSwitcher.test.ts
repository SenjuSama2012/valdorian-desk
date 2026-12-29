import { describe, expect, test } from "bun:test";
import type { AgentSummary, HermesGatewayProbe } from "../desk/types";
import {
  MAX_MODEL_ID_CHARS,
  MAX_PINNED_MODELS,
  parsePinnedModels,
  sanitizeModelId,
} from "../desk/roomUiState";
import type { HomelabHost } from "./homelabModel";
import {
  EFFORT_OPTIONS,
  HERMES_MODEL_PRESETS,
  computeAnchoredPopoverPosition,
  extractAgentProfileSlug,
  extractCachedGatewayModels,
  filterModelList,
  filterPresetGroups,
  formatEffortLabel,
  normalizeEffortSelection,
} from "./ModelSwitcher";

function makeAgent(overrides: Partial<AgentSummary> = {}): AgentSummary {
  return {
    id: 1,
    name: "Frey",
    role: "Engineer",
    endpoint: "http://127.0.0.1:8642/p/frey/v1",
    port: 8642,
    model: "claude-sonnet-4",
    profile: "frey",
    env_path: null,
    last_active: null,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: 1,
    ...overrides,
  };
}

describe("ModelSwitcher helpers", () => {
  test("EFFORT_OPTIONS defines Auto, Low, Medium, High, XHigh in order", () => {
    expect(EFFORT_OPTIONS.map((o) => o.value)).toEqual([null, "low", "medium", "high", "xhigh"]);
    expect(EFFORT_OPTIONS.map((o) => o.label)).toEqual([
      "Auto",
      "Low",
      "Medium",
      "High",
      "XHigh",
    ]);
  });

  test("formatEffortLabel formats every valid effort and defaults null/undefined to Auto", () => {
    expect(formatEffortLabel(null)).toBe("Auto");
    expect(formatEffortLabel(undefined)).toBe("Auto");
    expect(formatEffortLabel("low")).toBe("Low");
    expect(formatEffortLabel("medium")).toBe("Medium");
    expect(formatEffortLabel("high")).toBe("High");
    expect(formatEffortLabel("xhigh")).toBe("XHigh");
  });

  test("normalizeEffortSelection strictly allowlists low/medium/high/xhigh and maps others to null", () => {
    expect(normalizeEffortSelection("low")).toBe("low");
    expect(normalizeEffortSelection("  MEDIUM  ")).toBe("medium");
    expect(normalizeEffortSelection("High")).toBe("high");
    expect(normalizeEffortSelection("XHIGH")).toBe("xhigh");

    expect(normalizeEffortSelection(null)).toBeNull();
    expect(normalizeEffortSelection(undefined)).toBeNull();
    expect(normalizeEffortSelection("")).toBeNull();
    expect(normalizeEffortSelection("   ")).toBeNull();
    expect(normalizeEffortSelection("auto")).toBeNull();
    expect(normalizeEffortSelection("extreme")).toBeNull();
    expect(normalizeEffortSelection(42)).toBeNull();
    expect(normalizeEffortSelection({})).toBeNull();
  });

  test("filterModelList trims, deduplicates, and matches case-insensitively", () => {
    const models = [
      "claude-sonnet-4",
      "  gpt-4.1  ",
      "claude-sonnet-4",
      "",
      "   ",
      "anthropic/claude-opus-4",
      "deepseek-r1",
    ];

    expect(filterModelList(models, "")).toEqual([
      "claude-sonnet-4",
      "gpt-4.1",
      "anthropic/claude-opus-4",
      "deepseek-r1",
    ]);

    expect(filterModelList(models, "  CLAUDE ")).toEqual([
      "claude-sonnet-4",
      "anthropic/claude-opus-4",
    ]);

    expect(filterModelList(models, "nonexistent")).toEqual([]);
  });

  test("extractAgentProfileSlug prefers /p/<slug>/v1 URL path over profile field and ignores default", () => {
    expect(
      extractAgentProfileSlug({
        endpoint: "http://127.0.0.1:8642/p/frey/v1",
        profile: "other",
      }),
    ).toBe("frey");

    expect(
      extractAgentProfileSlug({
        endpoint: "http://127.0.0.1:8642/v1",
        profile: "gabiru",
      }),
    ).toBe("gabiru");

    expect(
      extractAgentProfileSlug({
        endpoint: "http://127.0.0.1:8642/v1",
        profile: "default",
      }),
    ).toBeNull();

    expect(
      extractAgentProfileSlug({
        endpoint: "http://127.0.0.1:8642/p/default/v1",
        profile: "",
      }),
    ).toBeNull();
  });

  test("extractCachedGatewayModels seeds from HomelabHealthProvider cache for matching origin", () => {
    const hosts: HomelabHost[] = [
      {
        id: "local",
        label: "Local Gateway",
        hostUrl: "http://127.0.0.1:8642",
        envPath: "",
        builtin: true,
      },
      {
        id: "peer",
        label: "Peer",
        hostUrl: "http://192.0.2.10:8642",
        envPath: "peers/peer.env",
      },
    ];
    const probes: Record<string, HermesGatewayProbe> = {
      local: {
        ok: true,
        health_ok: true,
        endpoint: "http://127.0.0.1:8642",
        latency_ms: 12,
        models: ["hermes-agent", "gpt-4.1"],
        profiles: ["frey"],
        verified_profiles: [{ slug: "frey", model: "claude-sonnet-4" }],
        error: null,
      },
      peer: {
        ok: false,
        health_ok: false,
        endpoint: "http://192.0.2.10:8642",
        latency_ms: 0,
        models: ["stale-model"],
        profiles: [],
        verified_profiles: [],
        error: "Offline",
      },
    };

    const freyModels = extractCachedGatewayModels(makeAgent(), hosts, probes);
    expect(freyModels).toEqual(["claude-sonnet-4", "hermes-agent", "gpt-4.1"]);

    const peerAgent = makeAgent({
      id: 2,
      endpoint: "http://192.0.2.10:8642/v1",
      profile: "",
    });
    expect(extractCachedGatewayModels(peerAgent, hosts, probes)).toEqual([]);

    const unmatchedAgent = makeAgent({
      id: 3,
      endpoint: "http://198.51.100.5:8642/v1",
      profile: "",
    });
    expect(extractCachedGatewayModels(unmatchedAgent, hosts, probes)).toEqual([]);
  });
});

describe("pinnedModels sanitization and cap", () => {
  test("sanitizeModelId trims, strips control characters, and enforces 1..=128 char bounds", () => {
    expect(sanitizeModelId("  anthropic/claude-sonnet-4  ")).toBe("anthropic/claude-sonnet-4");
    expect(sanitizeModelId("model\u0000\n\tid\u007f")).toBe("modelid");
    expect(sanitizeModelId("")).toBeNull();
    expect(sanitizeModelId("   \n\t  ")).toBeNull();
    expect(sanitizeModelId(null)).toBeNull();
    expect(sanitizeModelId(123)).toBeNull();

    const exactMax = "a".repeat(MAX_MODEL_ID_CHARS);
    expect(sanitizeModelId(exactMax)).toBe(exactMax);
    expect(sanitizeModelId("a".repeat(MAX_MODEL_ID_CHARS + 1))).toBeNull();
  });

  test("parsePinnedModels deduplicates preserving order and caps at 50 entries", () => {
    const raw = [
      "claude-sonnet-4",
      "  gpt-4.1  ",
      "claude-sonnet-4",
      "",
      null,
      123,
      "x".repeat(MAX_MODEL_ID_CHARS + 5),
      "deepseek-r1\n",
    ];
    expect(parsePinnedModels(raw)).toEqual(["claude-sonnet-4", "gpt-4.1", "deepseek-r1"]);

    const oversized = Array.from({ length: MAX_PINNED_MODELS + 20 }, (_, i) => `model-${i}`);
    const parsed = parsePinnedModels(oversized);
    expect(parsed).toHaveLength(MAX_PINNED_MODELS);
    expect(parsed[0]).toBe("model-0");
    expect(parsed[MAX_PINNED_MODELS - 1]).toBe(`model-${MAX_PINNED_MODELS - 1}`);
  });
});

describe("HERMES_MODEL_PRESETS and placement helpers", () => {
  test("HERMES_MODEL_PRESETS includes curated provider groups with concrete provider/model IDs", () => {
    const providers = HERMES_MODEL_PRESETS.map((group) => group.provider);
    expect(providers).toEqual([
      "Anthropic",
      "Google",
      "OpenAI",
      "xAI",
      "DeepSeek / OpenRouter",
    ]);

    for (const group of HERMES_MODEL_PRESETS) {
      expect(group.models.length).toBeGreaterThan(0);
      for (const modelId of group.models) {
        expect(sanitizeModelId(modelId)).toBe(modelId);
        expect(modelId.includes("/")).toBe(true);
      }
    }
  });

  test("filterPresetGroups returns all groups on empty query and filters by model ID or provider name", () => {
    const all = filterPresetGroups(HERMES_MODEL_PRESETS, "");
    expect(all).toHaveLength(HERMES_MODEL_PRESETS.length);

    const claude = filterPresetGroups(HERMES_MODEL_PRESETS, "  CLAUDE ");
    expect(claude).toHaveLength(1);
    expect(claude[0]?.provider).toBe("Anthropic");
    expect(claude[0]?.models.every((m) => m.toLowerCase().includes("claude"))).toBe(true);

    const xaiByProvider = filterPresetGroups(HERMES_MODEL_PRESETS, "xai");
    expect(xaiByProvider).toHaveLength(1);
    expect(xaiByProvider[0]?.provider).toBe("xAI");
    expect(xaiByProvider[0]?.models).toContain("x-ai/grok-4");

    const openRouter = filterPresetGroups(HERMES_MODEL_PRESETS, "openrouter");
    expect(openRouter).toHaveLength(1);
    expect(openRouter[0]?.provider).toBe("DeepSeek / OpenRouter");

    const none = filterPresetGroups(HERMES_MODEL_PRESETS, "nonexistent-provider-xyz");
    expect(none).toEqual([]);
  });

  test("computeAnchoredPopoverPosition clamps inside viewport and flips when cramped", () => {
    // Near left edge of a 360px drawer on an 800x600 screen (trigger near bottom-right)
    const drawerRight = computeAnchoredPopoverPosition(
      { top: 520, bottom: 548, left: 680, right: 770, width: 90 },
      { width: 800, height: 600 },
      "up",
    );
    expect(drawerRight.resolvedPlacement).toBe("up");
    expect(drawerRight.width).toBe(320);
    expect(drawerRight.left).toBe(450);
    expect(drawerRight.top).toBeGreaterThanOrEqual(8);

    // Narrow 360px viewport: never clips past left edge
    const narrow = computeAnchoredPopoverPosition(
      { top: 480, bottom: 508, left: 200, right: 340, width: 140 },
      { width: 360, height: 600 },
      "up",
    );
    expect(narrow.left).toBe(20);
    expect(narrow.width).toBe(320);

    // Tiny viewport < 16px clamps cleanly to 0 width / margin 8
    const tiny = computeAnchoredPopoverPosition(
      { top: 4, bottom: 8, left: 2, right: 6, width: 4 },
      { width: 10, height: 10 },
      "down",
    );
    expect(tiny.width).toBe(0);
    expect(tiny.maxHeight).toBe(0);
    expect(tiny.left).toBe(8);

    // Placement "up" near top flips to "down"
    const flipDown = computeAnchoredPopoverPosition(
      { top: 40, bottom: 68, left: 100, right: 200, width: 100 },
      { width: 800, height: 600 },
      "up",
      { align: "left", preferredWidth: 240 },
    );
    expect(flipDown.resolvedPlacement).toBe("down");
    expect(flipDown.left).toBe(100);
    expect(flipDown.top).toBe(74);

    // Placement "down" near bottom flips to "up"
    const flipUp = computeAnchoredPopoverPosition(
      { top: 550, bottom: 578, left: 100, right: 200, width: 100 },
      { width: 800, height: 600 },
      "down",
      { align: "left", preferredWidth: 240, preferredMaxHeight: 220 },
    );
    expect(flipUp.resolvedPlacement).toBe("up");
    expect(flipUp.left).toBe(100);
    expect(flipUp.top).toBeLessThan(550);
  });
});
