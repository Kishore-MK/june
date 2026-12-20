/**
 * The June card view: renders the OpenUI program from the june_show result with June's library,
 * wires actions to the host, and shows loading, preview, error and all-clear states.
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
import { Collapse, Expand, Sparkle } from "./icons";
import { juneLibrary } from "./library";
import { resolveDraft } from "./meta";
import type { Store, ViewState } from "./store";

export interface JuneCardProps {
  app: Pick<App, "callServerTool" | "requestDisplayMode" | "updateModelContext">;
  store: Store;
  onAction: (event: ActionEvent) => void | Promise<void>;
}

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
  const { phase, meta, ideas, rules, host } = state;
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const reported = useRef("");

  const view = useMemo<CardView>(
    () => ({
      ideaNumber: (id) => resolveDraft(meta, id)?.number ?? null,
      idea: (id) => ideas[resolveDraft(meta, id)?.draft?.id ?? id] ?? {},
      rule: (key) => rules[key] ?? "idle",
      preview: phase === "preview",
    }),
    [meta, ideas, rules, phase],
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

  const drafts = meta?.drafts ?? [];
  const allCleared =
    phase === "ready" &&
    drafts.length > 0 &&
    drafts.every((d) => ideas[d.id]?.killed || d.status === "killed");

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

      {allCleared ? <AllClear onAsk={() => ask("Give me 3 fresh post ideas with June.")} /> : null}

      {phase === "error" ? (
        <ErrorPanel
          message={state.error}
          onRetry={() => ask("June's card didn't load. Please show my post ideas again.")}
        />
      ) : null}
      {phase === "cancelled" && !code ? (
        <p className="jn-note">This card was cancelled. Ask June again when you're ready.</p>
      ) : null}

      {showCard ? (
        <footer className="jn-footer">
          <span className="jn-brand">
            <span className="jn-brand__dot" aria-hidden />
            June · learns what works for you
          </span>
          {canFull && displayMode !== "fullscreen" ? (
            <button
              type="button"
              className="jn-footer__btn"
              onClick={() => void app.requestDisplayMode({ mode: "fullscreen" }).catch(() => {})}
            >
              <Expand width={15} height={15} /> Open full
            </button>
          ) : null}
          {displayMode === "fullscreen" ? (
            <button
              type="button"
              className="jn-footer__btn"
              onClick={() => void app.requestDisplayMode({ mode: "inline" }).catch(() => {})}
            >
              <Collapse width={15} height={15} /> Back to chat
            </button>
          ) : null}
        </footer>
      ) : null}
    </main>
  );
}

export function Skeleton() {
  return (
    <div className="jn-stack jn-gap-m" aria-busy="true">
      <div className="jn-header">
        <span className="jn-mark jn-mark--pulse" aria-hidden>
          <Sparkle width={16} height={16} />
        </span>
        <div className="jn-header__text">
          <p className="jn-title" role="status">
            {PREVIEW_TITLE}
          </p>
          <p className="jn-subtitle">{PREVIEW_SUBTITLE}</p>
        </div>
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="jn-idea jn-idea--skel" aria-hidden>
          <div className="jn-idea__top">
            <span className="jn-skel" style={{ width: 110, height: 28, borderRadius: 999 }} />
            <span className="jn-spacer" />
            <span className="jn-skel" style={{ width: 64, height: 28, borderRadius: 999 }} />
          </div>
          <span className="jn-skel" style={{ width: "100%", height: 14 }} />
          <span className="jn-skel" style={{ width: "86%", height: 14 }} />
          <span className="jn-skel" style={{ width: "60%", height: 14 }} />
          <div className="jn-actions">
            <span className="jn-skel" style={{ height: 46, borderRadius: 12 }} />
            <span className="jn-skel" style={{ height: 46, borderRadius: 12 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function AllClear({ onAsk }: { onAsk: () => void }) {
  return (
    <section className="jn-clear">
      <span className="jn-mark" aria-hidden>
        <Sparkle width={16} height={16} />
      </span>
      <p className="jn-clear__title">All cleared</p>
      <p className="jn-clear__text">June noted what you passed on.</p>
      <button type="button" className="jn-btn jn-btn--primary" onClick={onAsk}>
        Get 3 fresh ideas
      </button>
    </section>
  );
}

function ErrorPanel({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <section className="jn-error" role="alert">
      <p className="jn-error__title">June couldn't show these ideas</p>
      <p className="jn-error__text">Claude can fix this. Tap Try again, or just ask.</p>
      {message ? <p className="jn-error__detail">{message}</p> : null}
      <button type="button" className="jn-btn jn-btn--secondary jn-error__retry" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}
