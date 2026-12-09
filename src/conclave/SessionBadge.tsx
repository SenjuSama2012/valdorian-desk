export function SessionBadge({
  label,
  model,
  turns,
  promptTokens,
  completionTokens,
}: {
  label: string;
  model: string | null;
  turns: number;
  promptTokens: number;
  completionTokens: number;
}) {
  const showTokens = promptTokens > 0 || completionTokens > 0;
  return (
    <p className="text-xs text-muted-foreground">
      {label}
      {model ? ` · ${model}` : ""}
      {` · ${turns} ${turns === 1 ? "turn" : "turns"}`}
      {showTokens ? ` · ${promptTokens + completionTokens} tokens` : ""}
    </p>
  );
}
