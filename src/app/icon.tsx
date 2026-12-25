import { ImageResponse } from "next/og";
import { display } from "./_og/assets";
import { Mark } from "./_og/mark";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** Tab icon: the wordmark's "p." on black. */
export default async function Icon() {
  return new ImageResponse(<Mark px={64} />, { ...size, fonts: [{ name: "Bricolage", data: await display(), weight: 800, style: "normal" }] });
}
