import { createSignal } from "solid-js";
import { Button } from "./ui/Button";

type Stage = "idle" | "tracked" | "approved" | "rejected";

export function TrackedChangesVisualizer(props: { class?: string }) {
  const [stage, setStage] = createSignal<Stage>("idle");

  const statusText = () => {
    if (stage() === "idle") return "no pending tracked change";
    if (stage() === "tracked") return "tracked change · awaiting decision";
    if (stage() === "approved") return "accepted · insertion committed";
    return "rejected · inverse op (u: true) applied";
  };

  const badgeText = () => {
    if (stage() === "tracked") return "pending";
    if (stage() === "approved") return "accepted";
    if (stage() === "rejected") return "rejected";
    return "clean";
  };

  const badgeDot = () => {
    if (stage() === "tracked") return "bg-amber-300";
    if (stage() === "approved") return "bg-ink";
    if (stage() === "rejected") return "bg-dim";
    return "bg-white/25";
  };

  return (
    <section
      aria-label="Tracked changes visualizer"
      class={`overflow-hidden rounded-[10px] border border-white/10 bg-[#0d0d10] shadow-[0_18px_50px_rgba(0,0,0,0.28)] ${props.class ?? ""}`}
    >
      <div class="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 sm:px-5">
        <span class="font-mono text-mono-xs leading-5 text-dim">tracked-changes.tex</span>
        <span class="inline-flex items-center gap-1.5 font-mono text-mono-xs leading-5 text-dim">
          <span class={`h-1.5 w-1.5 rounded-full ${badgeDot()}`} aria-hidden="true" />
          {badgeText()}
        </span>
      </div>

      <div class="grid grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-x-3 px-4 py-4 font-mono text-mono-sm leading-6 sm:px-5">
        <span class="select-none text-right text-white/20 tabular-nums">1</span>
        <span class="whitespace-pre-wrap text-white/60">{"\\section{Method}"}</span>

        <span class="select-none text-right text-white/20 tabular-nums">2</span>
        <div class="grid">
          <p
            class="tc-layer text-white/70"
            data-active={stage() === "idle" ? "true" : "false"}
            aria-hidden={stage() === "idle" ? undefined : "true"}
          >
            We use a simple pipeline in this study.
          </p>
          <p
            class="tc-layer text-white/70"
            data-active={stage() === "tracked" ? "true" : "false"}
            aria-hidden={stage() === "tracked" ? undefined : "true"}
          >
            We use a{" "}
            <span class="rounded-[2px] bg-surface-container px-0.5 text-dim line-through decoration-dim decoration-2">
              simple
            </span>{" "}
            <span class="rounded-[2px] bg-surface-container px-0.5 text-ink underline decoration-ink-dim decoration-2 underline-offset-2">
              tracked
            </span>{" "}
            pipeline in this study.
          </p>
          <p
            class="tc-layer text-white/70"
            data-active={stage() === "approved" ? "true" : "false"}
            aria-hidden={stage() === "approved" ? undefined : "true"}
          >
            We use a{" "}
            <span class="rounded-[2px] bg-surface-container px-0.5 text-ink">tracked</span> pipeline in
            this study.
          </p>
          <p
            class="tc-layer text-white/70"
            data-active={stage() === "rejected" ? "true" : "false"}
            aria-hidden={stage() === "rejected" ? undefined : "true"}
          >
            We use a{" "}
            <span class="rounded-[2px] bg-white/[0.06] px-0.5 text-ink">simple</span> pipeline in
            this study.
          </p>
        </div>

        <span class="select-none text-right text-white/20 tabular-nums">3</span>
        <span class="whitespace-pre-wrap text-white/60">{"\\label{sec:method}"}</span>
      </div>

      <div class="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-3 sm:px-5">
        <button
          type="button"
          onClick={() => setStage("tracked")}
          class="rounded-[var(--craft-radius)] border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono text-mono-xs leading-5 text-muted transition-colors duration-150 hover:border-white/20 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25"
        >
          edit_file (track: "on")
        </button>
        <div class="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={stage() === "idle"}
            onClick={() => setStage("approved")}
          >
            Approve
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={stage() === "idle"}
            onClick={() => setStage("rejected")}
          >
            Reject
          </Button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-2.5 font-mono text-mono-xs leading-5 text-dim sm:px-5">
        <span aria-live="polite">{statusText()}</span>
        <span class="text-white/25">OT · meta.tc</span>
      </div>
    </section>
  );
}
