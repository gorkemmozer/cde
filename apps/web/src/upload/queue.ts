/** Aynı anda en fazla `limit` görevi çalıştıran basit kuyruk (FIFO). */
export function createTaskQueue(limit: number) {
  const waiting: (() => Promise<unknown>)[] = [];
  let running = 0;
  const next = () => {
    while (running < limit && waiting.length > 0) {
      const task = waiting.shift() as () => Promise<unknown>;
      running++;
      void task()
        .catch(() => undefined) // hata görevin kendisinde işlenir
        .finally(() => {
          running--;
          next();
        });
    }
  };
  return {
    push(task: () => Promise<unknown>) {
      waiting.push(task);
      next();
    },
    get running() {
      return running;
    },
    get waiting() {
      return waiting.length;
    },
  };
}
