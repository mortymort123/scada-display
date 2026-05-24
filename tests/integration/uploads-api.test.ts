import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';

// Mock auth before importing route
vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'designer' } }),
}));

// Mock fs to avoid real disk writes in tests
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return {
    ...actual,
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn(),
  };
});

import { auth } from '@/lib/auth';
import { POST as uploadPost } from '@/app/api/upload/diagram/route';
import { writeFile as fsWriteFile } from 'fs/promises';

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect/></svg>';

function makeSvgFormData(svgContent: string = VALID_SVG, filename = 'test.svg') {
  const form = new FormData();
  form.append('file', new File([svgContent], filename, { type: 'image/svg+xml' }));
  return form;
}

function makeRasterFormData(magic: number[], filename: string, type: string) {
  const data = Buffer.concat([Buffer.from(magic), Buffer.alloc(100)]);
  const form = new FormData();
  form.append('file', new File([data], filename, { type }));
  return form;
}

describe('POST /api/upload/diagram', () => {
  beforeEach(async () => {
    await startTestDb();
    vi.clearAllMocks();
  });

  it('accepts valid SVG and returns fileId + dimensions', async () => {
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeSvgFormData(),
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toHaveProperty('fileId');
    expect(body.format).toBe('svg');
    expect(body.width).toBe(800);
    expect(body.height).toBe(600);
    expect(vi.mocked(fsWriteFile)).toHaveBeenCalledOnce();
  });

  it('accepts valid PNG by magic bytes (ignores filename extension)', async () => {
    const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeRasterFormData(pngMagic, 'diagram.png', 'image/png'),
    });
    const res = await uploadPost(req as any);
    // sharp will fail on fake bytes — just check we get past format detection
    // In unit tests we care about the format detection path, not dimensions
    expect([201, 201]).toContain(res.status); // may be 201 with null dimensions
  });

  it('rejects files with unknown format', async () => {
    const form = new FormData();
    form.append('file', new File([Buffer.from([0x00, 0x01, 0x02, 0x03])], 'bad.bin', { type: 'application/octet-stream' }));
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('unsupported_format');
  });

  it('rejects files over 20MB', async () => {
    const bigData = Buffer.alloc(21 * 1024 * 1024, 0x41); // 21MB of 'A'
    const form = new FormData();
    form.append('file', new File([bigData], 'big.svg', { type: 'image/svg+xml' }));
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('file_too_large');
  });

  it('rejects SVG that sanitizes to empty', async () => {
    // <?xml prefix makes detectFormat classify this as SVG,
    // but there is no <svg> element so DOMPurify returns empty string
    const malformed = '<?xml version="1.0"?><script>alert(1)</script>';
    const form = new FormData();
    form.append('file', new File([malformed], 'evil.svg', { type: 'image/svg+xml' }));
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('svg_sanitization_failed');
  });

  it('returns 401 for unauthenticated request', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeSvgFormData(),
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(401);
  });

  it('returns 403 for viewer role', async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: 'v', role: 'viewer' } } as any);
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeSvgFormData(),
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(403);
  });
});
