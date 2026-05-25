import Link from 'next/link';

interface Props {
  display: {
    id: string;
    name: string;
    slug: string;
    displayGroup: string | null;
    status: string;
    updatedAt: Date;
    baseLayerId: string | null;
  };
}

export default function DisplayCard({ display }: Props) {
  const { name, slug, status, updatedAt, baseLayerId } = display;
  return (
    <Link
      href={`/displays/${slug}`}
      className="block rounded border bg-white hover:border-blue-400 transition-colors overflow-hidden"
    >
      <div className="h-32 bg-gray-50 flex items-center justify-center overflow-hidden">
        {baseLayerId ? (
          <img
            src={`/api/uploads/${baseLayerId}`}
            alt={name}
            className="w-full h-full object-contain"
          />
        ) : (
          <span className="text-xs text-gray-400">No diagram</span>
        )}
      </div>
      <div className="p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-sm truncate">{name}</span>
          <span
            className={`shrink-0 text-xs px-1.5 py-0.5 rounded ${
              status === 'published'
                ? 'bg-blue-100 text-blue-700'
                : 'bg-gray-100 text-gray-500'
            }`}
          >
            {status}
          </span>
        </div>
        <p className="text-xs text-gray-400 mt-1">
          Updated {new Date(updatedAt).toLocaleDateString()}
        </p>
      </div>
    </Link>
  );
}
