import type { JSX } from "@solidjs/web";
import { Icon } from "../ui/Icon";

export function PageHeading(props: {
  eyebrow?: string;
  title: string;
  description?: string;
  back?: { href: string; label: string };
  actions?: JSX.Element;
  align?: "left" | "center";
}) {
  return (
    <section class="flex flex-col gap-2">
      <div
        class={`flex flex-col gap-4 ${
          props.align === "center" ? "items-center text-center" : "sm:flex-row sm:items-end sm:justify-between"
        }`}
      >
        <div
          class={`flex min-w-0 flex-col gap-1.5 ${
            props.align === "center" ? "items-center" : ""
          }`}
        >
          {props.back && (
            <a
              href={props.back.href}
              class="inline-flex w-fit items-center gap-1 rounded-sm font-label text-label-md text-ink-secondary transition-colors duration-[120ms] ease-out hover:text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <Icon name="arrow-left" class="h-4 w-4" />
              {props.back.label}
            </a>
          )}
          {props.eyebrow && (
            <span class="font-mono text-mono-sm text-ink-secondary tabular-nums">
              {props.eyebrow}
            </span>
          )}
          <h1 class="font-headline text-page-title text-ink-primary">{props.title}</h1>
          {props.description && (
            <p class="max-w-prose text-pretty font-body text-body-md text-ink-secondary">
              {props.description}
            </p>
          )}
        </div>
        {props.actions && (
          <div class="flex shrink-0 flex-wrap items-center gap-2">{props.actions}</div>
        )}
      </div>
    </section>
  );
}
