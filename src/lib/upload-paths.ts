import path from 'path';

export function getUploadDir(): string {
  return process.env.UPLOAD_DIR ?? path.join(process.cwd(), 'uploads', 'diagrams');
}

export function fileIdToPath(fileId: string, format: 'svg' | 'png' | 'jpeg'): string {
  const ext = format === 'jpeg' ? 'jpg' : format;
  return path.join(getUploadDir(), `${fileId}.${ext}`);
}

export function fileIdToRelUrl(fileId: string, format: 'svg' | 'png' | 'jpeg'): string {
  const ext = format === 'jpeg' ? 'jpg' : format;
  return `uploads/diagrams/${fileId}.${ext}`;
}
