export function Footer() {
  return (
    <footer className="border-t border-border/60 py-3.5">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 text-xs text-muted-foreground sm:px-6">
        <p>
          CodeSentinel <span className="text-muted-foreground/50">— self-hosted AI code review</span>
        </p>
        <p className="font-mono text-[11px] text-muted-foreground/60">
          webhook → review → hallucination check → comment
        </p>
      </div>
    </footer>
  );
}
