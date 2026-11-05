import { useState, useEffect, useRef } from 'react';
import { FolderOpen, Download, FileText, Search, Eye, X, Loader2, AlertCircle, User } from 'lucide-react';
import useReviewModules, { formatFileSize } from '../../hooks/useReviewModules';

const CATEGORIES = ['All', 'GenEd', 'ProfEd', 'Major'];

// Matches the u-badge convention used in UserDashboard.jsx
const CATEGORY_BADGE = {
  GenEd:  'u-badge u-badge-success',
  ProfEd: 'u-badge u-badge-blue',
  Major:  'u-badge u-badge-purple',
};

const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const TEXT_RE = /\.(txt|md|csv|json|log|rtf)$/i;

// Ano ang ipapakita sa modal base sa content-type ng Blob / pangalan ng file.
function previewKind(type = '', fileName = '') {
  const t = (type || '').toLowerCase();
  if (t.includes('pdf') || /\.pdf$/i.test(fileName)) return 'pdf';
  if (t.startsWith('image/') || IMAGE_RE.test(fileName)) return 'image';
  if (t.includes('wordprocessingml') || /\.docx$/i.test(fileName)) return 'docx';
  if (t.startsWith('text/') || TEXT_RE.test(fileName)) return 'text';
  return 'other'; // hindi kayang i-render ng browser — fallback na lang
}

const errText = (err, fallback) =>
  err?.response?.data?.detail || err?.message || fallback;

// ── DOCX preview (docx-preview) ─────────────────────────────────────────────
// Dynamic import: hindi nasasama ang docx-preview sa main bundle —
// na-download lang ito kapag may ni-preview na Word document.
function DocxPreview({ blob }) {
  const hostRef = useRef(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return undefined;
    host.innerHTML = '';

    (async () => {
      try {
        const { renderAsync } = await import('docx-preview');
        if (cancelled || !hostRef.current) return;
        await renderAsync(blob, hostRef.current, undefined, {
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
        });
      } catch (err) {
        console.error('DOCX render failed:', err);
        if (!cancelled) setError('Could not render this Word document.');
      }
    })();

    return () => {
      cancelled = true;
      if (host) host.innerHTML = '';
    };
  }, [blob]);

  if (error) {
    return (
      <div className="u-preview-msg u-preview-error">
        <AlertCircle size={26} />
        <p>{error}</p>
      </div>
    );
  }
  return <div className="u-docx-host" ref={hostRef} />;
}

// ── Plain-text preview (txt, csv, md, ...) ──────────────────────────────────
function TextPreview({ blob }) {
  const [text, setText] = useState(null);

  useEffect(() => {
    let cancelled = false;
    blob.text()
      .then((t) => { if (!cancelled) setText(t); })
      .catch(() => { if (!cancelled) setText(''); });
    return () => { cancelled = true; };
  }, [blob]);

  return <pre className="u-preview-text">{text === null ? 'Loading...' : text}</pre>;
}

export default function ReviewModulesPage() {
  const { modules, downloadModule, fetchPreview } = useReviewModules();

  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');

  // Preview modal: { module, blob, url, kind, loading, error } | null
  const [preview, setPreview] = useState(null);
  // Binibilang ang mga request para hindi ma-overwrite ang state
  // kapag mabilis na binuksan/isara ang modal habang naglo-load pa.
  const previewReq = useRef(0);

  // I-revoke ang blob URL kapag pinalitan o isinara ang preview (memory leak).
  useEffect(() => {
    if (!preview?.url) return undefined;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview?.url]);

  const openPreview = async (m) => {
    const req = ++previewReq.current;
    setPreview({ module: m, blob: null, url: null, kind: 'other', loading: true, error: null });
    try {
      const blob = await fetchPreview(m);
      if (previewReq.current !== req) return; // na-isara na habang naglo-load
      setPreview({
        module: m,
        blob,
        url: URL.createObjectURL(blob),
        kind: previewKind(blob.type, m.fileName),
        loading: false,
        error: null,
      });
    } catch (err) {
      if (previewReq.current !== req) return;
      setPreview({ module: m, blob: null, url: null, kind: 'other', loading: false, error: errText(err, 'Could not load this file for preview.') });
    }
  };

  const closePreview = () => {
    previewReq.current += 1; // kanselahin ang nakalinyang request
    setPreview(null);
  };

  // Isara gamit ang Escape.
  useEffect(() => {
    if (!preview) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closePreview(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = modules.filter((m) => {
    const matchCat = filter === 'All' || m.category === filter;
    const matchSearch = m.title.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch;
  });

  return (
    <>
      <div className="user-topbar">
        <div className="user-topbar-left">
          <h1>Review Modules</h1>
          <p>Reviewer files uploaded by your instructors — download and study offline</p>
        </div>
      </div>

      <div className="user-content">
        <div className="user-card">
          <div className="user-card-header">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  className={`exam-btn ${filter === cat ? 'exam-btn-primary' : 'exam-btn-secondary'}`}
                  style={{ fontSize: 12, padding: '6px 14px' }}
                  onClick={() => setFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="user-search" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Search size={15} />
              <input
                placeholder="Search modules..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: 13 }}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '48px 20px', gap: 10, color: 'var(--user-text-muted)' }}>
              <FolderOpen size={40} />
              <p style={{ margin: 0, fontSize: 13.5 }}>
                {modules.length === 0
                  ? 'No review modules available yet. Check back once your instructor uploads some.'
                  : 'No modules match your search.'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {filtered.map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 14,
                    padding: '16px 20px', borderBottom: '1px solid var(--user-border)',
                  }}
                >
                  <div style={{
                    width: 40, height: 40, borderRadius: 10, flexShrink: 0,
                    background: 'var(--user-accent-soft)', color: 'var(--user-accent)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <FileText size={18} />
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--user-text)' }}>{m.title}</span>
                      <span className={CATEGORY_BADGE[m.category]}>{m.category}</span>
                    </div>
                    {m.description && (
                      <p style={{ margin: '0 0 3px', fontSize: 12, color: 'var(--user-text-sub)' }}>{m.description}</p>
                    )}
                    <p style={{ margin: 0, fontSize: 11.5, color: 'var(--user-text-muted)' }}>
                      {m.fileName} · {formatFileSize(m.fileSize)} · {new Date(m.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      {m.uploadedBy && <> · Uploaded by <span style={{ color: 'var(--user-text-sub)', fontWeight: 600 }}>{m.uploadedBy}</span></>}
                    </p>
                  </div>

                  <button
                    className="exam-btn exam-btn-secondary"
                    style={{ fontSize: 12, padding: '8px 16px', flexShrink: 0 }}
                    onClick={() => openPreview(m)}
                  >
                    <Eye size={13} /> Preview
                  </button>
                  <button
                    className="exam-btn exam-btn-primary"
                    style={{ fontSize: 12, padding: '8px 16px', flexShrink: 0 }}
                    onClick={() => downloadModule(m)}
                  >
                    <Download size={13} /> Download
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="user-save-bar" style={{ padding: '12px 20px', fontSize: 12, color: 'var(--user-text-muted)' }}>
            Showing {filtered.length} of {modules.length} modules
          </div>
        </div>
      </div>

      {/* ── Preview modal ── */}
      {preview && (
        <div className="u-preview-overlay" onClick={closePreview}>
          <div
            className="u-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview: ${preview.module.title}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="u-preview-head">
              <div className="u-preview-titles">
                <span className="u-preview-title">{preview.module.title}</span>
                <span className="u-preview-file">
                  {preview.module.fileName}
                  {preview.module.uploadedBy ? ` · Uploaded by ${preview.module.uploadedBy}` : ''}
                </span>
              </div>
              <div className="u-preview-tools">
                <button
                  className="exam-btn exam-btn-primary"
                  style={{ fontSize: 12, padding: '7px 14px' }}
                  onClick={() => downloadModule(preview.module)}
                >
                  <Download size={13} /> Download
                </button>
                <button className="u-preview-close" onClick={closePreview} aria-label="Close preview">
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="u-preview-body">
              {preview.loading && (
                <div className="u-preview-msg">
                  <Loader2 className="u-preview-spin" size={26} />
                  <p>Loading preview...</p>
                </div>
              )}

              {!preview.loading && preview.error && (
                <div className="u-preview-msg u-preview-error">
                  <AlertCircle size={26} />
                  <p>{preview.error}</p>
                  <button
                    className="exam-btn exam-btn-primary"
                    style={{ fontSize: 12, padding: '8px 16px' }}
                    onClick={() => downloadModule(preview.module)}
                  >
                    <Download size={13} /> Download instead
                  </button>
                </div>
              )}

              {!preview.loading && !preview.error && preview.kind === 'pdf' && (
                <iframe className="u-preview-frame" title={preview.module.title} src={preview.url} />
              )}

              {!preview.loading && !preview.error && preview.kind === 'image' && (
                <img className="u-preview-img" src={preview.url} alt={preview.module.title} />
              )}

              {!preview.loading && !preview.error && preview.kind === 'docx' && preview.blob && (
                <DocxPreview blob={preview.blob} />
              )}

              {!preview.loading && !preview.error && preview.kind === 'text' && preview.blob && (
                <TextPreview blob={preview.blob} />
              )}

              {!preview.loading && !preview.error && preview.kind === 'other' && (
                <div className="u-preview-msg">
                  <FileText size={26} />
                  <p>This file type can't be previewed in the browser.</p>
                  <button
                    className="exam-btn exam-btn-primary"
                    style={{ fontSize: 12, padding: '8px 16px' }}
                    onClick={() => downloadModule(preview.module)}
                  >
                    <Download size={13} /> Download file
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
