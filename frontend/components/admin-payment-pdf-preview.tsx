'use client';

import { useEffect, useRef, useState } from 'react';
import { AnnotationMode, getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import { AdminButton } from './admin-ui';
import { SafeReturnLoader } from './safereturn-loader';
import styles from './admin-management.module.css';

export default function PdfEvidencePreview({ blob, ur }: { blob: Blob; ur: boolean }) {
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>();
    const [page, setPage] = useState(1);
    const [zoom, setZoom] = useState(1);

    useEffect(() => {
        let closed = false;
        let task: PDFDocumentLoadingTask | undefined;
        async function load() {
            const data = new Uint8Array(await blob.arrayBuffer());
            if (closed) return;
            GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
            // Display page pixels only. Forms, links and embedded document actions are never mounted.
            task = getDocument({ data, enableXfa: false, stopAtErrors: true, useWasm: false,
                disableWorkerRendering: true, maxImageSize: 24_000_000, canvasMaxAreaInBytes: 32_000_000 });
            task.onPassword = () => { void task?.destroy().catch(() => {}); };
            const document = await task.promise;
            if (!closed) setPdf(document);
        }
        load().catch(() => { if (!closed) setPdf(null); });
        return () => {
            closed = true;
            void task?.destroy().catch(() => {});
        };
    }, [blob]);

    if (pdf === null) return <PdfPreviewError ur={ur}/>;
    if (!pdf) return <SafeReturnLoader variant="section" ur={ur}
        message={ur ? 'پی ڈی ایف کا پیش منظر لوڈ ہو رہا ہے…' : 'Loading PDF preview…'}/>;

    const pageLabel = ur ? `صفحہ ${page} از ${pdf.numPages}` : `Page ${page} of ${pdf.numPages}`;
    return <>
        <div className={styles.actions}>
            {pdf.numPages > 1 && <>
                <AdminButton variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    {ur ? 'پچھلا صفحہ' : 'Previous page'}
                </AdminButton>
                <span role="status">{pageLabel}</span>
                <AdminButton variant="outline" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}>
                    {ur ? 'اگلا صفحہ' : 'Next page'}
                </AdminButton>
            </>}
            <AdminButton variant="outline" disabled={zoom >= 2} onClick={() => setZoom(Math.min(2, zoom + .25))}>
                {ur ? 'بڑا کریں' : 'Zoom in'}
            </AdminButton>
            <AdminButton variant="outline" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - .25))}>
                {ur ? 'چھوٹا کریں' : 'Zoom out'}
            </AdminButton>
        </div>
        <PdfPage key={page} pdf={pdf} page={page} zoom={zoom} label={pageLabel} ur={ur}/>
    </>;
}

function PdfPreviewError({ ur }: { ur: boolean }) {
    return <p role="alert">{ur ? 'اس پی ڈی ایف کا پیش منظر نہیں دکھایا جا سکا۔'
        : 'This PDF could not be previewed.'}</p>;
}

function PdfPage({ pdf, page, zoom, label, ur }: {
    pdf: PDFDocumentProxy; page: number; zoom: number; label: string; ur: boolean;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

    useEffect(() => {
        const target = canvas.current;
        if (!target) return;
        let closed = false;
        let render: RenderTask | undefined;
        async function draw(target: HTMLCanvasElement) {
            const documentPage = await pdf.getPage(page);
            if (closed) return;
            const { width, height } = documentPage.getViewport({ scale: 1 });
            if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
                setStatus('failed');
                return;
            }
            const viewport = documentPage.getViewport({ scale: Math.min(3, 2400 / Math.max(width, height)) });
            target.width = Math.ceil(viewport.width);
            target.height = Math.ceil(viewport.height);
            render = documentPage.render({ canvas: target, viewport, annotationMode: AnnotationMode.DISABLE });
            await render.promise;
            if (!closed) setStatus('ready');
        }
        draw(target).catch(() => { if (!closed) setStatus('failed'); });
        return () => {
            closed = true;
            render?.cancel();
            target.width = target.height = 0;
        };
    }, [page, pdf]);

    return <>
        {status === 'loading' && <SafeReturnLoader variant="section" ur={ur}
            message={ur ? 'صفحہ لوڈ ہو رہا ہے…' : 'Loading PDF page…'}/>}
        {status === 'failed' && <PdfPreviewError ur={ur}/>}
        <div className={styles.evidenceViewport} dir="ltr" tabIndex={status === 'ready' ? 0 : undefined}
            role="region" aria-label={ur ? 'اسکرول کے ساتھ پی ڈی ایف کا پیش منظر' : 'Scrollable PDF preview'}>
            <canvas ref={canvas} role="img" aria-label={label}
                style={{ display: status === 'ready' ? undefined : 'none', inlineSize: zoom > 1 ? `${zoom * 100}%` : undefined }}/>
        </div>
    </>;
}
