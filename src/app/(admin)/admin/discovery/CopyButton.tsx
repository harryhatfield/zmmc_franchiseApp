"use client";

import { useState } from "react";
import { secondaryButtonClass } from "@/components/ui";

/** Copy text to the clipboard, for pasting into a spreadsheet or e-signing tool. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [note, setNote] = useState("");
  return (
    <span className="inline-flex items-center gap-3">
      <button
        type="button"
        className={secondaryButtonClass}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setNote("Copied.");
          } catch {
            setNote("Your browser blocked copying. Use Download instead.");
          }
        }}
      >
        {label}
      </button>
      <span role="status" className="text-sm text-muted">
        {note}
      </span>
    </span>
  );
}
