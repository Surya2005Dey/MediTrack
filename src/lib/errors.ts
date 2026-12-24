import { ZodError } from "zod";

/** An error whose message is safe to show to the user. */
export class AppError extends Error {}

export interface ActionState {
  ok?: boolean;
  error?: string;
  message?: string;
}

/** Turn a thrown error into form state. Unknown errors are logged, not leaked. */
export function toActionError(err: unknown): ActionState {
  if (err instanceof AppError) return { error: err.message };
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    if (!issue) return { error: "Invalid input" };
    const field = issue.path.join(".");
    return { error: field ? `${field}: ${issue.message}` : issue.message };
  }
  if ((err as { code?: number })?.code === 11000) return { error: "That record already exists." };
  console.error(err);
  return { error: "Something went wrong. Please try again." };
}
