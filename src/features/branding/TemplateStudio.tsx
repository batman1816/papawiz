"use client";

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { EmptyState, Notice, Badge } from "@/components/ui/misc";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { createTemplate, deleteTemplate, duplicateTemplate, renameTemplate, saveTemplate, setDefaultTemplate } from "./actions";
import { TemplateEditor } from "./TemplateEditor";
import { LIMITS, defaultSettings, exampleSettings, type TemplateRow } from "./types";

type Msg = { tone: "success" | "danger"; text: string } | null;

/** The /account/branding screen: your templates on top, the editor and live preview below. */
export function TemplateStudio({
  userId,
  premium,
  initialTemplates,
  initialUrls,
  profileInstitution,
}: {
  userId: string;
  premium: boolean;
  initialTemplates: TemplateRow[];
  initialUrls: Record<string, string>;
  profileInstitution: string;
}) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [selectedId, setSelectedId] = useState<string | null>(initialTemplates[0]?.id ?? null);
  const [urls, setUrls] = useState(initialUrls);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const selected = templates.find((t) => t.id === selectedId) ?? null;
  const addUrl = useCallback((path: string, url: string) => setUrls((u) => ({ ...u, [path]: url })), []);

  function select(id: string) {
    if (id === selectedId) return;
    if (dirty && !window.confirm("you have unsaved changes. leave them behind?")) return;
    setDirty(false);
    setSelectedId(id);
    setMsg(null);
  }

  async function run<T extends { ok: boolean }>(key: string, job: () => Promise<T>, after: (r: Extract<T, { ok: true }>) => void) {
    setBusy(key);
    setMsg(null);
    try {
      const r = await job();
      if (r.ok) after(r as Extract<T, { ok: true }>);
      else setMsg({ tone: "danger", text: (r as unknown as { message: string }).message });
    } catch {
      setMsg({ tone: "danger", text: "something went wrong. check your connection and try again." });
    } finally {
      setBusy(null);
    }
  }

  const create = () =>
    run(
      "create",
      () => createTemplate(newName.trim() || "my template", { ...defaultSettings(), institution: profileInstitution }),
      (r) => {
        setTemplates(r.templates);
        if ("template" in r) {
          setSelectedId(r.template.id);
          setDirty(false);
        }
        setNewName("");
        setMsg({ tone: "success", text: "template made. set it up below." });
      },
    );

  if (!premium) {
    return (
      <TemplateEditor userId={userId} name={null} initial={exampleSettings()} urls={{}} locked institutionFallback="" onUrl={addUrl} />
    );
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="tpl-list" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="tpl-list" className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">
            your templates
          </h2>
          <form
            className="flex w-full flex-wrap items-end gap-2 sm:w-auto"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <Field label="new template" htmlFor="new-template-name" className="min-w-0 flex-1 sm:w-56 sm:flex-none">
              <Input id="new-template-name" value={newName} maxLength={LIMITS.name} placeholder="e.g. class 9 tests" onChange={(e) => setNewName(e.target.value)} className="h-10" />
            </Field>
            <Button type="submit" size="md" disabled={busy !== null} aria-busy={busy === "create" || undefined}>
              {busy === "create" ? <Spinner /> : null}
              make it
            </Button>
          </form>
        </div>

        {msg ? (
          <Notice tone={msg.tone} role={msg.tone === "danger" ? "alert" : "status"}>
            {msg.text}
          </Notice>
        ) : null}

        {templates.length === 0 ? (
          <EmptyState title="no templates yet">give your first one a name above. it becomes your default, so every paper you print uses it.</EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => {
              const isSel = t.id === selectedId;
              const isRenaming = renaming?.id === t.id;
              return (
                <li key={t.id} className={cn("rounded-2xl border p-4 transition-colors", isSel ? "border-accent/60 bg-accent-soft" : "border-line bg-surface")}>
                  {isRenaming ? (
                    <form
                      className="flex items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run(
                          `rename-${t.id}`,
                          () => renameTemplate(t.id, renaming.name),
                          (r) => {
                            setTemplates(r.templates);
                            setRenaming(null);
                          },
                        );
                      }}
                    >
                      <Field label="new name" htmlFor={`rename-${t.id}`} className="min-w-0 flex-1">
                        <Input id={`rename-${t.id}`} autoFocus value={renaming.name} maxLength={LIMITS.name} onChange={(e) => setRenaming({ id: t.id, name: e.target.value })} className="h-10" />
                      </Field>
                      <Button type="submit" size="sm" disabled={busy !== null}>
                        ok
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRenaming(null)}>
                        cancel
                      </Button>
                    </form>
                  ) : (
                    <button type="button" onClick={() => select(t.id)} aria-pressed={isSel} className="flex w-full items-center justify-between gap-2 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/30 rounded-lg">
                      <span className="min-w-0 break-words font-display text-lg font-extrabold lowercase leading-tight tracking-[-0.03em]">{t.name}</span>
                      {t.is_default ? <Badge tone="accent">default</Badge> : null}
                    </button>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => setRenaming({ id: t.id, name: t.name })} disabled={busy !== null} aria-label={`rename ${t.name}`}>
                      rename
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy !== null}
                      aria-label={`duplicate ${t.name}`}
                      onClick={() =>
                        void run(
                          `dup-${t.id}`,
                          () => duplicateTemplate(t.id),
                          (r) => {
                            setTemplates(r.templates);
                            setMsg({ tone: "success", text: "copied. find it in the list." });
                          },
                        )
                      }
                    >
                      {busy === `dup-${t.id}` ? <Spinner /> : null}
                      duplicate
                    </Button>
                    {t.is_default ? null : (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        aria-label={`make ${t.name} your default`}
                        onClick={() =>
                          void run(
                            `def-${t.id}`,
                            () => setDefaultTemplate(t.id),
                            (r) => {
                              setTemplates(r.templates);
                              setMsg({ tone: "success", text: `"${t.name}" is your default now.` });
                            },
                          )
                        }
                      >
                        {busy === `def-${t.id}` ? <Spinner /> : null}
                        make default
                      </Button>
                    )}
                    {confirmDelete === t.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy !== null}
                          onClick={() =>
                            void run(
                              `del-${t.id}`,
                              () => deleteTemplate(t.id),
                              (r) => {
                                setTemplates(r.templates);
                                setConfirmDelete(null);
                                if (selectedId === t.id) {
                                  setSelectedId(r.templates[0]?.id ?? null);
                                  setDirty(false);
                                }
                                setMsg({ tone: "success", text: "deleted." });
                              },
                            )
                          }
                        >
                          {busy === `del-${t.id}` ? <Spinner /> : null}
                          yes, delete
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                          keep it
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirmDelete(t.id)} aria-label={`delete ${t.name}`}>
                        delete
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[13px] text-muted">the default is used for every paper unless you pick another one on that paper. papers can pick their own from the paper page.</p>
      </section>

      {selected ? (
        <section aria-label={`editing ${selected.name}`}>
          <TemplateEditor
            key={selected.id}
            userId={userId}
            name={selected.name}
            initial={selected.settings}
            urls={urls}
            locked={false}
            institutionFallback={profileInstitution}
            onUrl={addUrl}
            onDirty={setDirty}
            onSave={async (settings) => {
              const r = await saveTemplate(selected.id, settings);
              if (r.ok) {
                setTemplates(r.templates);
                return { ok: true };
              }
              return { ok: false, message: r.message };
            }}
          />
        </section>
      ) : null}
    </div>
  );
}
