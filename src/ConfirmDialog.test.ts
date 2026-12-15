import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmDialog, resolveConfirmButtonVariant } from "./ConfirmDialog";
import { DismissStackProvider } from "./hooks/use-global-shortcuts";

describe("ConfirmDialog", () => {
  test("resolves confirm button variant from destructive flag", () => {
    expect(resolveConfirmButtonVariant(true)).toBe("destructive");
    expect(resolveConfirmButtonVariant(false)).toBe("default");
  });

  test("renders theme-aligned alertdialog with destructive confirm by default", () => {
    const html = renderToStaticMarkup(
      createElement(
        DismissStackProvider,
        null,
        createElement(ConfirmDialog, {
          title: "Delete board?",
          body: "This removes all columns and cards.",
          confirmLabel: "Delete",
          onConfirm: () => undefined,
          onCancel: () => undefined,
        }),
      ),
    );

    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("aria-labelledby=");
    expect(html).toContain("aria-describedby=");
    expect(html).toContain("max-h-[85vh]");
    expect(html).toContain("bg-card");
    expect(html).toContain("text-card-foreground");
    expect(html).toContain("border-border");
    expect(html).toContain("border-radius:var(--desk-radius)");
    expect(html).toContain('data-variant="outline"');
    expect(html).toContain('data-variant="destructive"');
    expect(html).not.toContain("palette-backdrop");
    expect(html).not.toContain("confirm-dialog");
    expect(html).not.toContain("#e2664b");
  });

  test("supports non-destructive confirm button, omits aria-describedby on empty body, and renders queue badge", () => {
    const html = renderToStaticMarkup(
      createElement(
        DismissStackProvider,
        null,
        createElement(ConfirmDialog, {
          title: "Approve this change",
          body: "   ",
          confirmLabel: "Approve",
          destructive: false,
          queue: { index: 2, total: 4 },
          onConfirm: () => undefined,
          onCancel: () => undefined,
        }),
      ),
    );

    expect(html).toContain('role="alertdialog"');
    expect(html).toContain("aria-labelledby=");
    expect(html).not.toContain("aria-describedby=");
    expect(html).toContain('data-variant="default"');
    expect(html).not.toContain('data-variant="destructive"');
    expect(html).toContain("2 of 4");
  });
});
