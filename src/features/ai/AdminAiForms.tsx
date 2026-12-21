"use client";

import { useActionState } from "react";
import { Field, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AiAdminState } from "./admin-actions";
import { loadModelsAction, saveModelAction, testConnectionAction } from "./admin-actions";

function Status({ state }: { state: AiAdminState }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-danger">
        {state.error}
      </p>
    );
  if (state.message)
    return (
      <p role="status" className="text-sm font-semibold text-success">
        {state.message}
      </p>
    );
  return null;
}

/** Load the provider's models, pick one, save it as the active model. */
export function ModelForms({ activeModel, canLoad }: { activeModel: string | null; canLoad: boolean }) {
  const [loaded, loadAction] = useActionState(loadModelsAction, {} as AiAdminState);
  const [saved, saveAction] = useActionState(saveModelAction, {} as AiAdminState);
  const models = loaded.models ?? [];
  const options = activeModel && !models.includes(activeModel) ? [activeModel, ...models] : models;

  return (
    <div className="space-y-5">
      <form action={loadAction} className="flex flex-wrap items-center gap-4">
        <SubmitButton variant="secondary" pendingLabel="asking the provider…" disabled={!canLoad}>
          load models
        </SubmitButton>
        {!canLoad ? <p className="text-sm text-white/55">set AI_API_KEY first, then you can load the list.</p> : null}
        <Status state={loaded} />
      </form>

      <form action={saveAction} className="flex flex-wrap items-end gap-4">
        <div className="min-w-[240px] flex-1">
          {options.length > 0 ? (
            <Field label="model" htmlFor="ai-model" hint="this is what every premium solution uses">
              <Select id="ai-model" name="model" defaultValue={activeModel ?? options[0]} required>
                {options.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="model" htmlFor="ai-model" hint="or load the list above and pick from it">
              <Input id="ai-model" name="model" defaultValue={activeModel ?? ""} placeholder="e.g. gemini-2.5-flash" autoComplete="off" spellCheck={false} required />
            </Field>
          )}
        </div>
        <SubmitButton pendingLabel="saving…">use this model</SubmitButton>
        <div className="basis-full">
          <Status state={saved} />
        </div>
      </form>
    </div>
  );
}

/** One tiny test call. Uses no premium credits. */
export function TestForm({ ready }: { ready: boolean }) {
  const [state, action] = useActionState(testConnectionAction, {} as AiAdminState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-4">
      <SubmitButton variant="secondary" pendingLabel="testing…" disabled={!ready}>
        test the connection
      </SubmitButton>
      {!ready ? <p className="text-sm text-white/55">needs AI_API_KEY and a model first.</p> : null}
      <Status state={state} />
    </form>
  );
}
