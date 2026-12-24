import type { Piilite, PiiliteOptions } from "../index.d.ts";

export interface LoggerOptions extends PiiliteOptions {
  shield?: Piilite;
  /** Fields left as they are, besides level and time */
  skipKeys?: string[];
}

/** A winston format; put it before json() or printf(). */
export declare function piiliteFormat(options?: LoggerOptions): { options?: object; transform(info: any, options?: any): any };
export default piiliteFormat;
