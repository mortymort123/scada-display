'use client';
import { useState } from 'react';

interface DataSource {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  schema: string;
  username: string;
  sslMode: string;
}

interface Props {
  existing?: DataSource;
  onClose: () => void;
  onSaved: () => void;
}

export function DataSourceDialog({ existing, onClose, onSaved }: Props) {
  const [form, setForm] = useState({
    name: existing?.name ?? '',
    host: existing?.host ?? '',
    port: existing?.port ?? 5432,
    database: existing?.database ?? '',
    schema: existing?.schema ?? 'public',
    username: existing?.username ?? '',
    password: '',
    sslMode: existing?.sslMode ?? 'require',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    setError(null);
    const body = { ...form };
    if (!form.password && existing) delete (body as Record<string, unknown>).password;
    const res = await fetch(
      existing ? `/api/admin/data-sources/${existing.id}` : '/api/admin/data-sources',
      { method: existing ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
    setSaving(false);
    if (!res.ok) { setError('Save failed'); return; }
    onSaved();
    onClose();
  }

  async function testConn() {
    setTestResult('Testing…');
    if (existing) {
      const res = await fetch(`/api/admin/data-sources/${existing.id}/test`, { method: 'POST' });
      const json = await res.json();
      setTestResult(json.ok ? '✓ Connected' : `✗ ${json.error}`);
    } else {
      const res = await fetch('/api/admin/data-sources/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      setTestResult(json.ok ? '✓ Connected' : `✗ ${json.error}`);
    }
  }

  const fields: Array<{ key: string; label: string; type?: string; min?: number; options?: string[] }> = [
    { key: 'name', label: 'Name' },
    { key: 'host', label: 'Host' },
    { key: 'port', label: 'Port', type: 'number', min: 1 },
    { key: 'database', label: 'Database' },
    { key: 'schema', label: 'Schema' },
    { key: 'username', label: 'Username' },
    { key: 'password', label: existing ? 'Password (leave blank to keep)' : 'Password', type: 'password' },
    { key: 'sslMode', label: 'SSL mode', options: ['disable', 'require', 'verify-full'] },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-96 rounded-lg bg-white p-6 shadow-xl">
        <h2 className="mb-4 text-base font-semibold">{existing ? 'Edit' : 'New'} Data Source</h2>
        <div className="space-y-2 text-sm">
          {fields.map(({ key, label, type, min, options }) => (
            <label key={key} className="block">
              <span className="text-gray-600">{label}</span>
              {options ? (
                <select className="mt-0.5 w-full rounded border px-2 py-1"
                  value={(form as Record<string, unknown>)[key] as string}
                  onChange={(e) => set(key, e.target.value)}>
                  {options.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input type={type ?? 'text'} min={min} className="mt-0.5 w-full rounded border px-2 py-1"
                  value={(form as Record<string, unknown>)[key] as string | number}
                  onChange={(e) => set(key, type === 'number' ? Number(e.target.value) : e.target.value)} />
              )}
            </label>
          ))}
        </div>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        {testResult && <p className="mt-2 text-xs">{testResult}</p>}
        <div className="mt-4 flex justify-between">
          <div className="flex gap-2">
            <button onClick={save} disabled={saving}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button onClick={onClose} className="rounded border px-3 py-1.5 text-sm text-gray-700">Cancel</button>
          </div>
          <button
            onClick={testConn}
            disabled={!existing && !form.password}
            className="rounded border px-3 py-1.5 text-sm text-gray-600 disabled:opacity-40"
          >
            Test connection
          </button>
        </div>
      </div>
    </div>
  );
}
