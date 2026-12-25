import { useEffect, type RefObject } from "react";

type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * React empties a form after its action has run, also when the action found a mistake. Without this, a picked option
 * can look picked while the first one is what gets sent. Picked options always stay; typed text stays after an error.
 */
export function useKeepFields(ref: RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    const onReset = () => {
      const kept = [...form.querySelectorAll<FormField>("input:not([type=hidden]):not([type=file]), select, textarea")].map((el) => ({
        el,
        value: el.value,
        checked: el instanceof HTMLInputElement && el.checked,
      }));
      setTimeout(() => {
        const failed = !!form.querySelector("[role=alert], [aria-invalid=true]");
        for (const { el, value, checked } of kept) {
          const type = el instanceof HTMLInputElement ? el.type : el.tagName;
          if (type === "radio") (el as HTMLInputElement).checked = checked;
          else if (type === "SELECT") el.value = value;
          else if (failed && type === "checkbox") (el as HTMLInputElement).checked = checked;
          else if (failed) el.value = value;
        }
        form.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      }, 0);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [ref]);
}
