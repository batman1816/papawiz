import { describe, expect, it } from "vitest";
import { DrawQueue } from "./draw-queue";

const tick = () => new Promise((done) => setTimeout(done));

describe("draw queue", () => {
  it("draws one page at a time, the page being read first and then the ones after it", async () => {
    const queue = new DrawQueue();
    queue.reading = 6;
    const order: number[] = [];
    let running = 0;
    for (const page of [5, 6, 7, 8]) {
      queue.add(page, async () => {
        expect(++running).toBe(1);
        await tick();
        running--;
        order.push(page);
      });
    }
    await new Promise((done) => setTimeout(done, 50));
    expect(order).toEqual([6, 7, 5, 8]);
  });

  it("skips a page that left, and carries on after one that failed", async () => {
    const queue = new DrawQueue();
    const drawn: number[] = [];
    queue.add(0, () => Promise.reject(new Error("broken page")));
    const leave = queue.add(1, async () => void drawn.push(1));
    queue.add(2, async () => void drawn.push(2));
    leave();
    await tick();
    queue.add(3, async () => void drawn.push(3));
    await tick();
    expect(drawn).toEqual([2, 3]);
  });
});
