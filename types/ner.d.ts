import type { Recognizer } from "../index.d.ts";

/** Turns a transformers.js token-classification pipeline into a `recognizers` entry. */
export declare function nerRecognizer(
  pipeline: (text: string, options?: any) => Promise<any>,
  options?: { labels?: Record<string, string>; minScore?: number; chunkSize?: number }
): Recognizer;
export default nerRecognizer;
