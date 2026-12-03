/* Candidate unusually bright pixels, compared with their immediate neighbours.
 * This is a display aid, not a determination that a pixel is defective.
 */
(function (root) {
  'use strict';
  /**
   * For each unmasked finite pixel, calculate the median of its valid 8-connected
   * neighbours. A candidate exceeds that median by BOTH the chosen absolute
   * excess and (ratio - 1) * |median|. At least four neighbours are required.
   * Absolute excess prevents numerical instability when the median is zero.
   * @returns {{flags: Uint8Array, count: number}}
   */
  function findAbnormalPixels(pixels, width, height, mask, ratio, minExcess) {
    if (!pixels || pixels.length !== width * height || width < 1 || height < 1) {
      throw new Error('Image dimensions do not match the pixel data.');
    }
    if (mask && mask.length !== pixels.length) throw new Error('Mask dimensions do not match the image.');
    if (!Number.isFinite(ratio) || ratio <= 1 || !Number.isFinite(minExcess) || minExcess < 0) {
      throw new Error('Use a ratio greater than 1 and a non-negative minimum difference.');
    }
    const flags = new Uint8Array(pixels.length);
    const neighbours = new Float64Array(8);
    let count = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x, v = pixels[i];
        if ((mask && mask[i]) || !Number.isFinite(v)) continue;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            const j = yy * width + xx, value = pixels[j];
            if ((mask && mask[j]) || !Number.isFinite(value)) continue;
            let k = n++;
            while (k > 0 && neighbours[k - 1] > value) { neighbours[k] = neighbours[k - 1]; k--; }
            neighbours[k] = value;
          }
        }
        if (n < 4) continue;
        const median = n % 2 ? neighbours[n >> 1] : (neighbours[(n >> 1) - 1] + neighbours[n >> 1]) / 2;
        const difference = v - median;
        if (difference > minExcess && difference > Math.abs(median) * (ratio - 1)) { flags[i] = 1; count++; }
      }
    }
    return {flags, count};
  }
  root.findAbnormalPixels = findAbnormalPixels;
  if (typeof module !== 'undefined' && module.exports) module.exports = {findAbnormalPixels};
})(typeof globalThis !== 'undefined' ? globalThis : this);
