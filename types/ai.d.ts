import type { Piilite, PiiliteOptions, PiiliteSession } from "../index.d.ts";

export interface WrapOptions extends PiiliteOptions {
  /** Use an existing instance instead of building one from the options */
  shield?: Piilite;
  /** One set of placeholders for all requests of a chat: `shield.session()` */
  session?: PiiliteSession;
}

/** Middleware for wrapLanguageModel() of the Vercel AI SDK. */
export declare function piiliteMiddleware(options?: WrapOptions): {
  readonly specificationVersion: "v4";
  transformParams(options: any): Promise<any>;
  wrapGenerate(options: any): Promise<any>;
  wrapStream(options: any): Promise<any>;
};
export default piiliteMiddleware;
