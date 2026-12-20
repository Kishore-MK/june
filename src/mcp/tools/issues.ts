import type { z } from "zod";

/** Turns zod issues into one sentence that names the bad fields and how to fix the call. */
export function describeIssues(error: z.ZodError, tool: string, hint: string): string {
  const parts = error.issues.slice(0, 3).map((i) => {
    const path = i.path.length > 0 ? i.path.join(".") : "input";
    return `${path}: ${i.message}`;
  });
  return `Invalid ${tool} input (${parts.join("; ")}). ${hint}`;
}
