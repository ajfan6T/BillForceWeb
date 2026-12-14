/**
 * The A4 invoice as files: a PNG picture of the whole invoice, and a PDF with one A4 page per
 * 297 mm of it. The PDF is written here (each page holds a sharp JPEG of that part of the
 * invoice), so it works the same in the Windows app, the browser and on phones, without the
 * print dialog.
 */
import { canvasBlob, htmlCanvas } from './receiptImage';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const A4_PT = { width: 595.28, height: 841.89 };
/** About 240 dpi: sharp when printed, a few hundred KB per page. */
const SCALE = 2.5;

export async function invoicePng(html: string): Promise<Blob> {
  return canvasBlob(await htmlCanvas(html, A4_WIDTH_MM, SCALE), 'image/png');
}

export async function invoicePdf(html: string): Promise<Blob> {
  const whole = await htmlCanvas(html, A4_WIDTH_MM, SCALE);
  const pageHeight = Math.round((whole.width * A4_HEIGHT_MM) / A4_WIDTH_MM);
  // A few pixels over a page (rounding) do not make an empty extra page.
  const pages = Math.max(1, Math.ceil((whole.height - 4) / pageHeight));
  const jpegs: Array<{ data: Uint8Array; width: number; height: number }> = [];
  for (let i = 0; i < pages; i++) {
    const page = document.createElement('canvas');
    page.width = whole.width;
    page.height = pageHeight;
    const g = page.getContext('2d');
    if (!g) throw new Error('The PDF could not be made.');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, page.width, page.height);
    g.drawImage(whole, 0, -i * pageHeight);
    const blob = await canvasBlob(page, 'image/jpeg', 0.9);
    jpegs.push({ data: new Uint8Array(await blob.arrayBuffer()), width: page.width, height: page.height });
  }
  return new Blob([pdfFromJpegs(jpegs) as BlobPart], { type: 'application/pdf' });
}

/** A PDF with one A4 page per JPEG, each filling its page. */
export function pdfFromJpegs(images: Array<{ data: Uint8Array; width: number; height: number }>): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? enc.encode(part) : part;
    chunks.push(bytes);
    size += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = size;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  push('%PDF-1.4\n%âãÏÓ\n');
  // 1: catalog, 2: page tree, then per page: page, content, image.
  const pageIds = images.map((_, i) => 3 + i * 3);
  object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () => push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${images.length} >>`));
  images.forEach((img, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const draw = `q ${A4_PT.width} 0 0 ${A4_PT.height} 0 0 cm /Im0 Do Q`;
    object(pageId, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_PT.width} ${A4_PT.height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
    object(contentId, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(imageId, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.data.length} >>\nstream\n`);
      push(img.data);
      push('\nendstream');
    });
  });
  const count = 3 + images.length * 3;
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
