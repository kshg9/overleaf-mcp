import { cx } from "../../utils/cx";

export function Spinner(props: { class?: string }) {
  return (
    <span
      class={cx(
        "inline-block h-4 w-4 animate-spin rounded-full border-2 border-current/25 border-t-current",
        props.class,
      )}
      aria-hidden="true"
    />
  );
}

export function PageSpinner() {
  return (
    <div class="flex justify-center py-16" role="status" aria-label="Loading">
      <Spinner class="h-6 w-6 text-muted" />
    </div>
  );
}
