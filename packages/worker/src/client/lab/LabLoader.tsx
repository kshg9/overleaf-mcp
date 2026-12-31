import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";

export function LabLoader() {
  const [view, setView] = createSignal<JSX.Element>(null);

  if (__OVERLEAF_LAB__) {
    void import("./LabPage").then((mod) => {
      const Page = mod.LabPage;
      setView(() => <Page />);
    });
  }

  return (
    <Show
      when={view()}
      fallback={
        <div class="grid min-h-dvh place-items-center bg-canvas font-mono text-[12px] text-dim">
          Loading lab...
        </div>
      }
    >
      {view()}
    </Show>
  );
}
