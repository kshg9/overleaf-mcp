import type { JSX } from "@solidjs/web";
import type { User } from "../../api";
import { AppHeader } from "./AppHeader";

export function AppShell(props: {
  user?: User | null;
  active?: "overview" | "console" | "admin";
  children?: JSX.Element;
}) {
  return (
    <>
      <AppHeader user={props.user} active={props.active} />
      <main class="mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-6 px-6 py-8">
        {props.children}
      </main>
    </>
  );
}
