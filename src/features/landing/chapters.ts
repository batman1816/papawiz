export type Chapter = {
  id: string;
  n: number;
  label: string;
  color: string; // CSS colour (theme token)
  sticker: string; // /public/stickers/<name>.png
};

export const CHAPTERS: Chapter[] = [
  { id: "tab-chaos", n: 1, label: "tab chaos", color: "var(--color-c1)", sticker: "melting" },
  { id: "build", n: 2, label: "build a paper", color: "var(--color-c2)", sticker: "memo" },
  { id: "free", n: 3, label: "free fr", color: "var(--color-c3)", sticker: "money" },
  { id: "wizard", n: 4, label: "ai wizard", color: "var(--color-c4)", sticker: "crystal" },
  { id: "boards", n: 5, label: "any board", color: "var(--color-c5)", sticker: "globe" },
  { id: "your-turn", n: 6, label: "your turn", color: "var(--color-c6)", sticker: "rocket" },
];
