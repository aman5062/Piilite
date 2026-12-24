import type { Piilite, PiiliteOptions, PiiliteSession } from "../index.d.ts";

export interface WrapOptions extends PiiliteOptions {
  /** Use an existing instance instead of building one from the options */
  shield?: Piilite;
  /** One set of placeholders for all requests of a chat: `shield.session()` */
  session?: PiiliteSession;
}

/**
 * Masks chat.completions.create() and responses.create(), and restores the reply.
 * Other methods that send text throw. create() returns a plain Promise (no .withResponse()).
 */
export declare function withPiilite<T extends object>(client: T, options?: WrapOptions): T;
export default withPiilite;
