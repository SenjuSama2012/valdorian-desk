import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "@/desk/previewAdapter";
import { createBoardCardWithDescription } from "./BoardTargetPicker";

describe("createBoardCardWithDescription", () => {
  test("creates card, identifies highest ID in target column, and saves description", async () => {
    const host = createPreviewDeskClient();
    const boards = await host.listBoards();
    const board = boards[0];
    expect(board).toBeDefined();
    if (!board) return;

    const cols = await host.listColumns(board.id);
    const col1 = cols[0];
    const col2 = cols[1];
    expect(col1).toBeDefined();
    expect(col2).toBeDefined();
    if (!col1 || !col2) return;

    // Seed an existing card in col2 and col1
    await host.addBoardCard(board.id, col2.id, "Other column card");
    await host.addBoardCard(board.id, col1.id, "Older card");

    const created = await createBoardCardWithDescription(
      host,
      board.id,
      col1.id,
      "  New synthesis card  ",
      "  Captured from Adler rail  ",
    );

    expect(created).not.toBeNull();
    expect(created?.title).toBe("New synthesis card");
    expect(created?.column_id).toBe(col1.id);

    const refreshed = await host.listBoardCards(board.id);
    const saved = refreshed.find((c) => c.id === created?.id);
    expect(saved?.description).toBe("Captured from Adler rail");
  });

  test("returns null without writing when title is blank", async () => {
    const host = createPreviewDeskClient();
    const result = await createBoardCardWithDescription(host, 1, 1, "   ", "ignored");
    expect(result).toBeNull();
  });
});
