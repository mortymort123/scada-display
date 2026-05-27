'use client';
import { useEffect, useState, useCallback } from 'react';
import { DataSourceDialog } from './DataSourceDialog';

interface DataSource {
  id: string; name: string; host: string; port: number;
  database: string; schema: string; username: string; sslMode: string;
  createdAt: string;
}

export default function DataSourcesClient() {
  const [rows, setRows] = useState<DataSource[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DataSource | undefined>();

  const load = useCallback(() => {
    fetch('/api/admin/data-sources').then((r) => r.json()).then(setRows).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  async function remove(id: string) {
    if (!confirm('Delete this data source?')) return;
    const res = await fetch(`/api/admin/data-sources/${id}`, { method: 'DELETE' });
    if (res.ok) load();
    else alert((await res.json()).message ?? 'Delete failed');
  }

  return (
    <div>
      <button onClick={() => { setEditing(undefined); setDialogOpen(true); }}
        className="mb-3 rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700">
        + New data source
      </button>

      <table className="w-full border-collapse text-sm">
        <thead className="bg-gray-100 text-left">
          <tr>
            <th className="px-2 py-1">Name</th>
            <th className="px-2 py-1">Host</th>
            <th className="px-2 py-1">Database</th>
            <th className="px-2 py-1">SSL</th>
            <th className="px-2 py-1"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((ds) => (
            <tr key={ds.id} className="border-t">
              <td className="px-2 py-1 font-medium">{ds.name}</td>
              <td className="px-2 py-1 text-gray-500">{ds.host}:{ds.port}</td>
              <td className="px-2 py-1 text-gray-500">{ds.database}</td>
              <td className="px-2 py-1 text-gray-500">{ds.sslMode}</td>
              <td className="px-2 py-1 text-right space-x-2">
                <button onClick={() => { setEditing(ds); setDialogOpen(true); }}
                  className="text-blue-600 hover:underline">Edit</button>
                <button onClick={() => remove(ds.id)}
                  className="text-red-500 hover:underline">Delete</button>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={5} className="px-2 py-4 text-center text-gray-400">No data sources yet.</td></tr>
          )}
        </tbody>
      </table>

      {dialogOpen && (
        <DataSourceDialog
          existing={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={load}
        />
      )}
    </div>
  );
}
