"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import type { ActionState } from "@/lib/errors";

export function SubmitButton({
  children,
  className = "btn",
}: {
  children: ReactNode;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending ? (
        <>
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Please wait…
        </>
      ) : (
        children
      )}
    </button>
  );
}

/**
 * Form wired to a server action `(prev, formData) => Promise<ActionState>`.
 * React resets the fields after every submit, so on error we put the typed values back.
 */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  const [state, formAction] = useActionState(async (prev: ActionState, formData: FormData) => {
    submitted.current = formData;
    return action(prev, formData);
  }, {});

  useEffect(() => {
    if (!state.error || !submitted.current || !ref.current) return;
    for (const el of Array.from(ref.current.elements)) {
      if (
        (el instanceof HTMLInputElement ||
          el instanceof HTMLSelectElement ||
          el instanceof HTMLTextAreaElement) &&
        el.name &&
        !["hidden", "password", "checkbox", "radio", "submit"].includes(el.type)
      ) {
        const value = submitted.current.get(el.name);
        if (typeof value === "string") el.value = value;
      }
    }
  }, [state]);

  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {state.error && (
        <p role="alert" className="notice notice-error col-span-full">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="notice notice-success col-span-full">
          {state.message}
        </p>
      )}
    </form>
  );
}
