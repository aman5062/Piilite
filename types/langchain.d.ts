import type { Piilite, PiiliteOptions, PiiliteSession } from "../index.d.ts";

export interface WrapOptions extends PiiliteOptions {
  /** Use an existing instance instead of building one from the options */
  shield?: Piilite;
  /** One set of placeholders for all requests of a chat: `shield.session()` */
  session?: PiiliteSession;
}

/** Masks invoke(), stream() and batch() of a chat model or LLM, and restores the output. */
export declare function withPiilite<T extends object>(model: T, options?: WrapOptions): T;
export default withPiilite;
