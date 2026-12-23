import type { JSX } from "@solidjs/web";

/**
 * overleaf-mcp brand mark: an "OM" tile with a cursor underscore on a dark
 * rounded square. Sourced from the project's official SVG logo.
 */
export function Logo(props: { class?: string; style?: string }) {
  return (
    <svg
      viewBox="0 0 1024 1024"
      role="img"
      aria-label="overleaf-mcp"
      class={props.class}
      style={props.style}
    >
      <title>overleaf-mcp</title>
      {/* tile: squarish with soft corners; outside it is fully transparent */}
      <path
        d="M200 0H824C934 0 1024 90 1024 200V824C1024 934 934 1024 824 1024H200C90 1024 0 934 0 824V200C0 90 90 0 200 0Z"
        fill="#0d1117"
      />
      {/* border */}
      <path
        d="M200 4H824C932 4 1020 92 1020 200V824C1020 932 932 1020 824 1020H200C92 1020 4 932 4 824V200C4 92 92 4 200 4Z"
        fill="none"
        stroke="#2a303a"
        stroke-width="8"
      />
      {/* OM */}
      <g fill="#e8ecf4">
        {/* O */}
        <path
          fill-rule="evenodd"
          d="M150 328H368V732H150ZM224 402V658H294V402Z"
        />
        {/* M */}
        <path d="M432 328H798V625H724V402H652V625H578V402H506V732H432Z" />
      </g>
      {/* cursor underscore */}
      <rect x="696" y="658" width="176" height="74" fill="#2bc48f" />
    </svg>
  );
}
