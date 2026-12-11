import {
  useCallback,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithRef,
  type InputEvent,
} from "react";
import { cn } from "@/lib/utils";

export interface AutoGrowTextareaProps extends ComponentPropsWithRef<"textarea"> {
  /** Override the default starting height (`min-h-[120px]`). */
  minHeightClassName?: string;
  /** Override the default maximum height (`max-h-[40vh]`). */
  maxHeightClassName?: string;
}

/**
 * Accessible, zero-dependency auto-growing textarea.
 * Starts at `min-h-[120px]` (configurable), expands smoothly as text is typed or dictated
 * up to `max-h-[40vh]`, and scrolls cleanly inside once capped.
 */
export function AutoGrowTextarea({
  className,
  minHeightClassName = "min-h-[120px]",
  maxHeightClassName = "max-h-[40vh]",
  onInput,
  ref,
  value,
  defaultValue,
  ...rest
}: AutoGrowTextareaProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);

  const resize = useCallback(() => {
    const el = internalRef.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  const assignRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      internalRef.current = node;
      if (typeof ref === "function") {
        ref(node);
      } else if (ref && typeof ref === "object") {
        ref.current = node;
      }
    },
    [ref],
  );

  useLayoutEffect(() => {
    resize();
  }, [value, defaultValue, resize]);

  const handleInput = useCallback(
    (event: InputEvent<HTMLTextAreaElement>) => {
      resize();
      onInput?.(event);
    },
    [onInput, resize],
  );

  return (
    <textarea
      {...rest}
      ref={assignRef}
      value={value}
      defaultValue={defaultValue}
      onInput={handleInput}
      className={cn(
        "w-full resize-none overflow-y-auto rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        minHeightClassName,
        maxHeightClassName,
        className,
      )}
    />
  );
}
