// MY-PROGRESS: the whole report as a PDF file, made on the phone (loaded only when Save or Share is tapped).
import { pageJpeg } from './pageImage';
import { pdfFromJpegs } from './pdf';

export async function reportPdf(pages: HTMLElement[], title: string, fileName: string, onPage?: (done: number) => void): Promise<File> {
  const shots = [];
  const tallest = Math.max(...pages.map((p) => p.getBoundingClientRect().height));
  for (const page of pages) { shots.push(await pageJpeg(page, 2, tallest)); onPage?.(shots.length); } // one at a time: a phone has little memory
  return new File([pdfFromJpegs(shots, title)], fileName, { type: 'application/pdf' });
}
