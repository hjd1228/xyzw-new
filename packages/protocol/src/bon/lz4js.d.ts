declare module "lz4js" {
  export function compress(bytes: Uint8Array, maxSize?: number): Uint8Array;
}
declare module "lz4js/xxh32.js" {
  export function hash(
    seed: number,
    bytes: Uint8Array,
    offset: number,
    size: number,
  ): number;
}
