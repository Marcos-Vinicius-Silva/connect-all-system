import { create } from 'qrcode';

export function orderLabelQr(url: string): { viewBox: string; path: string } {
  const { modules } = create(url, { errorCorrectionLevel: 'M' });
  // Keep the four-module quiet zone around the symbol on the printed label.
  const margin = 4;
  const path: string[] = [];
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column)) path.push(`M${column + margin} ${row + margin}h1v1h-1z`);
    }
  }
  const size = modules.size + margin * 2;
  return { viewBox: `0 0 ${size} ${size}`, path: path.join('') };
}
