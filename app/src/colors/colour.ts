import type { Cluster } from '../palette.worker.ts';

export const hex = ({ rgb: { r, g, b } }: Cluster) =>
  '#' +
  [r, g, b]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
/** Dot radius for a share of the picture: area follows share. */
export const dot = (share: number, scale: number) =>
  3 + Math.sqrt(share) * scale;
/** The chroma at the outer ring. Almost every real colour is inside it. */
export const CHROMA_RING = 0.32;
