import { describe, expect, it } from "bun:test";
import { createPreviewDeskClient } from "./previewAdapter";

describe("previewAdapter Phase 7 methods", () => {
  it("supports board template CRUD, createBoardWithColumns, moveBoardGroup, and addBoardCardWithDetails", async () => {
    const desk = createPreviewDeskClient();

    expect(await desk.listBoardTemplates()).toEqual([]);
    const tpl = await desk.createBoardTemplate("Release", ["Draft", "Ship"]);
    expect(tpl.name).toBe("Release");
    expect(tpl.columns).toEqual(["Draft", "Ship"]);
    expect((await desk.listBoardTemplates()).length).toBe(1);

    const g1 = await desk.createBoardGroup("Ops");
    const g2 = await desk.createBoardGroup("Research");
    const moved = await desk.moveBoardGroup(g2.id, 0);
    expect(moved[0]?.id).toBe(g2.id);
    expect(moved.some((g) => g.id === g1.id)).toBe(true);

    const board = await desk.createBoardWithColumns("Q2", g2.id, tpl.columns);
    const cols = await desk.listColumns(board.id);
    expect(cols.map((c) => c.name)).toEqual(["Draft", "Ship"]);

    const firstCol = cols[0];
    expect(firstCol).toBeDefined();
    if (!firstCol) return;

    await desk.addBoardCardWithDetails(board.id, firstCol.id, "Older", "Desc A", 3);
    const afterSecond = await desk.addBoardCardWithDetails(
      board.id,
      firstCol.id,
      "Newer",
      null,
      null,
    );
    const older = afterSecond.find((c) => c.title === "Older");
    const newer = afterSecond.find((c) => c.title === "Newer");
    expect(newer?.position).toBe(0);
    expect(older?.position).toBe(1);
    expect(older?.priority).toBe(3);
    expect(older?.description).toBe("Desc A");

    const blank = await desk.createBoardWithColumns("Empty", g2.id, []);
    expect(await desk.listColumns(blank.id)).toEqual([]);

    const afterDelete = await desk.deleteBoardTemplate(tpl.id);
    expect(afterDelete).toEqual([]);
  });
});
