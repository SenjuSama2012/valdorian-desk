import { ContextMenu as ContextMenuPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const DeskContextMenu = ContextMenuPrimitive.Root;
export const DeskContextMenuTrigger = ContextMenuPrimitive.Trigger;

export function DeskContextMenuContent({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        className={cn(
          "z-50 min-w-[11rem] overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-popover-foreground shadow-md",
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export function DeskContextMenuItem({
  className,
  destructive = false,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Item> & { destructive?: boolean }) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(
        "relative flex cursor-pointer select-none items-center gap-2 rounded-[calc(var(--desk-radius)*0.6)] px-2.5 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
        destructive && "text-destructive data-[highlighted]:bg-destructive/15 data-[highlighted]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

export function DeskContextMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  );
}

export type DeskContextAction = {
  id: string;
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export function DeskContextMenuWrapper({
  children,
  actions,
}: {
  children: ReactNode;
  actions: readonly DeskContextAction[];
}) {
  const normal = actions.filter((action) => !action.destructive);
  const destructive = actions.filter((action) => action.destructive);

  return (
    <DeskContextMenu>
      <DeskContextMenuTrigger asChild>{children}</DeskContextMenuTrigger>
      <DeskContextMenuContent>
        {normal.map((action) => (
          <DeskContextMenuItem
            key={action.id}
            disabled={action.disabled}
            onSelect={action.onSelect}
          >
            {action.icon}
            <span>{action.label}</span>
          </DeskContextMenuItem>
        ))}
        {normal.length > 0 && destructive.length > 0 ? <DeskContextMenuSeparator /> : null}
        {destructive.map((action) => (
          <DeskContextMenuItem
            key={action.id}
            destructive
            disabled={action.disabled}
            onSelect={action.onSelect}
          >
            {action.icon}
            <span>{action.label}</span>
          </DeskContextMenuItem>
        ))}
      </DeskContextMenuContent>
    </DeskContextMenu>
  );
}
