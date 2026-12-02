import React from "react";

export interface CgAttributionProps {
  className?: string;
}

/**
 * Mandatory CoinGecko API attribution primitive (AGENTS.md Rule 4).
 * Client-safe: contains zero server-only imports or secrets.
 */
export function CgAttribution({ className = "" }: CgAttributionProps): React.ReactElement {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Data by CoinGecko API"
      className={`inline-flex items-center gap-1.5 text-xs font-medium text-neutral-400 transition-colors hover:text-emerald-400 ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className="inline-block h-2 w-2 rounded-full bg-emerald-400"
      />
      <span>Data by CoinGecko API</span>
    </a>
  );
}
