export type DiagramFormat = 'svg' | 'png' | 'jpeg';

const MAX_BYTES = 20 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

export function detectFormat(bytes: Buffer): DiagramFormat | null {
  if (bytes.length >= 4 && bytes.subarray(0, 4).equals(PNG_MAGIC)) return 'png';
  if (bytes.length >= 3 && bytes.subarray(0, 3).equals(JPEG_MAGIC)) return 'jpeg';
  const head = bytes.subarray(0, 512).toString('utf8');
  if (head.includes('<svg') || head.includes('<?xml')) return 'svg';
  return null;
}

export function checkSize(bytes: number): boolean {
  return bytes <= MAX_BYTES;
}

export function extractSvgDimensions(svg: string): { width: number | null; height: number | null } {
  const wMatch = svg.match(/\bwidth=["'](\d+(?:\.\d+)?)/);
  const hMatch = svg.match(/\bheight=["'](\d+(?:\.\d+)?)/);
  if (wMatch && hMatch) {
    return { width: Math.round(parseFloat(wMatch[1])), height: Math.round(parseFloat(hMatch[1])) };
  }
  const vbMatch = svg.match(/\bviewBox=["']([^"']+)/);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/);
    if (parts.length === 4) {
      return {
        width: Math.round(parseFloat(parts[2])),
        height: Math.round(parseFloat(parts[3])),
      };
    }
  }
  return { width: null, height: null };
}
