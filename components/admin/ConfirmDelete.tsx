"use client";

import { useActionState, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/work/action";
import { btn } from "./ui";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/** "Устгах" button that opens a confirmation dialog; the action runs only after the user confirms. */
export function ConfirmDelete({
  action,
  hidden,
  title = "Устгахдаа итгэлтэй байна уу?",
  description,
  label = "Устгах",
}: {
  action: Action;
  hidden: Record<string, string>;
  title?: string;
  description?: ReactNode;
  label?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, formAction] = useActionState(action, null);

  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className={btn.danger}>
        {label}
      </button>
      <dialog
        ref={ref}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="m-auto w-[min(92vw,420px)] rounded-2xl bg-white p-0 text-left whitespace-normal shadow-xl backdrop:bg-black/40"
      >
        <form action={formAction} className="flex flex-col gap-3 p-6">
          {Object.entries(hidden).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <h2 className="text-lg font-semibold text-ink">{title}</h2>
          {description && <p className="text-sm text-muted">{description}</p>}
          {state && !state.ok && state.message && (
            <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
              {state.message}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => ref.current?.close()} className={btn.outline}>
              Болих
            </button>
            <ConfirmButton label={label} />
          </div>
        </form>
      </dialog>
    </>
  );
}

function ConfirmButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="inline-flex items-center justify-center rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
    >
      {pending ? "Устгаж байна…" : label}
    </button>
  );
}
