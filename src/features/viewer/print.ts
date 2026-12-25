/** Prints the original PDF, not the web page. Phones can't print a hidden frame, so they get the PDF itself. */
export async function printPdf(src: string): Promise<void> {
  if (matchMedia("(pointer: coarse)").matches) {
    window.open(src, "_blank", "noopener");
    return;
  }
  const res = await fetch(src);
  if (!res.ok) throw new Error(`print: ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  document.getElementById("print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "print-frame";
  frame.title = "print";
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;border:0";
  frame.src = url;
  frame.onload = () => frame.contentWindow?.print();
  document.body.append(frame);
}
