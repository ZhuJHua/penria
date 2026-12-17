declare module "cn-font-split/dist/load.mjs" {
  export function resolveBinPath(options?: { isMusl?: () => boolean }): string;
}

declare module "cn-font-split/dist/node/isMusl.mjs" {
  export function isMusl(): boolean;
}

declare module "cn-font-split/dist/createAPI.mjs" {
  import type { fontSplit } from "cn-font-split";

  export function createAPI(
    fn: (input: Uint8Array, len: number, cb: unknown) => void,
    wrapCallback: (onMessage: (chunk: Uint8Array) => void) => unknown,
    cleanup?: () => void,
  ): typeof fontSplit;
}
