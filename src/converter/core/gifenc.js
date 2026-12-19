/**
 * gifenc ships an ESM build (used by esbuild in the extension bundle) and a CJS build
 * (what Node resolves for unit tests). A namespace import bridges both without relying
 * on Node's CJS named-export detection.
 */
import * as gifencNamespace from 'gifenc';

const gifenc = gifencNamespace.default ?? gifencNamespace;

export const GIFEncoder = gifenc.GIFEncoder;
export const quantize = gifenc.quantize;
export const applyPalette = gifenc.applyPalette;
