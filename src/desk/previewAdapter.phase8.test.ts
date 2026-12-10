import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "./previewAdapter";

describe("previewAdapter phase 8 assignee & placement verbs", () => {
  test("custom assignees CRUD, roster merge, multi-assignee cards, listAssignedCards, and atomic placement", async () => {
    const desk = createPreviewDeskClient();

    const created = await desk.createBoardAssignee("QA Lead", "role");
    expect(created.slug).toBe("qa-lead");
    expect(created.kind).toBe("role");

    const listed = await desk.listBoardAssignees();
    expect(listed.some((item) => item.slug === "qa-lead")).toBe(true);

    const roster = await desk.listAssigneeRoster();
    expect(roster.some((item) => item.slug === "qa-lead" && item.custom_id === created.id)).toBe(
      true,
    );

    const boards = await desk.listBoards();
    const board = boards[0];
    expect(board).toBeDefined();
    if (!board) return;
    const cols = await desk.listColumns(board.id);
    const col1 = cols[0];
    const col2 = cols[1];
    if (!col1 || !col2) return;

    const afterAdd = await desk.addBoardCardWithDetails(
      board.id,
      col1.id,
      "Phase 8 card",
      "Details",
      2,
      ["qa-lead", "me"],
    );
    const card = afterAdd.find((item) => item.title === "Phase 8 card");
    expect(card).toBeDefined();
    if (!card) return;
    expect(card.assignees).toEqual(["qa-lead", "me"]);

    const afterAddOne = await desk.addBoardCardAssignee(card.id, "ops");
    expect(afterAddOne.find((c) => c.id === card.id)?.assignees).toEqual([
      "qa-lead",
      "me",
      "ops",
    ]);

    const afterRemoveOne = await desk.removeBoardCardAssignee(card.id, "me");
    expect(afterRemoveOne.find((c) => c.id === card.id)?.assignees).toEqual(["qa-lead", "ops"]);

    const assigned = await desk.listAssignedCards("qa-lead", board.id, false);
    expect(assigned.map((c) => c.id)).toContain(card.id);

    const neighborList = await desk.addBoardCardWithDetails(board.id, col2.id, "Neighbor", null, 1);
    const neighbor = neighborList.find((c) => c.title === "Neighbor");
    expect(neighbor).toBeDefined();
    if (!neighbor) return;

    const placed = await desk.placeBoardCardWithAssignees(
      card.id,
      col2.id,
      0,
      ["ops"],
      { mode: "set", value: 1 },
      [{ id: neighbor.id, priority: 2 }],
    );
    const placedCard = placed.find((c) => c.id === card.id);
    const placedNeighbor = placed.find((c) => c.id === neighbor.id);
    expect(placedCard?.column_id).toBe(col2.id);
    expect(placedCard?.assignees).toEqual(["ops"]);
    expect(placedCard?.priority).toBe(1);
    expect(placedNeighbor?.priority).toBe(2);

    const remaining = await desk.deleteBoardAssignee(created.id);
    expect(remaining.some((item) => item.id === created.id)).toBe(false);
  });
});
