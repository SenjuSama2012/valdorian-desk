import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeskProvider, type AgentSummary } from "../desk";
import { createPreviewDeskClient } from "../desk/previewAdapter";
import { GatewayAccordionCard, type GatewayAccordionCardProps } from "./GatewayAccordionCard";
import { HomelabHealthProvider, type HomelabHostStorage } from "./homelabHealth";
import { writeHomelabHosts, type HomelabHost } from "./homelabModel";

function makeMemoryStorage(): HomelabHostStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

function makeAgent(id: number, name: string, endpoint: string, profile: string | null = null): AgentSummary {
  return {
    id,
    name,
    role: "agent",
    endpoint,
    port: 8642,
    model: "hermes-agent",
    profile,
    env_path: null,
    last_active: null,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: id,
  };
}

describe("GatewayAccordionCard narrow interface", () => {
  const localHost: HomelabHost = {
    id: "local",
    label: "Local Gateway",
    hostUrl: "http://127.0.0.1:8642",
    envPath: "",
    builtin: true,
  };

  const remoteHost: HomelabHost = {
    id: "optiplex",
    label: "Optiplex",
    hostUrl: "http://optiplex.example.test:8642",
    envPath: "peers/optiplex.env",
  };

  const agents: AgentSummary[] = [
    makeAgent(1, "Diablo", "http://127.0.0.1:8642/v1", null),
    makeAgent(2, "Frey", "http://optiplex.example.test:8642/p/frey/v1", "frey"),
  ];

  test("renders collapsed state with only core props", () => {
    const storage = makeMemoryStorage();
    writeHomelabHosts(storage, [localHost, remoteHost]);

    const props: GatewayAccordionCardProps = {
      host: localHost,
      agents,
      expanded: false,
      onToggleExpand: () => undefined,
      onAgentsChanged: () => undefined,
    };

    const html = renderToStaticMarkup(
      createElement(DeskProvider, {
        host: createPreviewDeskClient(),
        children: createElement(HomelabHealthProvider, {
          storage,
          children: createElement(GatewayAccordionCard, props),
        }),
      }),
    );

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Local Gateway");
    expect(html).toContain("127.0.0.1:8642");
    expect(html).toContain("1 agent");
    expect(html).not.toContain("Edit Gateway");
  });

  test("renders expanded custom gateway with actions, matching agent card, and Remove Gateway button", () => {
    const storage = makeMemoryStorage();
    writeHomelabHosts(storage, [localHost, remoteHost]);

    const html = renderToStaticMarkup(
      createElement(DeskProvider, {
        host: createPreviewDeskClient(),
        children: createElement(HomelabHealthProvider, {
          storage,
          children: createElement(GatewayAccordionCard, {
            host: remoteHost,
            agents,
            expanded: true,
            onToggleExpand: () => undefined,
            onAgentsChanged: () => undefined,
          }),
        }),
      }),
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Optiplex");
    expect(html).toContain("optiplex.example.test:8642");
    expect(html).toContain("Edit Gateway");
    expect(html).toContain("Update Key");
    expect(html).toContain("Re-probe");
    expect(html).toContain("Remove Gateway");
    expect(html).toContain("Frey");
    expect(html).toContain("/p/frey");
    expect(html).not.toContain("Diablo");
  });

  test("hides Remove Gateway on builtin host and renders safely without HomelabHealthProvider", () => {
    const html = renderToStaticMarkup(
      createElement(DeskProvider, {
        host: createPreviewDeskClient(),
        children: createElement(GatewayAccordionCard, {
          host: localHost,
          agents,
          expanded: true,
          onToggleExpand: () => undefined,
          onAgentsChanged: () => undefined,
        }),
      }),
    );

    expect(html).toContain("Local Gateway");
    expect(html).toContain("Set Key");
    expect(html).toContain("Diablo");
    expect(html).not.toContain("Remove Gateway");
  });
});
