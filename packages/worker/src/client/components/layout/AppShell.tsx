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
      <main class="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-8 md:gap-10 md:px-6 md:py-12">
        {props.children}
      </main>
    </>
  );
}
