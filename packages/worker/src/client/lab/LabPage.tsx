import "@kitlangton/rolling-number/styles.css";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { defineControls, knob } from "@kitlangton/knobs";
import { mountPanel } from "@kitlangton/knobs/panel";
import { createRollingNumber, type RollingNumberController } from "@kitlangton/rolling-number";
import type {
  AuthorizeInfo,
  ConnectionStatus,
  ConsoleInfo,
  SessionInfo,
  User,
} from "../api";
import { Logo } from "../components/brand/Logo";
import { TrackedChangesVisualizer } from "../components/TrackedChangesVisualizer";
import { AuthorizePage } from "../pages/AuthorizePage";
import { ConnectPage } from "../pages/ConnectPage";
import { LoginPage } from "../pages/LoginPage";

const labControls = defineControls(
  "overleaf-craft-lab",
  {
    connectWidth: knob(380, {
      min: 300,
      max: 440,
      step: 1,
      unit: "px",
      label: "Connect width",
      group: "layout",
    }),
    authWidth: knob(360, {
      min: 280,
      max: 420,
      step: 1,
      unit: "px",
      label: "Auth width",
      group: "layout",
    }),
    buttonHeight: knob(40, {
      min: 32,
      max: 48,
      step: 1,
      unit: "px",
      label: "Button height",
      group: "craft",
    }),
    radius: knob(6, {
      min: 2,
      max: 12,
      step: 1,
      unit: "px",
      label: "Corner radius",
      group: "craft",
    }),
    surfaceLift: knob(0.03, {
      min: 0,
      max: 0.1,
      step: 0.01,
      decimals: 2,
      label: "Surface lift",
      group: "craft",
    }),
    motionMs: knob(220, {
      min: 0,
      max: 400,
      step: 10,
      unit: "ms",
      label: "Motion",
      group: "motion",
    }),
  },
  {
    enabled: __OVERLEAF_LAB__,
    theme: "dark",
    density: "compact",
    groupLabels: { layout: "Layout", craft: "Craft", motion: "Motion" },
    presets: {
      Signature: {
        connectWidth: 380,
        authWidth: 360,
        buttonHeight: 40,
        radius: 6,
        surfaceLift: 0.03,
        motionMs: 220,
      },
      Snappy: {
        connectWidth: 380,
        authWidth: 360,
        buttonHeight: 40,
        radius: 6,
        surfaceLift: 0.03,
        motionMs: 140,
      },
      Quiet: {
        connectWidth: 340,
        authWidth: 320,
        buttonHeight: 36,
        radius: 4,
        surfaceLift: 0.02,
        motionMs: 280,
      },
    },
  },
);

const USER: User = { login: "ada", email: "ada@university.edu" };
const MCP_RESOURCE = "https://overleaf.example/mcp";

const SESSION_SIGNED_IN: SessionInfo = {
  user: USER,
  githubConfigured: true,
  mcpResource: MCP_RESOURCE,
};

const SESSION_SIGNED_OUT: SessionInfo = {
  user: null,
  githubConfigured: true,
  mcpResource: MCP_RESOURCE,
};

const CONNECTED: ConnectionStatus = {
  state: "connected",
  baseUrl: "https://www.overleaf.com",
  overleafUserId: "64f1a2b3c4d5e6f708192a3b",
  email: "ada@university.edu",
  savedAt: "2026-12-31T09:20:00.000Z",
};

const NOT_CONNECTED: ConnectionStatus = { state: "none" };

const NEEDS_REAUTH: ConnectionStatus = {
  state: "needs_reauth",
  reason: "Overleaf rejected the stored session cookie.",
};

const CONSOLE_DISCONNECTED: ConsoleInfo = {
  user: USER,
  connection: NOT_CONNECTED,
  mcpResource: MCP_RESOURCE,
};

const CONSOLE_CONNECTED: ConsoleInfo = {
  user: USER,
  connection: CONNECTED,
  mcpResource: MCP_RESOURCE,
};

const CONSOLE_NEEDS_REAUTH: ConsoleInfo = {
  user: USER,
  connection: NEEDS_REAUTH,
  mcpResource: MCP_RESOURCE,
};

const AUTHORIZE_BASE: AuthorizeInfo = {
  details: {
    clientName: "Claude",
    clientDomain: "claude.ai",
    redirectHost: "claude.ai",
    redirectIsLoopback: false,
    scope: ["mcp"],
  },
  handle: "preview-handle",
  csrf: "preview-csrf",
  user: USER,
  connection: CONNECTED,
  githubConfigured: true,
  authorizePath: "/authorize?client_id=preview&state=preview",
  mcpResource: MCP_RESOURCE,
};

const AUTHORIZE_CONNECTED: AuthorizeInfo = { ...AUTHORIZE_BASE };
const AUTHORIZE_DISCONNECTED: AuthorizeInfo = { ...AUTHORIZE_BASE, connection: NOT_CONNECTED };
const AUTHORIZE_REAUTH: AuthorizeInfo = { ...AUTHORIZE_BASE, connection: NEEDS_REAUTH };
const AUTHORIZE_SIGNED_OUT: AuthorizeInfo = {
  ...AUTHORIZE_BASE,
  user: null,
  connection: null,
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function PreviewFrame(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <section class="flex min-w-0 flex-col overflow-hidden rounded-[12px] border border-white/10 bg-[#0b0b0e]">
      <header class="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
        <h2 class="truncate font-mono text-[11px] uppercase tracking-[0.08em] text-dim">
          {props.label}
        </h2>
        <Show when={props.hint}>
          <span class="shrink-0 font-mono text-[11px] text-white/25">{props.hint}</span>
        </Show>
      </header>
      <div class="min-h-0 flex-1">{props.children}</div>
    </section>
  );
}

export function LabPage() {
  const [values, setValues] = createSignal(labControls.get());
  const unsubscribe = labControls.subscribe(() => setValues(labControls.get()));

  let panelHost: HTMLDivElement | undefined;
  let panel: ReturnType<typeof mountPanel> | undefined;
  let rollingHost: HTMLSpanElement | undefined;
  let rolling: RollingNumberController | undefined;

  onSettled(() => {
    if (panelHost) {
      panel = mountPanel(labControls, panelHost, {
        title: "Craft controls",
        theme: "dark",
        density: "compact",
        keys: { random: false, mutate: false },
      });
    }
    if (rollingHost) {
      rolling = createRollingNumber(rollingHost, {
        value: values().motionMs,
        animated: !prefersReducedMotion(),
        duration: 420,
        format: { maximumFractionDigits: 0 },
      });
    }
    return () => {
      unsubscribe();
      rolling?.destroy();
      panel?.dispose();
    };
  });

  createEffect(
    () => values().motionMs,
    (motion) => {
      rolling?.update({ value: motion });
    },
  );

  const styleVars = () =>
    [
      `--focus-connect-width:${values().connectWidth}px`,
      `--focus-auth-width:${values().authWidth}px`,
      `--graphite-height:${values().buttonHeight}px`,
      `--craft-radius:${values().radius}px`,
      `--craft-lift:${values().surfaceLift}`,
      `--craft-motion:${values().motionMs}ms`,
      `--tc-motion:${values().motionMs}ms`,
    ].join(";");

  const previewConnection = { ...CONNECTED };

  return (
    <div class="min-h-dvh bg-[#070708] text-ink">
      <header class="sticky top-0 z-20 border-b border-white/10 bg-[#070708]/92 backdrop-blur">
        <div class="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div class="flex items-center gap-3">
            <Logo class="h-6 w-6 rounded-[6px]" />
            <span class="text-[13px] font-medium leading-5">Craft lab</span>
            <span class="font-mono text-[11px] leading-5 text-dim">dev only</span>
          </div>
          <div class="flex items-center gap-5 font-mono text-[11px] leading-5 text-dim">
            <span class="inline-flex items-center gap-1.5">
              motion
              <span class="text-ink tabular-nums">
                <span ref={(element) => { rollingHost = element; }} />
              </span>
              ms
            </span>
            <a
              href="/"
              class="rounded transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25"
            >
              Home
            </a>
          </div>
        </div>
      </header>

      <div class="mx-auto grid max-w-[1600px] grid-cols-1 gap-5 px-4 py-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:px-5">
        <div class="min-w-0" style={styleVars()}>
          <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <PreviewFrame label="Authorize · connected" hint="signed in">
              <AuthorizePage
                embedded
                preview={{ info: AUTHORIZE_CONNECTED, previewConnection }}
              />
            </PreviewFrame>
            <PreviewFrame label="Authorize · disconnected" hint="signed in">
              <AuthorizePage
                embedded
                preview={{ info: AUTHORIZE_DISCONNECTED, previewConnection }}
              />
            </PreviewFrame>
            <PreviewFrame label="Authorize · needs reauth" hint="signed in">
              <AuthorizePage
                embedded
                preview={{ info: AUTHORIZE_REAUTH, previewConnection }}
              />
            </PreviewFrame>
            <PreviewFrame label="Authorize · signed out" hint="GitHub gate">
              <AuthorizePage
                embedded
                preview={{ info: AUTHORIZE_SIGNED_OUT, previewConnection }}
              />
            </PreviewFrame>
            <PreviewFrame label="Authorize · error" hint="expired transaction">
              <AuthorizePage
                embedded
                preview={{
                  info: null,
                  error: "This authorization link expired. Start again from your app.",
                }}
              />
            </PreviewFrame>
            <PreviewFrame label="Login · signed out" hint="GitHub">
              <LoginPage embedded preview={{ session: SESSION_SIGNED_OUT }} />
            </PreviewFrame>

            <PreviewFrame label="Connect · disconnected" hint="no credential">
              <ConnectPage
                embedded
                preview={{
                  info: CONSOLE_DISCONNECTED,
                  previewConnection,
                }}
              />
            </PreviewFrame>
            <PreviewFrame label="Connect · connected" hint="replace cookie">
              <ConnectPage
                embedded
                preview={{
                  info: CONSOLE_CONNECTED,
                  previewConnection,
                }}
              />
            </PreviewFrame>
            <PreviewFrame label="Connect · needs reauth" hint="expired">
              <ConnectPage
                embedded
                preview={{
                  info: CONSOLE_NEEDS_REAUTH,
                  previewConnection,
                }}
              />
            </PreviewFrame>
            <PreviewFrame label="Connect · error" hint="load failure">
              <ConnectPage
                embedded
                preview={{
                  info: null,
                  error: "Could not reach the Overleaf connection store. Try again shortly.",
                }}
              />
            </PreviewFrame>

            <PreviewFrame label="Home · tracked-changes visualizer" hint="playable">
              <div class="grid min-h-[560px] place-items-center bg-canvas px-5 py-8">
                <TrackedChangesVisualizer class="w-full max-w-xl" />
              </div>
            </PreviewFrame>
            <PreviewFrame label="Login · signed in" hint="session active">
              <LoginPage
                embedded
                preview={{ session: SESSION_SIGNED_IN }}
              />
            </PreviewFrame>
          </div>
        </div>

        <aside class="order-first min-w-0 xl:order-last">
          <div class="sticky top-[4.25rem] flex flex-col gap-3">
            <div ref={(element) => { panelHost = element; }} />
            <p class="px-1 text-[11px] leading-5 text-dim">
              Press backtick to hide or show knobs. Drag sliders, cycle presets, copy values back
              into <span class="font-mono text-muted">index.css</span> when the defaults feel right.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
