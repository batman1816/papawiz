import styles from "./text-layer.module.css";

/**
 * Keeps a drag selection steady. The words of a page are separate boxes, so over the white between them the browser
 * picks a far-off one and the selection jumps. While selecting, an empty sheet covers the page and sits, in the DOM,
 * right next to the last selected word: the white then belongs to that spot. pdf.js's own viewer does the same.
 */
export function steadySelection(root: HTMLElement): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  let before: Range | undefined;

  const layers = () => root.querySelectorAll<HTMLElement>("[data-text-layer]");
  const sheetOf = (layer: Element | null | undefined) => layer?.querySelector<HTMLElement>(`.${styles.end}`);

  function rest() {
    before = undefined;
    for (const layer of layers()) {
      layer.removeAttribute("data-selecting");
      const sheet = sheetOf(layer);
      sheet?.removeAttribute("data-beside");
      if (sheet && sheet !== layer.lastChild) layer.append(sheet);
    }
  }

  function follow() {
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    for (const layer of layers()) layer.toggleAttribute("data-selecting", range.intersectsNode(layer));

    // the end that moves is the one next to the pointer
    const startMoves =
      before && (range.compareBoundaryPoints(Range.END_TO_END, before) === 0 || range.compareBoundaryPoints(Range.START_TO_END, before) === 0);
    before = range.cloneRange();
    const node = startMoves ? range.startContainer : range.endContainer;
    const word = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-text-layer] > span");
    const sheet = sheetOf(word?.parentElement);
    if (!word || !sheet) return;
    sheet.setAttribute("data-beside", "");
    if (startMoves) word.before(sheet);
    else word.after(sheet);
  }

  root.addEventListener("pointerdown", (e) => (e.target as Element).closest("[data-text-layer]")?.setAttribute("data-selecting", ""), { signal });
  document.addEventListener("selectionchange", follow, { signal });
  document.addEventListener("pointerup", rest, { signal });
  document.addEventListener("keyup", rest, { signal });
  window.addEventListener("blur", rest, { signal });
  return () => listening.abort();
}
