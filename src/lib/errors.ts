import { ZodError } from "zod";

/** An error whose message is safe to show to the user. */
export class AppError extends Error {}

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

/** What went wrong, fit for a log: the database library's own message repeats the values sent. */
export function reason(err: unknown): string {
  const cause = ((err as { cause?: unknown })?.cause ?? err) as { code?: string; message?: string };
  return [cause?.code, cause?.message].filter(Boolean).join(" ") || String(cause);
}

/** Turn a thrown error into form state. Unknown errors are logged, not leaked. */
export function toActionError(err: unknown): ActionState {
  if (err instanceof AppError) return { error: err.message };
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    if (!issue) return { error: "Invalid input" };
    const field = issue.path.join(".");
    // the library's own wording ("Too small: ...") means nothing to a person at a counter
    if (!field || !/^(Too small|Too big|Invalid)/.test(issue.message)) return { error: issue.message };
    return { error: `Check the ${field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}.` };
  }
  // the database library wraps the real error, and its message repeats the values that were sent
  const cause = (err as { cause?: { code?: string } })?.cause;
  if (cause?.code === "23505") return { error: "That record already exists." };
  // a database error is logged without its details; anything else keeps its stack trace
  console.error(cause?.code ? reason(err) : err);
  return { error: "Something went wrong. Please try again." };
}
