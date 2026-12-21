/**
 * The view's state, outside React so the ext-apps App handlers (registered before connect) can
 * write to it. React reads it with useSyncExternalStore.
 */
import type { McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import type { CardMeta } from "@/core/contracts";
import type { IdeaState, PickerUi, ProfileState, RuleState } from "./card-context";

export type Phase = "connecting" | "waiting" | "preview" | "ready" | "cancelled" | "error";

export interface ViewState {
  phase: Phase;
  /** OpenUI Lang being rendered: the preview while streaming, then meta.openui. */
  code: string | null;
  /** True while tool input is still streaming (ontoolinputpartial). */
  streaming: boolean;
  meta: CardMeta | null;
  host: McpUiHostContext;
  /** Keyed by saved draft id (or the idea number when the draft is unknown). */
  ideas: Record<string, IdeaState>;
  rules: Record<string, RuleState>;
  profile: ProfileState;
  /** The format picker (june_show `ask`). */
  picker: PickerUi;
  error: string | null;
}

export interface Store {
  get(): ViewState;
  set(update: Partial<ViewState> | ((s: ViewState) => Partial<ViewState>)): void;
  subscribe(listener: () => void): () => void;
}

export const initialViewState: ViewState = {
  phase: "connecting",
  code: null,
  streaming: false,
  meta: null,
  host: {},
  ideas: {},
  rules: {},
  profile: "idle",
  picker: { step: "idle" },
  error: null,
};

export function createStore(initial: ViewState = initialViewState): Store {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(update) {
      const patch = typeof update === "function" ? update(state) : update;
      state = { ...state, ...patch };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function patchIdea(s: ViewState, key: string, patch: IdeaState): Partial<ViewState> {
  return { ideas: { ...s.ideas, [key]: { ...s.ideas[key], ...patch } } };
}

export function patchRule(s: ViewState, key: string, state: RuleState): Partial<ViewState> {
  return { rules: { ...s.rules, [key]: state } };
}
