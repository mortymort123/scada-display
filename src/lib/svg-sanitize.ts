import { JSDOM } from 'jsdom';
import DOMPurify from 'dompurify';

// Pattern for external URLs we want to block in href/xlink:href attributes.
const EXTERNAL_URL_RE = /^(https?:)?\/\//i;

function createPurify() {
  const { window } = new JSDOM('');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const purify = DOMPurify(window as any);

  // Strip external URLs from href and xlink:href to prevent image/use exfiltration.
  purify.addHook('afterSanitizeAttributes', (node) => {
    if (node.hasAttribute('href') && EXTERNAL_URL_RE.test(node.getAttribute('href') ?? '')) {
      node.removeAttribute('href');
    }
    if (node.hasAttribute('xlink:href') && EXTERNAL_URL_RE.test(node.getAttribute('xlink:href') ?? '')) {
      node.removeAttribute('xlink:href');
    }
  });

  return purify;
}

export function sanitizeSvg(svgContent: string): string {
  const purify = createPurify();
  return purify.sanitize(svgContent, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'style'],
    FORBID_ATTR: ['onload', 'onclick', 'onmouseover', 'onerror', 'onmouseout'],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  });
}

export function isSanitizedEmpty(clean: string): boolean {
  return clean.trim() === '' || !clean.includes('<svg');
}
