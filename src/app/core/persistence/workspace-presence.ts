// A shared lock identifies a live document whose in-memory edits may not be durable.
export class WorkspacePresence {
  private release?: () => void;
  private joined?: Promise<void>;
  private holding?: Promise<void>;
  private readonly locks = globalThis.navigator?.locks;
  readonly supported = !!this.locks;

  constructor(private readonly name: string) {}

  enter(): Promise<void> {
    const locks = this.locks;
    if (!locks) return Promise.resolve();
    return (this.joined ??= new Promise((resolve, reject) => {
      this.holding = locks.request(
        this.name,
        { mode: 'shared' },
        () =>
          new Promise<void>((release) => {
            this.release = release;
            resolve();
          }),
      );
      void this.holding.catch(reject);
    }));
  }

  leave(): void {
    this.release?.();
    this.release = undefined;
    this.joined = undefined;
    this.holding = undefined;
  }

  async exclusive<T>(write: () => Promise<T>): Promise<T> {
    if (!this.locks) throw new Error('coordination-unavailable');
    await this.enter();
    const holding = this.holding;
    this.leave();
    await holding;
    try {
      return await this.locks.request(
        this.name,
        { ifAvailable: true },
        (lock) => {
          if (!lock) throw new Error('other-tab');
          return write();
        },
      );
    } finally {
      await this.enter();
    }
  }
}
