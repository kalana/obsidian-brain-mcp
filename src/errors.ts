/** Thrown by placeholder implementations that are scheduled for a later step. */
export class NotImplementedError extends Error {
  override name = "NotImplementedError";
  constructor(what: string) {
    super(`Not implemented yet: ${what}`);
  }
}
