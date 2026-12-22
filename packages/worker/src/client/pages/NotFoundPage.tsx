import { AppShell } from "../components/layout/AppShell";
import { LinkButton } from "../components/ui/Button";
import { Card } from "../components/ui/Card";

export function NotFoundPage() {
  return (
    <AppShell>
      <Card>
        <h1 class="font-display text-page-title font-medium tracking-tight text-ink">Not found</h1>
        <p class="text-body text-muted">There is nothing at this address.</p>
        <div class="pt-2">
          <LinkButton href="/" class="w-fit">
            Return home
          </LinkButton>
        </div>
      </Card>
    </AppShell>
  );
}
