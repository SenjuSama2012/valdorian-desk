import { buildSafeApiKeyClipboardCommand } from "./GatewayKeyHelper";
import { describe, expect, test } from "bun:test";
import { buildSafeApiKeyClipboardCommand } from "./GatewayKeyHelper";
import { parseMarkdownBlocks } from "../markdown/parser";
import { buildSafeApiKeyClipboardCommand } from "./GatewayKeyHelper";
import {
  DEFAULT_HOMELAB_HOSTS,
  buildAgentEndpoint,
  buildHandoffBrief,
  buildProfileStampHandoff,
  classifyProbeError,
  computeSwappedAgentOrder,
  defaultCardTitleFromReply,
  deriveAgentStatus,
  findMentionQuery,
  formatMentionToken,
  inferAgentCapabilities,
  inferHostLabel,
  isValidProfileSlug,
  parseDuplicateAgentError,
  parseProfileSlugs,
  parseProfileSlugsDetailed,
  partitionGatewayDiscoveries,
  readHomelabHosts,
  reorderHomelabHosts,
  sameGatewayOrigin,
} from "./homelabModel";

describe("homelabModel", () => {
  test("buildAgentEndpoint normalizes host URLs and profile paths", () => {
    expect(buildAgentEndpoint("http://127.0.0.1:8642", "")).toBe(
      "http://127.0.0.1:8642/v1",
    );
    expect(buildAgentEndpoint("http://127.0.0.1:8642/v1/", "frey")).toBe(
      "http://127.0.0.1:8642/p/frey/v1",
    );
    expect(buildAgentEndpoint("http://192.0.2.10:8642/", "diablo")).toBe(
      "http://192.0.2.10:8642/p/diablo/v1",
    );
  });

  test("inferHostLabel matches saved gateway hosts and falls back cleanly", () => {
    const hosts = [
      ...DEFAULT_HOMELAB_HOSTS,
      { id: "peer", label: "Peer Node", hostUrl: "http://192.0.2.10:8642", envPath: "" },
    ];
    expect(
      inferHostLabel("http://127.0.0.1:8642/p/frey/v1", hosts),
    ).toBe("Local Gateway");
    expect(
      inferHostLabel("http://192.0.2.10:8642/v1", hosts),
    ).toBe("Peer Node");
    expect(inferHostLabel("http://127.0.0.1:9999/v1", hosts)).toBe("Local");
    expect(inferHostLabel(null, hosts)).toBe("Unconfigured");
  });

  test("readHomelabHosts falls back to defaults on corrupt JSON", () => {
    const brokenStorage = { getItem: () => "{not-json" };
    expect(readHomelabHosts(brokenStorage)).toHaveLength(1);
  });

  test("sameGatewayOrigin compares exact parsed origins without prefix confusion", () => {
    expect(sameGatewayOrigin("http://192.0.2.10:8642/v1", "http://192.0.2.10:8642")).toBe(true);
    expect(sameGatewayOrigin("http://192.0.2.10:86420/v1", "http://192.0.2.10:8642")).toBe(false);
    expect(sameGatewayOrigin("http://192.0.2.10.evil:8642/v1", "http://192.0.2.10:8642")).toBe(
      false,
    );
    expect(sameGatewayOrigin(null, "http://192.0.2.10:8642")).toBe(false);
  });

  test("isValidProfileSlug and deriveAgentStatus enforce bounds and map gateway probe states", () => {
    expect(isValidProfileSlug("suiren")).toBe(true);
    expect(isValidProfileSlug("agent_1-a")).toBe(true);
    expect(isValidProfileSlug("")).toBe(false);
    expect(isValidProfileSlug("-bad")).toBe(false);
    expect(isValidProfileSlug("../etc")).toBe(false);

    const hosts = [
      { id: "h1", label: "OptiPlex", hostUrl: "http://192.0.2.10:8642", envPath: "" },
    ];
    const agent = { endpoint: "http://192.0.2.10:8642/p/suiren/v1" };
    expect(deriveAgentStatus(agent, hosts, {})).toBe("unknown");
    expect(
      deriveAgentStatus(agent, hosts, {
        h1: {
          ok: true,
          health_ok: true,
          endpoint: "http://192.0.2.10:8642/v1/models",
          latency_ms: 10,
          models: ["hermes-agent"],
          profiles: [],
          verified_profiles: [],
          error: null,
        },
      }),
    ).toBe("online");
    expect(
      deriveAgentStatus(agent, hosts, {
        h1: {
          ok: false,
          health_ok: true,
          endpoint: "http://192.0.2.10:8642/v1/models",
          latency_ms: 10,
          models: [],
          profiles: [],
          verified_profiles: [],
          error: "HTTP 401",
        },
      }),
    ).toBe("auth");
    expect(
      deriveAgentStatus(agent, hosts, {
        h1: {
          ok: false,
          health_ok: false,
          endpoint: "http://192.0.2.10:8642/v1/models",
          latency_ms: 4000,
          models: [],
          profiles: [],
          verified_profiles: [],
          error: "Timed out after 4s",
        },
      }),
    ).toBe("offline");
  });

  test("partitionGatewayDiscoveries separates default, verified, suggested local slugs, and alreadyInDesk", () => {
    const host = {
      id: "optiplex",
      label: "OptiPlex",
      hostUrl: "http://192.0.2.10:8642",
      envPath: "peers/optiplex-12345678.env",
    };
    const agents = [
      {
        id: 2,
        name: "Frey",
        role: "agent",
        endpoint: "http://192.0.2.10:8642/p/frey/v1",
        port: 8642,
        model: "frey",
        profile: "frey",
        env_path: "peers/optiplex-12345678.env",
        last_active: null,
        hermes_session_id: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        reasoning_effort: null,
        position: 1,
      },
    ];

    const online = partitionGatewayDiscoveries(
      host,
      {
        ok: true,
        health_ok: true,
        endpoint: "http://192.0.2.10:8642/v1/models",
        latency_ms: 14,
        models: ["hermes-agent"],
        profiles: ["frey", "gabiru", "suiren"],
        verified_profiles: [
          { slug: "default", model: "hermes-agent" },
          { slug: "suiren", model: "suiren" },
        ],
        error: null,
      },
      agents,
    );
    expect(online.alreadyInDesk.map((a) => a.name)).toEqual(["Frey"]);
    expect(online.defaultCandidate?.endpoint).toBe("http://192.0.2.10:8642/v1");
    expect(online.verifiedNotInDesk.map((item) => item.label)).toEqual(["suiren"]);
    expect(online.suggestedLocalSlugs).toEqual(["gabiru"]);

    const offline = partitionGatewayDiscoveries(
      host,
      {
        ok: false,
        health_ok: true,
        endpoint: "http://192.0.2.10:8642/v1/models",
        latency_ms: 4000,
        models: [],
        profiles: ["frey", "gabiru"],
        verified_profiles: [],
        error: "HTTP 401",
      },
      agents,
    );
    expect(offline.defaultCandidate).toBeNull();
    expect(offline.verifiedNotInDesk).toEqual([]);
    expect(offline.suggestedLocalSlugs).toEqual([]);
    expect(offline.alreadyInDesk).toHaveLength(1);
  });

  test("classifyProbeError categorizes auth, timeout, and unreachable errors accurately", () => {
    const base = {
      ok: false,
      health_ok: false,
      endpoint: "http://192.0.2.10:8642/v1/models",
      latency_ms: 10,
      models: [],
      profiles: [],
      verified_profiles: [],
    };
    expect(classifyProbeError({ ...base, error: "HTTP 401" }).kind).toBe("auth");
    expect(classifyProbeError({ ...base, error: "No API_SERVER_KEY found in peers/optiplex.env" }).kind).toBe("auth");
    expect(classifyProbeError({ ...base, error: "Timed out after 4s" }).kind).toBe("timeout");
    expect(classifyProbeError({ ...base, error: "connection refused" }).kind).toBe("unreachable");
  });

  test("findMentionQuery and formatMentionToken handle multi-word names, emails, and code fences", () => {
    expect(findMentionQuery("Hey @di", 7)).toEqual({ start: 4, end: 7, query: "di" });
    expect(findMentionQuery("email foo@bar", 13)).toBeNull();
    expect(findMentionQuery("```ts\n@di", 9)).toBeNull();
    expect(formatMentionToken("Diablo")).toBe("@Diablo");
    expect(formatMentionToken("Frey One")).toBe('@"Frey One"');
  });

  test("parseMarkdownBlocks parses paragraphs, lists, closed and unclosed code fences safely", () => {
    const blocks = parseMarkdownBlocks("Hello **world**\n\n- First\n- Second\n\n```ts\nconst x = 1;");
    expect(blocks).toEqual([
      { kind: "paragraph", lines: ["Hello **world**"], lineIndex: 0 },
      {
        kind: "list",
        ordered: false,
        items: [
          { text: "First", lineIndex: 2 },
          { text: "Second", lineIndex: 3 },
        ],
        lineIndex: 2,
      },
      { kind: "code", language: "ts", code: "const x = 1;", fenceAt: 5 },
    ]);
  });

  test("defaultCardTitleFromReply strips markdown prefix and truncates long first lines", () => {
    expect(defaultCardTitleFromReply("## Fix NetBird route\nMore details")).toBe("Fix NetBird route");
    const long = "A".repeat(120);
    expect(defaultCardTitleFromReply(long).length).toBeLessThanOrEqual(80);
  });

  test("parseMarkdownBlocks handles headings, tables, blockquotes, and ordered lists", () => {
    const md = "## Summary\n\n| Host | Status |\n| --- | --- |\n| MainRig | Online |\n\n> Watch latency\n\n1. First\n2. Second";
    const blocks = parseMarkdownBlocks(md);
    expect(blocks).toEqual([
      { kind: "heading", level: 2, text: "Summary", lineIndex: 0 },
      { kind: "table", headers: ["Host", "Status"], rows: [["MainRig", "Online"]], lineIndex: 2 },
      { kind: "blockquote", lines: ["Watch latency"], lineIndex: 6 },
      {
        kind: "list",
        ordered: true,
        items: [
          { text: "First", lineIndex: 8 },
          { text: "Second", lineIndex: 9 },
        ],
        lineIndex: 8,
      },
    ]);
  });

  test("inferAgentCapabilities and buildHandoffBrief derive badges and compact context", () => {
    expect(
      inferAgentCapabilities({
        name: "Diablo",
        role: "calendar",
        profile: "diablo",
        endpoint: "http://192.0.2.10:8642/v1",
      }),
    ).toEqual(["CalDAV", "Calendar"]);
    const brief = buildHandoffBrief("Frey", [
      { role: "user", content: "Plan the backup" },
      { role: "assistant", content: "Use restic nightly" },
    ]);
    expect(brief).toContain("Handoff from Frey");
    expect(brief).toContain("Use restic nightly");
  });

  test("parseProfileSlugs splits comma/whitespace lists, strips /p/ prefixes, ignores default, and deduplicates", () => {
    expect(
      parseProfileSlugs("default, diablo, hinata, /p/suiren/v1, DIABLO,  luomen\nshuna"),
    ).toEqual([
      "diablo",
      "hinata",
      "suiren",
      "luomen",
      "shuna",
    ]);
    expect(parseProfileSlugs("   , ;  ")).toEqual([]);
  });

  test("parseProfileSlugsDetailed handles fences, bullets, numbers, JSON arrays, URLs, and ignored tokens", () => {
    const fenced = [
      "Copy this line and paste it into the box:",
      "```text",
      "diablo, `hinata`, http://192.0.2.5:8642/p/suiren/v1/models",
      "```",
      "Extra prose outside the fence is ignored completely.",
    ].join("\n");
    expect(parseProfileSlugsDetailed(fenced)).toEqual({
      slugs: ["diablo", "hinata", "suiren"],
      ignoredCount: 0,
    });

    const noisy = [
      "slugs: [\"frey\", 'gabiru']",
      "- `luomen`",
      "1. shuna",
      "2) default",
      "http://192.0.2.5:8642/v1",
      "../escape",
      "foo@bar.com",
    ].join("\n");
    expect(parseProfileSlugsDetailed(noisy)).toEqual({
      slugs: ["frey", "gabiru", "luomen", "shuna"],
      ignoredCount: 4,
    });
  });

  test("parseDuplicateAgentError parses colon-safe DUPLICATE_AGENT errors", () => {
    expect(parseDuplicateAgentError("DUPLICATE_AGENT:42:Frey: Ops Lead")).toEqual({
      id: 42,
      name: "Frey: Ops Lead",
    });
    expect(parseDuplicateAgentError(new Error("DUPLICATE_AGENT:7:Diablo"))).toEqual({
      id: 7,
      name: "Diablo",
    });
    expect(parseDuplicateAgentError("Some other error")).toBeNull();
    expect(parseDuplicateAgentError("DUPLICATE_AGENT:0:Zero")).toBeNull();
  });

  test("buildProfileStampHandoff validates slug and never interpolates invalid slugs", () => {
    const handoff = buildProfileStampHandoff("suiren");
    expect(handoff).toContain("~/.hermes/profiles/suiren/.env");
    expect(handoff).toContain("0600");
    expect(() => buildProfileStampHandoff("../bad")).toThrow();
    expect(() => buildProfileStampHandoff("http://evil/p/x")).toThrow();
  });

  test("computeSwappedAgentOrder swaps adjacent agents within a group in global order", () => {
    const makeAgent = (id: number, name: string, position: number) => ({
      id,
      name,
      role: "agent",
      endpoint: "http://127.0.0.1:8642/v1",
      port: 8642,
      model: null,
      profile: null,
      env_path: null,
      last_active: null,
      hermes_session_id: null,
      prompt_tokens: 0,
      completion_tokens: 0,
      reasoning_effort: null,
      position,
    });
    const a1 = makeAgent(10, "A1", 1);
    const b1 = makeAgent(20, "B1", 2);
    const a2 = makeAgent(30, "A2", 3);
    const all = [a1, b1, a2];
    const groupA = [a1, a2];

    expect(computeSwappedAgentOrder(all, groupA, 0, "down")).toEqual([30, 20, 10]);
    expect(computeSwappedAgentOrder(all, groupA, 1, "up")).toEqual([30, 20, 10]);
    expect(computeSwappedAgentOrder(all, groupA, 0, "up")).toBeNull();
    expect(computeSwappedAgentOrder(all, groupA, 1, "down")).toBeNull();
  });

  test("reorderHomelabHosts moves hosts up/down safely within bounds", () => {
    const hosts = [
      { id: "h1", label: "One", hostUrl: "http://127.0.0.1:8642", envPath: "", builtin: true },
      { id: "h2", label: "Two", hostUrl: "http://192.0.2.2:8642", envPath: "" },
      { id: "h3", label: "Three", hostUrl: "http://192.0.2.3:8642", envPath: "" },
    ];
    expect(reorderHomelabHosts(hosts, 0, "up").map((h) => h.id)).toEqual(["h1", "h2", "h3"]);
    expect(reorderHomelabHosts(hosts, 0, "down").map((h) => h.id)).toEqual(["h2", "h1", "h3"]);
    expect(reorderHomelabHosts(hosts, 2, "up").map((h) => h.id)).toEqual(["h1", "h3", "h2"]);
    expect(reorderHomelabHosts(hosts, 2, "down").map((h) => h.id)).toEqual(["h1", "h2", "h3"]);
  });

  test("buildSafeApiKeyClipboardCommand emits balanced POSIX shell quoting on linux and macos", () => {
    const linuxCmd = buildSafeApiKeyClipboardCommand("linux");
    const macCmd = buildSafeApiKeyClipboardCommand("macos");
    expect(linuxCmd).toContain(`tr -d '\\r\\n"'\\'`);
    expect(macCmd).toContain(`tr -d '\\r\\n"'\\'`);
    // Count unescaped single quotes (excluding \') — must be even
    const countUnescaped = (cmd: string) => cmd.replace(/\\'/g, "").split("'").length - 1;
    expect(countUnescaped(linuxCmd) % 2).toBe(0);
    expect(countUnescaped(macCmd) % 2).toBe(0);
  });
});
