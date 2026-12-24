import type { Piilite, PiiliteOptions } from "../index.d.ts";

export interface LoggerOptions extends PiiliteOptions {
  shield?: Piilite;
  /** Fields left as they are, besides level and time */
  skipKeys?: string[];
}

/** Your pino options with masking added. Needs pino 9 or newer. */
export declare function piilitePino<T extends object>(pinoOptions?: T, options?: LoggerOptions): T & { hooks: { streamWrite(line: string): string } };
export default piilitePino;
