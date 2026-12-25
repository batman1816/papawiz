/** Draws one page at a time, the one being read first, so that scrolling stays smooth. */
export class DrawQueue {
  /** The page being read. */
  reading = 0;
  #jobs = new Map<number, () => Promise<void>>();
  #busy = false;

  /** Returns the function that takes the job out again if it has not started. */
  add(page: number, job: () => Promise<void>): () => void {
    this.#jobs.set(page, job);
    void this.#run();
    return () => {
      if (this.#jobs.get(page) === job) this.#jobs.delete(page);
    };
  }

  async #run() {
    if (this.#busy) return;
    this.#busy = true;
    await null; // let every page of this update get in line before choosing
    const distance = (page: number) => (page < this.reading ? this.reading - page + 0.5 : page - this.reading);
    while (this.#jobs.size) {
      const page = [...this.#jobs.keys()].reduce((a, b) => (distance(b) < distance(a) ? b : a));
      const job = this.#jobs.get(page)!;
      this.#jobs.delete(page);
      await job().catch(() => {});
    }
    this.#busy = false;
  }
}
