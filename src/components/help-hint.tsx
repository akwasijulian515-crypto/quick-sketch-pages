import type { ReactNode } from "react";

export function HelpHint({ children }: { children: ReactNode }) {
  return (
    <details className="group relative inline-block align-middle">
      <summary
        aria-label="More information"
        title="More information"
        className="grid size-6 cursor-pointer list-none place-items-center rounded-full border border-border text-xs font-semibold text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      <div className="absolute left-0 top-8 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-popover p-3 text-xs font-normal leading-relaxed text-popover-foreground shadow-lg sm:w-80">
        {children}
      </div>
    </details>
  );
}
