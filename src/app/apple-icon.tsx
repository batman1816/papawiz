import { ImageResponse } from "next/og";
import { display } from "./_og/assets";
import { Mark } from "./_og/mark";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon (iOS draws its own rounded corners). */
export default async function AppleIcon() {
  return new ImageResponse(<Mark px={180} square />, { ...size, fonts: [{ name: "Bricolage", data: await display(), weight: 800, style: "normal" }] });
}
