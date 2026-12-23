import { buildMyDataZip } from './you';

/** Download my data (You › Settings, and before deleting an account): builds the zip and saves it. Returns what to say. */
export async function downloadMyData(onProgress: (text: string) => void): Promise<string> {
  onProgress('Preparing your data…');
  const { blob, missing } = await buildMyDataZip((done, total) =>
    onProgress(total ? `Preparing your data… adding your files: ${done} of ${total}` : 'Preparing your data…'),
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wmt-my-data-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return missing ? `Downloaded. ${missing} file(s) couldn't be added; try again later.` : 'Downloaded. Check your downloads folder.';
}

/** F-11: 5 downloads an hour per member; the database answers the 6th with PT429. */
export function downloadFailure(err: unknown): string {
  const limited = typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'PT429';
  return limited
    ? 'You’ve downloaded your data several times this hour. Please try again in an hour.'
    : "We couldn't build your download. Check your connection and try again.";
}
