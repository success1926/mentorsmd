"use client";

// The small pause / play button beside anything on the page that moves by
// itself (WCAG 2.2.2).
export function PauseButton({ paused, onToggle, what }: { paused: boolean; onToggle: () => void; what: string }) {
  return (
    <button type="button" className="pause-btn" onClick={onToggle} aria-label={`${paused ? "Play" : "Pause"} ${what}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {paused ? <path d="M7 4.5v15l12-7.5z" /> : <path d="M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z" />}
      </svg>
    </button>
  );
}
