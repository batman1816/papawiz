"use client";

import { useActionState, useState } from "react";
import { Field, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AiAdminState } from "./admin-actions";
import { loadModelsAction, saveDailyCapAction, saveModelAction, testConnectionAction } from "./admin-actions";
import { AI_TASKS, type AiTask } from "./tasks";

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

type Task = (typeof AI_TASKS)[number];

/** Load the provider's models once, then give every AI job its own model. */
export function ModelForms({ active, canLoad }: { active: Partial<Record<AiTask, string>>; canLoad: boolean }) {
  const [loaded, loadAction] = useActionState(loadModelsAction, {} as AiAdminState);
  const models = loaded.models ?? [];
  // OpenRouter marks its free models with ":free"; anything else there is billed per use.
  const hasFreeTags = models.some((m) => m.endsWith(":free"));
  const [freeOnly, setFreeOnly] = useState(true);
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const visible = models.filter((m) => (!hasFreeTags || !freeOnly || m.endsWith(":free")) && m.toLowerCase().includes(needle));

  return (
    <div className="space-y-6">
      <form action={loadAction} className="flex flex-wrap items-center gap-4">
        <SubmitButton variant="secondary" pendingLabel="asking the provider…" disabled={!canLoad}>
          load models
        </SubmitButton>
        {!canLoad ? <p className="text-sm text-white/55">set AI_API_KEY first, then you can load the list.</p> : null}
        <Status state={loaded} />
      </form>

      {models.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Input
            aria-label="search models"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="search, e.g. nemotron"
            autoComplete="off"
            spellCheck={false}
            className="max-w-[260px]"
          />
          {hasFreeTags ? (
            <label className="flex items-center gap-2 text-sm text-white/80">
              <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} />
              only free models (ending in :free)
            </label>
          ) : null}
          <span className="text-sm text-white/50">{visible.length} shown</span>
        </div>
      ) : null}

      <div className="space-y-4">
        {AI_TASKS.map((t) => (
          <TaskRow key={t.key} task={t} activeModel={active[t.key] ?? null} fallbackModel={active.generate ?? null} models={visible} loaded={models.length > 0} />
        ))}
      </div>
    </div>
  );
}

function TaskRow({
  task,
  activeModel,
  fallbackModel,
  models,
  loaded,
}: {
  task: Task;
  activeModel: string | null;
  fallbackModel: string | null;
  models: string[];
  loaded: boolean;
}) {
  const [saved, saveAction] = useActionState(saveModelAction, {} as AiAdminState);
  const options = activeModel && !models.includes(activeModel) ? [activeModel, ...models] : models;
  const using = activeModel ?? (task.key === "generate" ? null : fallbackModel);

  return (
    <div className="rounded-2xl border border-white/10 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-xl font-bold lowercase">{task.label}</h3>
        <p className="font-mono text-xs text-white/50">
          {activeModel ? `using ${activeModel}` : using ? `no model of its own: uses ${using}` : "no model yet"}
        </p>
      </div>
      <p className="mt-1 max-w-2xl text-sm text-white/55">{task.hint}</p>
      <p className="mt-1 text-[13px] text-white/45">
        suggested: <span className="font-mono">{task.suggested}</span>
      </p>

      <form action={saveAction} className="mt-3 flex flex-wrap items-end gap-3">
        <input type="hidden" name="purpose" value={task.key} />
        <div className="min-w-[240px] flex-1">
          {loaded && options.length > 0 ? (
            <Field label="model" htmlFor={`ai-model-${task.key}`}>
              <Select id={`ai-model-${task.key}`} name="model" defaultValue={options.includes(activeModel ?? "") ? (activeModel ?? undefined) : options.includes(task.suggested) ? task.suggested : options[0]} required>
                {options.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="model" htmlFor={`ai-model-${task.key}`} hint="or load the list above and pick from it">
              <Input id={`ai-model-${task.key}`} name="model" defaultValue={activeModel ?? task.suggested} autoComplete="off" spellCheck={false} required />
            </Field>
          )}
        </div>
        <SubmitButton pendingLabel="saving…">use this model</SubmitButton>
        <div className="basis-full">
          <Status state={saved} />
        </div>
      </form>

      <div className="mt-3">
        <TestForm purpose={task.key} ready={Boolean(using)} />
      </div>
    </div>
  );
}

/** One tiny test call for one job. Uses no premium credits. */
export function TestForm({ ready, purpose = "generate" }: { ready: boolean; purpose?: AiTask }) {
  const [state, action] = useActionState(testConnectionAction, {} as AiAdminState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-4">
      <input type="hidden" name="purpose" value={purpose} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="testing…" disabled={!ready}>
        test this one
      </SubmitButton>
      {!ready ? <p className="text-sm text-white/55">needs AI_API_KEY and a model first.</p> : null}
      <Status state={state} />
    </form>
  );
}

/** One number: how many AI calls the whole site may make per day (0 switches the AI off for everyone). */
export function DailyCapForm({ cap }: { cap: number | null }) {
  const [state, action] = useActionState(saveDailyCapAction, {} as AiAdminState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div className="w-44">
        <Field label="calls per day" htmlFor="ai-daily-cap" hint="0 to 5000">
          <Input id="ai-daily-cap" name="cap" type="number" inputMode="numeric" min={0} max={5000} step={1} defaultValue={cap ?? ""} required />
        </Field>
      </div>
      <SubmitButton pendingLabel="saving…">save the limit</SubmitButton>
      <div className="basis-full">
        <Status state={state} />
      </div>
    </form>
  );
}
