import { describe, expect, test } from "bun:test";
import { parseMarkdownBlocks } from "../markdown/parser";
import {
  DEFAULT_HOMELAB_HOSTS,
  buildAgentEndpoint,
  buildHandoffBrief,
  classifyProbeError,
  defaultCardTitleFromReply,
  deriveAgentStatus,
  findMentionQuery,
  formatMentionToken,
  inferAgentCapabilities,
  inferHostLabel,
  isValidProfileSlug,
  parseProfileSlugs,
  partitionGatewayDiscoveries,
  readHomelabHosts,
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
});
