"use client";

// Shown when a list couldn't be loaded, so a failure never looks like an
// empty list. `onRetry` loads it again.
export function LoadFailed({ onRetry, text = "Couldn't load this. Check your connection and try again." }: { onRetry?: () => void; text?: string }) {
  return (
    <div role="alert" className="alert alert-danger row-wrap" style={{ gap: 12, alignItems: "center" }}>
      <span style={{ flex: "1 1 220px" }}>{text}</span>
      {onRetry && <button type="button" className="btn btn-sm" onClick={onRetry}>Try Again</button>}
    </div>
  );
}
