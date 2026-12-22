import type { JSX } from "@solidjs/web";
import { cx } from "../../utils/cx";

export function Field(props: {
  label: string;
  for?: string;
  hint?: string;
  class?: string;
  children?: JSX.Element;
}) {
  return (
    <label class={cx("flex flex-col gap-2", props.class)} for={props.for}>
      <span class="text-label text-muted">{props.label}</span>
      {props.children}
      {props.hint && <span class="text-label text-dim">{props.hint}</span>}
    </label>
  );
}

export function Textarea(props: {
  id?: string;
  name?: string;
  value?: string;
  placeholder?: string;
  required?: boolean;
  rows?: number;
  autocomplete?: string;
  spellcheck?: boolean;
  class?: string;
  onInput?: (event: InputEvent & { currentTarget: HTMLTextAreaElement }) => void;
}) {
  return (
    <textarea
      id={props.id}
      name={props.name}
      rows={props.rows ?? 4}
      required={props.required}
      autocomplete={props.autocomplete}
      spellcheck={props.spellcheck}
      placeholder={props.placeholder}
      value={props.value}
      onInput={props.onInput}
      class={cx(
        "w-full rounded-md border border-outline bg-surface-lowest px-4 py-3 font-mono text-code text-ink placeholder:text-dim transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20",
        props.class,
      )}
    />
  );
}
