/**
 * A bill as an A4 invoice (Bills → bill → A4 invoice): a preview of the page, and buttons to
 * download it as PDF or PNG, or print it on A4 paper.
 */
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { Download, FileImage, Printer } from 'lucide-react';
import { useQuery } from '../../hooks';
import { useToast } from '../../feedback';
import { Alert, Button, Loading, Page, PageHeader } from '../../components/ui';
import { downloadInBrowser } from '../../browserActions';
import { invoicePdf, invoicePng } from '../../invoiceFiles';
import { LoadError } from './common';

const A4_PX = { width: 794, height: 1123 };

function save(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  downloadInBrowser(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function InvoicePage() {
  const id = Number(useParams().id);
  const q = useQuery('sales.invoice', { id });
  const toast = useToast();
  const [busy, setBusy] = useState<'pdf' | 'png' | null>(null);
  const [scale, setScale] = useState(1);
  const [pageHeight, setPageHeight] = useState(A4_PX.height);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  // The preview is the real A4 page (794 px wide), scaled to fit the screen.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / A4_PX.width));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [q.data]);

  const back = `/sales/bills/${id}`;
  if (q.error) {
    return (
      <Page>
        <PageHeader title="A4 invoice" back={back} />
        <LoadError title="This invoice cannot be opened" error={q.error} back={back} backLabel="Back to the bill" onRetry={q.reload} />
      </Page>
    );
  }
  if (!q.data) return <Loading />;
  const inv = q.data;

  const download = async (kind: 'pdf' | 'png') => {
    setBusy(kind);
    try {
      const blob = kind === 'pdf' ? await invoicePdf(inv.html) : await invoicePng(inv.html);
      save(blob, `${inv.fileName}.${kind}`);
      toast.success(`${inv.fileName}.${kind} downloaded.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The file could not be made.');
    } finally {
      setBusy(null);
    }
  };

  const print = () => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  };

  return (
    <Page>
      <PageHeader
        back={back}
        title={`Invoice ${inv.billNo}`}
        subtitle="A4 invoice with your business details and logo. Change bank details and terms in Settings → A4 invoice."
        actions={
          <>
            <Button variant="primary" icon={<Download size={16} />} loading={busy === 'pdf'} disabled={!!busy} onClick={() => void download('pdf')}>
              Download PDF
            </Button>
            <Button icon={<FileImage size={16} />} loading={busy === 'png'} disabled={!!busy} onClick={() => void download('png')}>
              Download PNG
            </Button>
            <Button icon={<Printer size={16} />} onClick={print}>
              Print
            </Button>
          </>
        }
      />
      <div className="inv-preview" ref={box}>
        <div className="inv-sheet" style={{ width: A4_PX.width * scale, height: pageHeight * scale }}>
          <iframe
            ref={frame}
            title={`Invoice ${inv.billNo}`}
            srcDoc={inv.html}
            sandbox="allow-same-origin allow-modals"
            onLoad={(e) => {
              const doc = e.currentTarget.contentDocument;
              if (doc) setPageHeight(Math.max(A4_PX.height, doc.documentElement.scrollHeight));
            }}
            style={{ width: A4_PX.width, height: pageHeight, transform: `scale(${scale})`, transformOrigin: '0 0' }}
          />
        </div>
      </div>
      {scale < 0.6 && <Alert tone="blue">The preview is made smaller to fit your screen; the PDF, PNG and print are full A4.</Alert>}
    </Page>
  );
}
