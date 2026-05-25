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
import { writeFile as fsWriteFile, readFile as fsReadFile } from 'fs/promises';
import fs from 'fs/promises';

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
    expect(res.status).toBe(201);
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
    vi.mocked(auth).mockResolvedValueOnce(null as any);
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

import type { Pool } from 'pg';
import { GET as uploadsGet } from '@/app/api/uploads/[layerId]/route';
import { hashPassword } from '@/lib/password';

async function seedDisplayWithLayer(pool: Pool, svgPath = 'uploads/diagrams/test-file.svg') {
  const hash = await hashPassword('pw12345678');
  const { rows: [user] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ('d1','d@x',$1,'designer') RETURNING id`,
    [hash],
  );
  const { rows: [display] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by)
     VALUES ('Test', 'test', $1, $1) RETURNING id`,
    [user.id],
  );
  const { rows: [layer] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.display_layers (display_id, name, diagram_url, diagram_format, is_base)
     VALUES ($1, 'Base', $2, 'svg', true) RETURNING id`,
    [display.id, svgPath],
  );
  return { userId: user.id, displayId: display.id, layerId: layer.id };
}

describe('GET /api/uploads/[layerId]', () => {
  beforeEach(async () => {
    await startTestDb();
    vi.clearAllMocks();
    // Default: readFile returns test SVG content
    vi.mocked(fsReadFile).mockResolvedValue(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>') as any,
    );
  });

  it('returns SVG content with correct Content-Type for svg layer', async () => {
    const { pool } = await startTestDb();
    const { layerId } = await seedDisplayWithLayer(pool);

    const res = await uploadsGet(
      new Request(`http://localhost/api/uploads/${layerId}`) as any,
      { params: Promise.resolve({ layerId }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    const text = await res.text();
    expect(text).toContain('<svg');
  });

  it('returns 404 for unknown layerId', async () => {
    const res = await uploadsGet(
      new Request('http://localhost/api/uploads/00000000-0000-0000-0000-000000000000') as any,
      { params: Promise.resolve({ layerId: '00000000-0000-0000-0000-000000000000' }) },
    );
    expect(res.status).toBe(404);
  });

  it('returns 401 for unauthenticated request', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await uploadsGet(
      new Request('http://localhost/api/uploads/anything') as any,
      { params: Promise.resolve({ layerId: 'anything' }) },
    );
    expect(res.status).toBe(401);
  });

  it('returns 404 when file is missing from disk', async () => {
    const { pool } = await startTestDb();
    const { layerId } = await seedDisplayWithLayer(pool);
    vi.mocked(fsReadFile).mockRejectedValueOnce(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    const res = await uploadsGet(
      new Request(`http://localhost/api/uploads/${layerId}`) as any,
      { params: Promise.resolve({ layerId }) },
    );
    expect(res.status).toBe(404);
  });
});
