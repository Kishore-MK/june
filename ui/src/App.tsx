/**
 * The June card view: renders the OpenUI program from the june_show result with June's library,
 * wires actions to the host, and shows loading, preview, error and all-clear states, plus a quiet
 * link to the creator's web dashboard under a saved card.
 */
import type { App } from "@modelcontextprotocol/ext-apps";
import {
  type ActionEvent,
  type McpClientLike,
  type OpenUIError,
  type ParseResult,
  Renderer,
} from "@openuidev/react-lang";
import {
  type CSSProperties,
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { draftsToOpenUI, PREVIEW_SUBTITLE, PREVIEW_TITLE } from "@/card/openui-lang";
import { type CardView, CardViewContext } from "./card-context";
import { OPEN_DASHBOARD } from "./host-actions";
import { Collapse, Expand } from "./icons";
import { juneLibrary } from "./library";
import { resolveDraft } from "./meta";
import type { Store, ViewState } from "./store";

export interface JuneCardProps {
  app: Pick<App, "callServerTool" | "requestDisplayMode" | "updateModelContext">;
  store: Store;
  onAction: (event: ActionEvent) => void | Promise<void>;
}

const NO_CREATOR = { x: null, instagram: null };

function useViewState(store: Store): ViewState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

function errorText(errors: OpenUIError[]): string {
  return errors
    .map(
      (e) =>
        `${e.statementId ? `${e.statementId}: ` : ""}${e.message}${e.hint ? ` (${e.hint})` : ""}`,
    )
    .join("\n");
}

export function JuneCard({ app, store, onAction }: JuneCardProps) {
  const state = useViewState(store);
  const { phase, meta, ideas, rules, host, profile, picker } = state;
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const reported = useRef("");

  const drafts = meta?.drafts ?? [];
  const allCleared =
    phase === "ready" &&
    drafts.length > 0 &&
    drafts.every((d) => ideas[d.id]?.killed || d.status === "killed");

  const view = useMemo<CardView>(
    () => ({
      ideaNumber: (id) => resolveDraft(meta, id)?.number ?? null,
      idea: (id) => ideas[resolveDraft(meta, id)?.draft?.id ?? id] ?? {},
      draft: (id) => resolveDraft(meta, id)?.draft ?? null,
      rule: (key) => rules[key] ?? "idle",
      profile,
      preview: phase === "preview",
      creator: meta?.creator ?? NO_CREATOR,
      cleared: allCleared,
      // The "Format · Change" chip and saved frames; none on the picker card itself.
      format: meta?.ask ? null : (meta?.format ?? null),
      picker,
    }),
    [meta, ideas, rules, phase, allCleared, profile, picker],
  );

  const toolProvider = useMemo<McpClientLike>(
    () => ({ callTool: (p) => app.callServerTool(p) as ReturnType<McpClientLike["callTool"]> }),
    [app],
  );

  // A final layout that renders nothing falls back to the default card built from the drafts.
  const fallback = meta?.drafts.length ? draftsToOpenUI(meta) : null;
  const useFallback = phase === "ready" && fallback !== null && failedCode === state.code;
  const code = useFallback ? fallback : state.code;
  const codeRef = useRef(code);
  codeRef.current = code;

  const reportToModel = useCallback(
    (problems: string) => {
      if (!problems || problems === reported.current) return;
      reported.current = problems;
      const text = `The June card could not render part of its OpenUI layout. Fix these if you call june_show again:\n${problems}`;
      void app.updateModelContext({ content: [{ type: "text", text }] }).catch(() => {});
    },
    [app],
  );

  const onParseResult = useCallback(
    (result: ParseResult | null) => {
      const s = store.get();
      if (s.streaming || s.phase !== "ready" || codeRef.current !== s.code) return;
      const unresolved = result?.meta.unresolved ?? [];
      const broken = !result?.root || result.meta.incomplete || unresolved.length > 0;
      if (!broken) return;
      setFailedCode(s.code);
      reportToModel(
        [
          !result?.root ? "No root = Stack([...]) statement." : "",
          result?.meta.incomplete ? "The layout is cut off (unclosed bracket or quote)." : "",
          unresolved.length ? `Undefined names: ${unresolved.join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
    [store, reportToModel],
  );

  const onError = useCallback(
    (errors: OpenUIError[]) => {
      const s = store.get();
      const real = errors.filter((e) => e.severity !== "warning");
      if (s.streaming || s.phase !== "ready" || !real.length) return;
      reportToModel(errorText(real));
    },
    [store, reportToModel],
  );

  const insets = host.safeAreaInsets;
  const style: CSSProperties | undefined = insets
    ? {
        paddingTop: insets.top || undefined,
        paddingRight: insets.right || undefined,
        paddingBottom: insets.bottom || undefined,
        paddingLeft: insets.left || undefined,
      }
    : undefined;

  const displayMode = host.displayMode ?? "inline";
  const canFull = host.availableDisplayModes?.includes("fullscreen") ?? false;
  // On an error the half-streamed preview would look tappable but isn't saved: show only the error.
  const showCard = code !== null && phase !== "error";
  const ask = (humanFriendlyMessage: string) =>
    void onAction({ type: "continue_conversation", params: {}, humanFriendlyMessage });

  return (
    <main
      className="jn-root"
      data-phase={phase}
      data-display-mode={displayMode}
      data-platform={host.platform ?? "web"}
      style={style}
    >
      {showCard ? (
        <CardViewContext.Provider value={view}>
          <Renderer
            library={juneLibrary}
            response={code}
            isStreaming={state.streaming}
            toolProvider={toolProvider}
            onAction={(event) => void onAction(event)}
            onError={onError}
            onParseResult={onParseResult}
          />
        </CardViewContext.Provider>
      ) : null}

      {!code && (phase === "connecting" || phase === "waiting" || phase === "preview") ? (
        <Skeleton />
      ) : null}

      {allCleared ? <AllClear onAsk={() => ask("Give me 3 new post ideas with June.")} /> : null}

      {showCard && phase === "ready" && meta?.dashboardUrl ? (
        <DashboardLink
          url={meta.dashboardUrl}
          onOpen={() =>
            void onAction({ type: OPEN_DASHBOARD, params: {}, humanFriendlyMessage: "" })
          }
        />
      ) : null}

      {phase === "error" ? (
        <ErrorPanel
          message={state.error}
          onRetry={() => ask("June's card didn't load. Please show my post ideas again.")}
        />
      ) : null}
      {phase === "cancelled" && !code ? (
        <p className="jn-status">This card was cancelled. Ask June again when you're ready.</p>
      ) : null}

      {showCard && canFull && displayMode !== "fullscreen" ? (
        <button
          type="button"
          className="jn-corner"
          aria-label="Open full screen"
          title="Open full screen"
          onClick={() => void app.requestDisplayMode({ mode: "fullscreen" }).catch(() => {})}
        >
          <Expand width={16} height={16} />
        </button>
      ) : null}
      {showCard && displayMode === "fullscreen" ? (
        <button
          type="button"
          className="jn-corner"
          aria-label="Back to chat"
          title="Back to chat"
          onClick={() => void app.requestDisplayMode({ mode: "inline" }).catch(() => {})}
        >
          <Collapse width={16} height={16} />
        </button>
      ) : null}
    </main>
  );
}

export function Skeleton() {
  return (
    <div className="jn-loading" aria-busy="true">
      <header className="jn-hello">
        <h2 className="jn-hello__title">{PREVIEW_TITLE}</h2>
        <p className="jn-hello__sub" role="status">
          {PREVIEW_SUBTITLE}
          <span className="jn-bounce" aria-hidden>
            <span />
            <span />
            <span />
          </span>
        </p>
      </header>
      <div className="jn-skel-row" aria-hidden>
        {[0, 1].map((i) => (
          <div key={i} className="jn-skel-card">
            <span className="jn-skel" style={{ width: 132, height: 28 }} />
            <span className="jn-skel" style={{ width: 110 }} />
            <span className="jn-skel" style={{ width: "100%" }} />
            <span className="jn-skel" style={{ width: "86%" }} />
            <span className="jn-skel" style={{ width: "58%" }} />
            <span className="jn-skel" style={{ height: 48, marginTop: 10 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Card chrome under the OpenUI part. A real link (href, hover URL), but the tap goes through the
 * host's openLink: a sandboxed MCP App can't navigate on its own.
 */
export function DashboardLink({ url, onOpen }: { url: string; onOpen: () => void }) {
  return (
    <a
      className="jn-dash"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        event.preventDefault();
        onOpen();
      }}
    >
      See every idea on your dashboard
      <span className="jn-dash__arrow" aria-hidden>
        ↗
      </span>
    </a>
  );
}

function AllClear({ onAsk }: { onAsk: () => void }) {
  return (
    <section className="jn-clear" aria-live="polite">
      <p className="jn-clear__title">All clear</p>
      <p className="jn-clear__text">June noted what you passed on.</p>
      <button type="button" className="jn-btn jn-btn--primary" onClick={onAsk}>
        Get 3 new ideas
      </button>
    </section>
  );
}

function ErrorPanel({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <section className="jn-error" role="alert">
      <p className="jn-error__title">Something went wrong</p>
      <p className="jn-error__text">Claude can fix this. Tap Try again, or just ask.</p>
      {message ? <p className="jn-error__detail">{message}</p> : null}
      <button type="button" className="jn-btn jn-btn--primary" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}
