import type { JSX } from "@solidjs/web";
import { Icon } from "../ui/Icon";

export function PageHeading(props: {
  eyebrow?: string;
  title: string;
  description?: string;
  back?: { href: string; label: string };
  actions?: JSX.Element;
}) {
  return (
    <section class="flex flex-col gap-4 border-b border-outline pb-6 md:flex-row md:items-end md:justify-between">
      <div class="flex min-w-0 flex-col gap-2">
        {props.back && (
          <a
            href={props.back.href}
            class="inline-flex w-fit items-center gap-1 rounded text-button text-dim transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <Icon name="arrow-left" class="h-4 w-4" />
            {props.back.label}
          </a>
        )}
        {props.eyebrow && (
          <span class="font-mono text-label uppercase tracking-wide text-dim">{props.eyebrow}</span>
        )}
        <h1 class="text-balance font-display text-page-title font-medium tracking-tight text-ink md:text-page-title-lg">
          {props.title}
        </h1>
        {props.description && (
          <p class="max-w-prose text-pretty text-body text-muted">{props.description}</p>
        )}
      </div>
      {props.actions && <div class="flex flex-wrap items-center gap-2">{props.actions}</div>}
    </section>
  );
}
