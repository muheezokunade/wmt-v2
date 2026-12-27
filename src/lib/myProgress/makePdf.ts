// MY-PROGRESS: the whole report as a PDF file, made on the phone (loaded only when Save or Share is tapped).
import { pageJpeg } from './pageImage';
import { pdfFromJpegs } from './pdf';

export async function reportPdf(pages: HTMLElement[], title: string, fileName: string): Promise<File> {
  const shots = [];
  for (const page of pages) shots.push(await pageJpeg(page)); // one at a time: a phone has little memory to spare
  return new File([pdfFromJpegs(shots, title)], fileName, { type: 'application/pdf' });
}
