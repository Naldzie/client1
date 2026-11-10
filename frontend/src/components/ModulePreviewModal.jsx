// frontend/src/components/ModulePreviewModal.jsx
// Shared na preview ng Review Module para sa lahat ng role (student, instructor, admin).
// PDF, image, Word (.docx), PowerPoint (.pptx) at text — lahat binubuksan sa loob ng modal.
// Sa phone, ang bawat page/slide ay pinapaliit para kasya sa lapad ng screen (walang zoom-in).
import { useEffect, useRef, useState } from 'react';
import { Download, X, Loader2, AlertCircle, FileText } from 'lucide-react';
import './module-preview.css';

const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const TEXT_RE = /\.(txt|md|csv|json|log)$/i;
const LEGACY_OFFICE_RE = /\.(doc|ppt|pps|xls)$/i;

// Ano ang ipapakita base sa content-type ng Blob / pangalan ng file.
export function previewKind(type = '', fileName = '') {
  const t = (type || '').toLowerCase();
  if (t.includes('pdf') || /\.pdf$/i.test(fileName)) return 'pdf';
  if (t.startsWith('image/') || IMAGE_RE.test(fileName)) return 'image';
  if (t.includes('wordprocessingml') || /\.docx$/i.test(fileName)) return 'docx';
  if (t.includes('presentationml') || /\.(pptx|ppsx)$/i.test(fileName)) return 'pptx';
  if (LEGACY_OFFICE_RE.test(fileName)) return 'legacy';
  if (t.startsWith('text/') || TEXT_RE.test(fileName)) return 'text';
  return 'other';
}

const isSmallScreen = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(max-width: 768px), (pointer: coarse)').matches;

// Pinapaliit ang `content` (hindi pinapalaki) para kasya sa lapad ng `host`.
// CSS zoom: tama ang layout/scroll height, hindi tulad ng transform: scale.
function useFitToWidth(hostRef, getContent, deps) {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const fit = () => {
      const content = getContent(host);
      if (!content) return;
      content.style.zoom = '1';
      // Pinakamalapad na anak (page/slide) — hindi kasama sa scrollWidth ang overflow sa kaliwa
      const widest = Math.max(
        content.scrollWidth,
        ...Array.from(content.children, (c) => c.getBoundingClientRect().width),
      );
      const avail = host.clientWidth;
      const z = widest > 0 ? Math.min(1, avail / widest) : 1;
      content.style.zoom = String(z);
    };
    fit();
    const ro = new ResizeObserver(() => fit());
    ro.observe(host);
    const mo = new MutationObserver(() => fit()); // na-render na ang document
    mo.observe(host, { childList: true, subtree: false });
    return () => { ro.disconnect(); mo.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

function Message({ icon: Icon = FileText, error, children, onDownload, downloadLabel }) {
  return (
    <div className={`mp-msg${error ? ' mp-msg-error' : ''}`} role={error ? 'alert' : 'status'}>
      <Icon size={26} className={Icon === Loader2 ? 'mp-spin' : undefined} />
      <p>{children}</p>
      {onDownload && (
        <button type="button" className="mp-btn mp-btn-primary" onClick={onDownload}>
          <Download size={13} /> {downloadLabel || 'Download file'}
        </button>
      )}
    </div>
  );
}

// ── Word (.docx) ────────────────────────────────────────────────────────────
function DocxPreview({ blob, onDownload }) {
  const hostRef = useRef(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return undefined;
    host.innerHTML = '';
    setState('loading');
    (async () => {
      try {
        const { renderAsync } = await import('docx-preview');
        if (cancelled) return;
        await renderAsync(blob, host, undefined, {
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
        });
        if (!cancelled) setState('ready');
      } catch (err) {
        console.error('DOCX render failed:', err);
        if (!cancelled) setState('error');
      }
    })();
    return () => { cancelled = true; host.innerHTML = ''; };
  }, [blob]);

  useFitToWidth(hostRef, (host) => host.querySelector('.docx-wrapper'), [state]);

  return (
    <div className="mp-scroll">
      {state === 'loading' && <Message icon={Loader2}>Opening document...</Message>}
      {state === 'error' && (
        <Message icon={AlertCircle} error onDownload={onDownload} downloadLabel="Download instead">
          Could not render this Word document.
        </Message>
      )}
      <div className="mp-docx" ref={hostRef} hidden={state === 'error'} />
    </div>
  );
}

// ── PowerPoint (.pptx) ──────────────────────────────────────────────────────
function PptxPreview({ blob, onDownload }) {
  const hostRef = useRef(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let cancelled = false;
    let previewer = null;
    const host = hostRef.current;
    if (!host) return undefined;
    host.innerHTML = '';
    setState('loading');
    (async () => {
      try {
        const [{ init }, buffer] = await Promise.all([import('pptx-preview'), blob.arrayBuffer()]);
        if (cancelled) return;
        // Ini-render sa lapad ng screen (max 960) para kasya agad sa phone
        const width = Math.max(280, Math.min(960, host.clientWidth || 960));
        previewer = init(host, { width, height: Math.round(width * 9 / 16), mode: 'list' });
        await previewer.preview(buffer);
        if (!cancelled) setState('ready');
      } catch (err) {
        console.error('PPTX render failed:', err);
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
      try { previewer?.destroy?.(); } catch { /* wala nang gagawin */ }
      host.innerHTML = '';
    };
  }, [blob]);

  useFitToWidth(hostRef, (host) => host.firstElementChild, [state]);

  return (
    <div className="mp-scroll">
      {state === 'loading' && <Message icon={Loader2}>Opening presentation...</Message>}
      {state === 'error' && (
        <Message icon={AlertCircle} error onDownload={onDownload} downloadLabel="Download instead">
          Could not render this PowerPoint file.
        </Message>
      )}
      <div className="mp-pptx" ref={hostRef} hidden={state === 'error'} />
    </div>
  );
}

// ── PDF sa phone: bawat page ay canvas na kasya sa lapad ─────────────────────
// (Maraming mobile browser ang hindi nagpapakita ng PDF sa loob ng iframe.)
function PdfPagesPreview({ blob, onDownload }) {
  const hostRef = useRef(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let cancelled = false;
    let doc = null;
    const host = hostRef.current;
    if (!host) return undefined;
    host.innerHTML = '';
    setState('loading');
    (async () => {
      try {
        const [pdfjsLib, worker, data] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          blob.arrayBuffer(),
        ]);
        pdfjsLib.GlobalWorkerOptions.workerSrc = worker.default;
        doc = await pdfjsLib.getDocument({ data }).promise;
        if (cancelled) return;
        setState('ready');
        const cssWidth = Math.max(240, host.clientWidth);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let n = 1; n <= doc.numPages; n += 1) {
          if (cancelled) return;
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.className = 'mp-pdf-page';
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
          host.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise;
        }
      } catch (err) {
        console.error('PDF render failed:', err);
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
      try { doc?.destroy?.(); } catch { /* wala nang gagawin */ }
      host.innerHTML = '';
    };
  }, [blob]);

  return (
    <div className="mp-scroll">
      {state === 'loading' && <Message icon={Loader2}>Opening PDF...</Message>}
      {state === 'error' && (
        <Message icon={AlertCircle} error onDownload={onDownload} downloadLabel="Download instead">
          Could not open this PDF.
        </Message>
      )}
      <div className="mp-pdf" ref={hostRef} hidden={state === 'error'} />
    </div>
  );
}

function TextPreview({ blob }) {
  const [text, setText] = useState(null);
  useEffect(() => {
    let cancelled = false;
    blob.text()
      .then((t) => { if (!cancelled) setText(t); })
      .catch(() => { if (!cancelled) setText(''); });
    return () => { cancelled = true; };
  }, [blob]);
  return <pre className="mp-text">{text === null ? 'Loading...' : text}</pre>;
}

/**
 * area     : 'user' | 'inst' | 'admin' — para tumugma ang kulay sa role (light/dark)
 * module   : ang module na ipe-preview (o null para sarado)
 * fetchBlob: (module) => Promise<Blob>   — galing sa useReviewModules().fetchPreview
 * onDownload: (module) => void
 */
export default function ModulePreviewModal({ area = 'user', module, fetchBlob, onDownload, onClose }) {
  const [state, setState] = useState({ loading: true, error: null, blob: null, url: null, kind: 'other' });
  const [small] = useState(isSmallScreen);

  useEffect(() => {
    if (!module) return undefined;
    let cancelled = false;
    let url = null;
    setState({ loading: true, error: null, blob: null, url: null, kind: 'other' });
    fetchBlob(module)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ loading: false, error: null, blob, url, kind: previewKind(blob.type, module.fileName) });
      })
      .catch((err) => {
        if (!cancelled) {
          setState({ loading: false, error: err?.message || 'Could not load this file for preview.', blob: null, url: null, kind: 'other' });
        }
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [module, fetchBlob]);

  // Escape para isara; hindi gumagalaw ang page sa likod habang bukas
  useEffect(() => {
    if (!module) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [module, onClose]);

  if (!module) return null;

  const download = () => onDownload(module);
  const { loading, error, blob, url, kind } = state;
  const ready = !loading && !error;

  return (
    <div className={`mp-overlay mp-area-${area}`} onClick={onClose}>
      <div
        className="mp-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Preview: ${module.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mp-head">
          <div className="mp-titles">
            <span className="mp-title">{module.title}</span>
            <span className="mp-file">
              {module.fileName}
              {module.uploadedBy ? ` · Uploaded by ${module.uploadedBy}` : ''}
            </span>
          </div>
          <div className="mp-tools">
            <button type="button" className="mp-btn mp-btn-primary" onClick={download}>
              <Download size={13} /> <span className="mp-hide-xs">Download</span>
            </button>
            <button type="button" className="mp-close" onClick={onClose} aria-label="Close preview">
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="mp-body">
          {loading && <Message icon={Loader2}>Loading preview...</Message>}

          {!loading && error && (
            <Message icon={AlertCircle} error onDownload={download} downloadLabel="Download instead">
              {error}
            </Message>
          )}

          {ready && kind === 'pdf' && (small
            ? <PdfPagesPreview blob={blob} onDownload={download} />
            : <iframe className="mp-frame" title={module.title} src={url} />)}

          {ready && kind === 'image' && <img className="mp-img" src={url} alt={module.title} />}
          {ready && kind === 'docx' && <DocxPreview blob={blob} onDownload={download} />}
          {ready && kind === 'pptx' && <PptxPreview blob={blob} onDownload={download} />}
          {ready && kind === 'text' && <TextPreview blob={blob} />}

          {ready && kind === 'legacy' && (
            <Message onDownload={download}>
              Older Office files (.doc, .ppt, .xls) can&apos;t be previewed in the browser.
              Download it, or ask the uploader to save it as .docx, .pptx or PDF.
            </Message>
          )}

          {ready && kind === 'other' && (
            <Message onDownload={download}>This file type can&apos;t be previewed in the browser.</Message>
          )}
        </div>
      </div>
    </div>
  );
}
