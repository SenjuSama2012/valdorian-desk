import { describe, expect, test } from "bun:test";

import { parseMentions, type MentionAgent } from "./mentions";

const agents: MentionAgent[] = [
  { id: 1, name: "Diablo", profile: "diablo" },
  { id: 2, name: "Frey One", profile: "frey" },
  { id: 3, name: "Gabiru", profile: "gabiru" },
];

describe("parseMentions", () => {
  test("ignores code fences and email addresses", () => {
    const text = "Ask a@b.com then ```\n@Diablo\n``` and @Frey";
    const parsed = parseMentions(text, agents);
    expect(parsed).toEqual({ ok: true, agentIds: [2] });
  });

  test("matches a name or profile on a word boundary, ignoring case", () => {
    const parsed = parseMentions("(@DIABLO) and @gabiru, not foo@diablo", agents);
    expect(parsed).toEqual({ ok: true, agentIds: [1, 3] });
  });

  test("matches a quoted name and collapses duplicates", () => {
    const parsed = parseMentions('@"Frey One" @frey @Frey', agents);
    expect(parsed).toEqual({ ok: true, agentIds: [2] });
  });

  test("orders hits by room position, not by the order they were typed", () => {
    const parsed = parseMentions("@Gabiru @Diablo", agents);
    expect(parsed).toEqual({ ok: true, agentIds: [1, 3] });
  });

  test("rejects an unknown mention and a mix of known and unknown names", () => {
    expect(parseMentions("Hello @Nobody", agents)).toEqual({
      ok: false,
      error: "Unknown mention @Nobody.",
    });
    expect(parseMentions("@Diablo @Nobody", agents)).toEqual({
      ok: false,
      error: "Unknown mention @Nobody.",
    });
  });

  test("returns no ids when the message does not mention anyone", () => {
    expect(parseMentions("Status?", agents)).toEqual({ ok: true, agentIds: [] });
  });
});
