/**
 * Server-side OpenUI Lang validation with the lang-core parser against June's library JSON schema
 * (generated from ui/src/library.tsx into src/card/generated/openui.ts). No React.
 */
import { createParser, type ParseResult, type Parser } from "@openuidev/lang-core";
import { JUNE_LIBRARY_SCHEMA, JUNE_ROOT } from "./generated/openui";

/** ShowOutput.layoutErrors holds at most 5 entries. */
export const MAX_LAYOUT_ERRORS = 5;

let parser: Parser | undefined;

/** Parses OpenUI Lang against June's library (one parser per process; it is stateless). */
export function parseOpenUI(code: string): ParseResult {
  parser ??= createParser(JUNE_LIBRARY_SCHEMA, JUNE_ROOT);
  return parser.parse(code);
}

export type OpenUIValidation = { ok: true } | { ok: false; errors: string[] };

/** Parses OpenUI Lang against our library. Returns readable errors the model can fix. */
export function validateOpenUI(code: string): OpenUIValidation {
  if (typeof code !== "string" || !code.trim()) {
    return fail([`The layout is empty. Start it with: root = ${JUNE_ROOT}([header, idea1])`]);
  }

  let result: ParseResult;
  try {
    result = parseOpenUI(code);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail([`The layout could not be parsed (${reason}). Check quotes and brackets.`]);
  }

  const errors: string[] = [];
  if (result.meta.incomplete) {
    errors.push("The layout looks cut off: a bracket, parenthesis or quote is not closed.");
  }
  for (const e of result.meta.errors) {
    if (e.severity === "warning" && result.root) continue;
    errors.push(e.statementId ? `${e.statementId}: ${e.message}` : e.message);
  }
  if (result.meta.unresolved.length) {
    errors.push(
      `Undefined names: ${result.meta.unresolved.join(", ")}. Define each one on its own line or remove it.`,
    );
  }
  if (!result.root) {
    if (!errors.length)
      errors.push(`No card to draw. The first line must be root = ${JUNE_ROOT}([...]).`);
  } else if (result.root.typeName !== JUNE_ROOT) {
    errors.push(`root must be a ${JUNE_ROOT}(...), not ${result.root.typeName}(...).`);
  }

  return errors.length ? fail(errors) : { ok: true };
}

function fail(all: string[]): OpenUIValidation {
  const unique = [...new Set(all)];
  if (unique.length <= MAX_LAYOUT_ERRORS) return { ok: false, errors: unique };
  const shown = unique.slice(0, MAX_LAYOUT_ERRORS - 1);
  shown.push(`…and ${unique.length - shown.length} more problems. Fix the ones above first.`);
  return { ok: false, errors: shown };
}
