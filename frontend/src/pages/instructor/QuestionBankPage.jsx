// frontend/src/pages/instructor/QuestionBankPage.jsx
import { useState, useRef, useEffect } from 'react';
import { BookOpen, Plus, Search, Edit2, Trash2, X, Upload, FileText, CheckCircle, AlertCircle, Copy, ClipboardCheck, Download, RotateCcw, ChevronLeft, ChevronRight, Layers, Gauge } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import useQuestionBank from '../../hooks/useQuestionBank';
import useAuthStore from '../../auth/useAuthStore';
import MajorField from '../../components/MajorField';
import apiError from '../../utils/apiError';
import { showAlert, askConfirm } from '../../utils/alerts';
import { PageLoader, EmptyState } from '../../components/ui/Feedback';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const CATEGORIES = ['All', 'GenEd', 'ProfEd', 'Major'];
// Bawat category ay may Set 1, 2 at 3 — hanggang 180 questions bawat set (dapat tugma sa backend).
const SETS = [1, 2, 3];
const MAX_PER_SET = 180;
const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];
const PAGE_SIZE = 25;

// CSV export ng mga question (bukas sa Excel / Google Sheets)
function downloadQuestionsCsv(rows) {
  const esc = (v) => {
    const text = String(v ?? '');
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = ['#', 'Question', 'Category', 'Set', 'Major', 'Subject', 'Difficulty',
    'Choice A', 'Choice B', 'Choice C', 'Choice D', 'Answer', 'Explanation'];
  const lines = rows.map((q, i) => [
    i + 1, q.question, q.category, q.set_number || 1, q.major || '', q.subject || '', q.difficulty,
    ...(q.choices || []).slice(0, 4), String.fromCharCode(65 + (q.answer || 0)), q.explanation || '',
  ].map(esc).join(','));
  const csv = '\ufeff' + [header.join(','), ...lines].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `question-bank-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const CATEGORY_LABELS = { GenEd: 'General Education', ProfEd: 'Professional Education', Major: 'Major / Specialization' };

// Pulls text out of a PDF while preserving line breaks (detected via
// vertical position changes between text fragments).
async function extractPdfLines(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let lastY = null;
    let current = '';
    for (const item of content.items) {
      const y = item.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        if (current.trim()) lines.push(current.trim());
        current = item.str;
      } else {
        current += (current ? ' ' : '') + item.str;
      }
      lastY = y;
    }
    if (current.trim()) lines.push(current.trim());
  }
  return lines;
}

// ── Structured exam parser ──────────────────────────────────────────────
//   1. Question stem...
//   A. Choice  B. Choice  C. Choice  D. Choice   (each choice on its own line)
//   Part II: Answer Key and Detailed Explanations
//   41. C. Semantic
//   Rationale: ...
//   Wrong Answer Explanation:
//   A. ...  B. ...  D. ...

function splitQuestionsAndKey(lines) {
  const splitIdx = lines.findIndex((l) => /answer\s*key/i.test(l));
  if (splitIdx === -1) return { questionLines: lines, keyLines: [] };
  return { questionLines: lines.slice(0, splitIdx), keyLines: lines.slice(splitIdx + 1) };
}

function parseQuestionLines(lines) {
  const qRe = /^(\d{1,3})\.\s*(.*)$/;
  const cRe = /^([A-D])\.\s*(.*)$/;
  const questions = [];
  let current = null;
  let field = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^part\s+[ivx]+/i.test(line)) continue;

    const qMatch = line.match(qRe);
    const cMatch = line.match(cRe);

    if (qMatch) {
      if (current) questions.push(current);
      current = { number: Number(qMatch[1]), stem: qMatch[2], choices: {} };
      field = 'stem';
      continue;
    }
    if (cMatch && current) {
      current.choices[cMatch[1]] = cMatch[2];
      field = cMatch[1];
      continue;
    }
    if (current && field) {
      if (field === 'stem') current.stem += ' ' + line;
      else current.choices[field] = (current.choices[field] || '') + ' ' + line;
    }
  }
  if (current) questions.push(current);
  return questions;
}

function parseAnswerKeyLines(lines) {
  const aRe = /^(\d{1,3})\.\s*([A-D])\.\s*(.*)$/;
  const ratRe = /^rationale:\s*(.*)$/i;
  const wrongHeaderRe = /^wrong answer explanation:?\s*(.*)$/i;
  const wrongItemRe = /^([A-D])\.\s*(.*)$/;
  const keys = {};
  let current = null;
  let state = null; // null | 'rationale' | 'wrong' | 'A' | 'B' | 'C' | 'D'

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const aMatch = line.match(aRe);
    if (aMatch) {
      if (current) keys[current.number] = current;
      current = {
        number: Number(aMatch[1]),
        letter: aMatch[2],
        answerText: aMatch[3],
        rationale: '',
        wrongExplanations: {},
      };
      state = null;
      continue;
    }
    if (!current) continue;

    const ratMatch = line.match(ratRe);
    if (ratMatch) {
      current.rationale = ratMatch[1];
      state = 'rationale';
      continue;
    }

    if (line.match(wrongHeaderRe)) {
      state = 'wrong';
      continue;
    }

    const inWrongSection = state === 'wrong' || ['A', 'B', 'C', 'D'].includes(state);
    const wrongItemMatch = inWrongSection ? line.match(wrongItemRe) : null;
    if (wrongItemMatch) {
      const letter = wrongItemMatch[1];
      current.wrongExplanations[letter] = wrongItemMatch[2];
      state = letter;
      continue;
    }

    if (state === 'rationale') {
      current.rationale += ' ' + line;
    } else if (['A', 'B', 'C', 'D'].includes(state)) {
      current.wrongExplanations[state] += ' ' + line;
    }
  }
  if (current) keys[current.number] = current;
  return keys;
}

function mergeExamText(text) {
  const lines = text.split('\n');
  const { questionLines, keyLines } = splitQuestionsAndKey(lines);
  const questions = parseQuestionLines(questionLines);
  const keys = parseAnswerKeyLines(keyLines);

  const valid = [];
  const errors = [];

  questions.forEach((q) => {
    const choices = ['A', 'B', 'C', 'D'].map((l) => (q.choices[l] || '').trim());
    const key = keys[q.number];
    const errs = [];
    if (!q.stem?.trim()) errs.push('missing question text');
    if (choices.some((c) => !c)) errs.push('missing one or more choices A-D');
    if (!key) errs.push('no matching answer key entry found');
    const answerIndex = key ? 'ABCD'.indexOf(key.letter) : -1;
    if (key && answerIndex === -1) errs.push('invalid answer letter in key');

    if (errs.length) {
      errors.push({ number: q.number, preview: (q.stem || '').slice(0, 90), errors: errs });
      return;
    }

    // Correct answer → rationale; wrong answers → that letter's Wrong Answer Explanation.
    const choiceExplanations = ['A', 'B', 'C', 'D'].map((letter, i) => {
      if (i === answerIndex) return (key.rationale || '').trim();
      return (key.wrongExplanations[letter] || '').trim();
    });

    valid.push({
      question: q.stem.trim(),
      choices,
      answer: answerIndex,
      explanation: (key.rationale || '').trim(),
      choice_explanations: choiceExplanations,
    });
  });

  return { valid, errors, keyFound: keyLines.length > 0 };
}

const DIFFICULTY_BADGE = { Easy: 'inst-badge inst-badge-success', Medium: 'inst-badge inst-badge-amber', Hard: 'inst-badge inst-badge-danger' };
const CATEGORY_BADGE   = { GenEd: 'inst-badge inst-badge-blue', ProfEd: 'inst-badge inst-badge-purple', Major: 'inst-badge inst-badge-amber' };

const EMPTY_FORM = {
  question: '', category: 'GenEd', subject: '', difficulty: 'Medium',
  choices: ['', '', '', ''], answer: 0, explanation: '',
  choice_explanations: ['', '', '', ''],
  major: '',
  set_number: 1,
};

export default function QuestionBankPage() {
  const { questions, loading, addQuestion, addQuestions, updateQuestion, removeQuestion, removeQuestions } = useQuestionBank();
  const { user } = useAuthStore();

  const [search, setSearch]       = useState('');
  const [filter, setFilter]       = useState('All');
  const [activeSet, setActiveSet] = useState('All'); // 'All' | 1 | 2 | 3
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [difficultyFilter, setDifficultyFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [pdfExtracting, setPdfExtracting] = useState(false);
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfRawText, setPdfRawText] = useState('');
  const [pdfParsed, setPdfParsed] = useState(null); // { valid, errors, keyFound }
  const [pdfCategory, setPdfCategory] = useState('GenEd');
  const [pdfSubject, setPdfSubject] = useState('');
  const [pdfDifficulty, setPdfDifficulty] = useState('Medium');
  const [pdfMajor, setPdfMajor] = useState('');
  const [pdfSet, setPdfSet] = useState(1);
  const [pdfCopied, setPdfCopied] = useState(false);
  const [showPdfRaw, setShowPdfRaw] = useState(false);
  const pdfRef = useRef();
  const [editItem,  setEditItem]  = useState(null);
  const [form, setForm]           = useState(EMPTY_FORM);
  const [saving, setSaving]       = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [selected, setSelected] = useState(() => new Set());

  // The backend only returns the instructor's own questions.
  const filtered = questions.filter((q) => {
    const matchSearch = q.question.toLowerCase().includes(search.toLowerCase());
    const matchCat    = filter === 'All' || q.category === filter;
    const matchSet    = activeSet === 'All' || (q.set_number || 1) === activeSet;
    const matchSubj   = subjectFilter === 'All' || (q.subject || '') === subjectFilter;
    const matchDiff   = difficultyFilter === 'All' || q.difficulty === difficultyFilter;
    return matchSearch && matchCat && matchSet && matchSubj && matchDiff;
  });

  // Mga subject na ginamit sa bank (para sa Subject filter)
  const subjects = [...new Set(questions.map((q) => q.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const difficultyCount = (d) => questions.filter((q) => q.difficulty === d).length;
  const filtersActive = search || filter !== 'All' || activeSet !== 'All' || subjectFilter !== 'All' || difficultyFilter !== 'All';
  const resetFilters = () => {
    setSearch('');
    setFilter('All');
    setActiveSet('All');
    setSubjectFilter('All');
    setDifficultyFilter('All');
  };

  // Pagination (bumabalik sa page 1 kapag nagbago ang filter)
  useEffect(() => { setPage(1); }, [search, filter, activeSet, subjectFilter, difficultyFilter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  // Every question in the selected category (+ set, kung may napili) — ignores the search box.
  const categoryQuestions = filter === 'All'
    ? []
    : questions.filter((q) => q.category === filter && (activeSet === 'All' || (q.set_number || 1) === activeSet));
  const categoryLabel = activeSet === 'All' ? filter : `${filter} Set ${activeSet}`;

  // Bilang ng questions bawat category at set (para sa overview cards)
  const setCounts = {};
  questions.forEach((q) => {
    const key = `${q.category}-${q.set_number || 1}`;
    setCounts[key] = (setCounts[key] || 0) + 1;
  });
  const countFor = (cat, set) => setCounts[`${cat}-${set}`] || 0;
  const pickSet = (cat, set) => {
    setFilter(cat);
    setActiveSet(set);
  };

  const openAdd = () => {
    setEditItem(null);
    setForm({ ...EMPTY_FORM });
    setShowModal(true);
  };

  const openEdit = (q) => {
    setEditItem(q.id);
    setForm({
      question: q.question, category: q.category, subject: q.subject || '',
      difficulty: q.difficulty, choices: [...q.choices], answer: q.answer,
      explanation: q.explanation || '',
      choice_explanations: q.choice_explanations && q.choice_explanations.length === 4
        ? [...q.choice_explanations]
        : ['', '', '', ''],
      major: q.major || '',
      set_number: q.set_number || 1,
    });
    setShowModal(true);
  };

  const closeModal = () => { setShowModal(false); setForm(EMPTY_FORM); setEditItem(null); };

  const handleChoiceChange = (i, val) => {
    const updated = [...form.choices]; updated[i] = val;
    setForm((p) => ({ ...p, choices: updated }));
  };

  const handleChoiceExplanationChange = (i, val) => {
    const updated = [...form.choice_explanations]; updated[i] = val;
    setForm((p) => ({ ...p, choice_explanations: updated }));
  };

  const handleSave = async () => {
    if (!form.question.trim()) return showAlert('Question text is required.', 'warning');
    if (form.choices.some((c) => !c.trim())) return showAlert('All 4 choices are required.', 'warning');
    if (form.category === 'Major' && !form.major) return showAlert('Select a major for this question.', 'warning');
    setSaving(true);

    const payload = {
      ...form,
      subject: form.subject.trim() || (form.category === 'Major' ? form.major : form.category),
      major: form.category === 'Major' ? form.major : null,
    };
    // Backend infers the department from the major
    delete payload.department;

    try {
      if (editItem) {
        await updateQuestion(editItem, payload);
      } else {
        await addQuestion(payload);
      }
      closeModal();
    } catch (err) {
      showAlert(apiError(err, 'Failed to save question.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!(await askConfirm('Delete this question? It will also be removed from any exam that includes it.', {
      confirmText: 'Delete',
      danger: true,
    }))) return;
    try {
      await removeQuestion(id);
    } catch (err) {
      showAlert(apiError(err, 'Failed to delete question.'));
    }
  };

  // ---------- Multi-select + bulk delete ----------
  const selectedIds = questions.filter((q) => selected.has(q.id)).map((q) => q.id);
  const shownIds = filtered.map((q) => q.id);
  const allShown = shownIds.length > 0 && shownIds.every((id) => selected.has(id));

  const toggleOne = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleAllShown = () => setSelected((prev) => {
    const next = new Set(prev);
    shownIds.forEach((id) => (allShown ? next.delete(id) : next.add(id)));
    return next;
  });

  const runBulkDelete = async (ids, message) => {
    if (!ids.length) return;
    if (!(await askConfirm(message, { confirmText: 'Delete', danger: true }))) return;
    setDeletingAll(true);
    try {
      await removeQuestions(ids);
      setSelected(new Set());
    } catch (err) {
      showAlert(apiError(err, 'Failed to delete questions.'));
    } finally {
      setDeletingAll(false);
    }
  };

  const handleDeleteSelected = () => runBulkDelete(
    selectedIds,
    `Delete ${selectedIds.length} selected question(s)?\n\n` +
    `They will also be removed from any exam that includes them. This cannot be undone.`
  );

  const handleDeleteAllInCategory = () => {
    if (filter === 'All' || categoryQuestions.length === 0) return;
    const count = categoryQuestions.length;
    return runBulkDelete(
      categoryQuestions.map((q) => q.id),
      `Delete ALL ${count} ${categoryLabel} question${count === 1 ? '' : 's'}?\n\n` +
      `They will also be removed from any exam that includes them. This cannot be undone.`
    );
  };

  // ---------- PDF import flow ----------

  const closeImport = () => {
    setShowImport(false);
    setPdfParsed(null);
    setPdfRawText('');
    setPdfFileName('');
    setPdfCopied(false);
    setShowPdfRaw(false);
    if (pdfRef.current) pdfRef.current.value = '';
  };

  const handlePdfSelect = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setPdfFileName(file.name);
    setPdfExtracting(true);
    setPdfParsed(null);
    setPdfRawText('');
    setPdfCopied(false);
    setShowPdfRaw(false);
    try {
      const lines = await extractPdfLines(file);
      const result = mergeExamText(lines.join('\n'));
      setPdfParsed(result);
      setPdfRawText(lines.join('\n'));
      if (result.valid.length === 0) setShowPdfRaw(true);
    } catch (err) {
      console.error(err);
      showAlert('Failed to read this PDF. It may be corrupted, password-protected, or a scanned image without selectable text.');
    }
    setPdfExtracting(false);
  };

  const handleCopyPdfText = async () => {
    try {
      await navigator.clipboard.writeText(pdfRawText);
      setPdfCopied(true);
      setTimeout(() => setPdfCopied(false), 2000);
    } catch (err) {
      console.error(err);
      showAlert('Could not copy automatically — please select the text and copy it manually.', 'info');
    }
  };

  const handleConfirmPdfImport = async () => {
    if (!pdfParsed?.valid.length) return;
    if (pdfCategory === 'Major' && !pdfMajor) return showAlert('Select a major for these questions.', 'warning');
    try {
      await addQuestions(pdfParsed.valid.map((q) => ({
        ...q,
        category: pdfCategory,
        subject: pdfSubject.trim() || (pdfCategory === 'Major' ? pdfMajor : pdfCategory),
        difficulty: pdfDifficulty,
        major: pdfCategory === 'Major' ? pdfMajor : null,
        set_number: pdfSet,
      })));
      closeImport();
    } catch (err) {
      showAlert(apiError(err, 'Failed to import questions.'));
    }
  };

  if (loading) {
    return <PageLoader area="inst" title="Question Bank" label="Loading question bank…" stats={4} rows={6} />;
  }

  return (
    <>
      <div className="inst-topbar">
        <div className="inst-topbar-left">
          <h1>Question Bank</h1>
          <p>{questions.length} questions total — add manually or import from PDF. Major questions are tagged to one {user?.department || ''} major.</p>
        </div>
        <div className="inst-topbar-right">
          <button className="inst-btn inst-btn-secondary inst-btn-sm" onClick={() => setShowImport(true)}>
            <Upload size={13} /> Import from PDF
          </button>
          <button
            className="inst-btn inst-btn-secondary inst-btn-sm"
            onClick={() => downloadQuestionsCsv(filtered)}
            disabled={filtered.length === 0}
            title="Download the questions shown below as a CSV file"
          >
            <Download size={13} /> Export
          </button>
          <button className="inst-btn inst-btn-primary inst-btn-sm" onClick={openAdd}>
            <Plus size={13} /> Add Question
          </button>
        </div>
      </div>

      <div className="inst-content">
        {/* ── Question counts ── */}
        <div className="inst-stats-grid qb-stats-grid">
          {[
            { label: 'Total Questions', value: questions.length, sub: 'In your question bank', icon: BookOpen, color: 'blue', diff: 'All' },
            { label: 'Easy', value: difficultyCount('Easy'), sub: 'Difficulty', icon: Gauge, color: 'green', diff: 'Easy' },
            { label: 'Medium', value: difficultyCount('Medium'), sub: 'Difficulty', icon: Layers, color: 'amber', diff: 'Medium' },
            { label: 'Hard', value: difficultyCount('Hard'), sub: 'Difficulty', icon: AlertCircle, color: 'purple', diff: 'Hard' },
          ].map(({ label, value, sub, icon: Icon, color, diff }) => (
            <button
              type="button"
              key={label}
              className={`inst-stat-card qb-stat-btn ${difficultyFilter === diff && diff !== 'All' ? 'active' : ''}`}
              onClick={() => setDifficultyFilter(diff === difficultyFilter ? 'All' : diff)}
              title={diff === 'All' ? 'Show all difficulties' : `Show ${diff} questions only`}
            >
              <div className="inst-stat-header">
                <span className="inst-stat-label">{label}</span>
                <div className={`inst-stat-icon ${color}`}><Icon size={16} /></div>
              </div>
              <div className="inst-stat-value">{value}</div>
              <div className="inst-stat-sub">{sub}</div>
            </button>
          ))}
        </div>

        {/* ── Sets overview: bawat category ay may Set 1, 2, 3 (max 180 bawat isa) ── */}
        <div className="qb-sets-grid">
          {['GenEd', 'ProfEd', 'Major'].map((cat) => {
            const total = SETS.reduce((sum, n) => sum + countFor(cat, n), 0);
            return (
              <div className="inst-card qb-set-card" key={cat}>
                <div className="qb-set-card-head">
                  <h3>{CATEGORY_LABELS[cat]}</h3>
                  <span className="inst-badge inst-badge-blue">{total} question{total === 1 ? '' : 's'}</span>
                </div>
                <div className="qb-set-row">
                  {SETS.map((n) => {
                    const count = countFor(cat, n);
                    const active = filter === cat && activeSet === n;
                    const pct = Math.min(100, Math.round((count / MAX_PER_SET) * 100));
                    return (
                      <button
                        type="button"
                        key={n}
                        className={`qb-set-cell ${active ? 'active' : ''} ${count >= MAX_PER_SET ? 'full' : ''}`}
                        onClick={() => pickSet(cat, n)}
                        title={`Show ${cat} Set ${n}`}
                      >
                        <span className="qb-set-name">Set {n}</span>
                        <span className="qb-set-count">{count}<small> / {MAX_PER_SET}</small></span>
                        <span className="qb-set-bar"><span style={{ width: `${pct}%` }} /></span>
                      </button>
                    );
                  })}
                </div>
                {cat === 'Major' && (
                  <p className="qb-set-note">Major limit is {MAX_PER_SET} per set for each major.</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="inst-card">
          <div className="inst-card-header">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {CATEGORIES.map((cat) => (
                <button key={cat} className={`inst-btn inst-btn-sm ${filter === cat ? 'inst-btn-primary' : 'inst-btn-secondary'}`} onClick={() => setFilter(cat)}>{cat}</button>
              ))}
              <select
                className="inst-form-select qb-set-select"
                value={activeSet}
                onChange={(e) => setActiveSet(e.target.value === 'All' ? 'All' : Number(e.target.value))}
                aria-label="Filter by set"
              >
                <option value="All">All sets</option>
                {SETS.map((n) => <option key={n} value={n}>Set {n}</option>)}
              </select>
              <select
                className="inst-form-select qb-set-select"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                aria-label="Filter by subject"
              >
                <option value="All">All subjects</option>
                {subjects.map((subj) => <option key={subj} value={subj}>{subj}</option>)}
              </select>
              <select
                className="inst-form-select qb-set-select"
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value)}
                aria-label="Filter by difficulty"
              >
                <option value="All">All difficulty</option>
                {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              {filtersActive && (
                <button className="inst-btn inst-btn-secondary inst-btn-sm" onClick={resetFilters} title="Clear all filters">
                  <RotateCcw size={13} /> Reset
                </button>
              )}
              {selectedIds.length > 0 && (
                <>
                  <button
                    className="inst-btn inst-btn-secondary inst-btn-sm"
                    onClick={handleDeleteSelected}
                    disabled={deletingAll}
                    style={{ color: 'var(--inst-danger)', borderColor: 'var(--inst-danger)' }}
                  >
                    <Trash2 size={13} /> {deletingAll ? 'Deleting...' : `Delete selected (${selectedIds.length})`}
                  </button>
                  <button className="inst-btn inst-btn-secondary inst-btn-sm" onClick={() => setSelected(new Set())}>
                    Clear
                  </button>
                </>
              )}
              {filter !== 'All' && categoryQuestions.length > 0 && (
                <button
                  className="inst-btn inst-btn-secondary inst-btn-sm"
                  onClick={handleDeleteAllInCategory}
                  disabled={deletingAll}
                  style={{ color: 'var(--inst-danger)', borderColor: 'var(--inst-danger)' }}
                >
                  <Trash2 size={13} /> {deletingAll ? 'Deleting...' : `Delete all ${categoryLabel} (${categoryQuestions.length})`}
                </button>
              )}
            </div>
            <div className="inst-search">
              <Search size={15} />
              <input placeholder="Search questions..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={BookOpen} title={filtersActive ? 'No matching questions' : 'No questions yet'}>
              {filtersActive ? 'Try a different search term or filter.' : 'Add a question or import a PDF to start building your bank.'}
            </EmptyState>
          ) : (
            <div className="table-scroll">
            <table className="inst-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" checked={allShown} onChange={toggleAllShown} title="Select all shown" />
                  </th>
                  <th style={{ width: 44 }}>#</th>
                  <th className="col-text" style={{ width: '40%' }}>Question</th>
                  <th>Category</th>
                  <th>Set</th>
                  <th>Subject</th>
                  <th>Difficulty</th>
                  <th>Explanation</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((q, idx) => (
                  <tr key={q.id}>
                    <td>
                      <input type="checkbox" checked={selected.has(q.id)} onChange={() => toggleOne(q.id)} />
                    </td>
                    <td style={{ fontSize: 12.5, color: 'var(--inst-text-muted)', fontWeight: 600 }}>{pageStart + idx + 1}</td>
                    <td style={{ fontWeight: 500, fontSize: 13 }}>{q.question}</td>
                    <td>
                      <span className={CATEGORY_BADGE[q.category]}>
                        {q.category === 'Major' ? `Major (${q.major || 'Untagged'})` : q.category}
                      </span>
                    </td>
                    <td><span className="inst-badge inst-badge-neutral">Set {q.set_number || 1}</span></td>
                    <td style={{ fontSize: 12.5, color: 'var(--inst-text-sub)' }}>{q.subject || '—'}</td>
                    <td><span className={DIFFICULTY_BADGE[q.difficulty]}>{q.difficulty}</span></td>
                    <td>
                      {q.explanation
                        ? <span className="inst-badge inst-badge-success"><CheckCircle size={11} /> Yes</span>
                        : <span className="inst-badge inst-badge-neutral">No</span>}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="inst-btn-icon" onClick={() => openEdit(q)} aria-label="Edit question" title="Edit"><Edit2 size={13} /></button>
                        <button className="inst-btn-icon danger" onClick={() => handleDelete(q.id)} aria-label="Delete question" title="Delete"><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}

          <div className="inst-save-bar qb-pager-bar">
            <p>
              {filtered.length === 0
                ? `Showing 0 of ${questions.length} questions`
                : `Showing ${pageStart + 1}–${pageStart + pageRows.length} of ${filtered.length} questions`}
              {filtered.length !== questions.length && ` (filtered from ${questions.length})`}
            </p>
            {pageCount > 1 && (
              <div className="qb-pager" role="navigation" aria-label="Question pages">
                <button className="inst-btn-icon" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} aria-label="Previous page">
                  <ChevronLeft size={14} />
                </button>
                <span className="qb-pager-label">Page {currentPage} of {pageCount}</span>
                <button className="inst-btn-icon" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount} aria-label="Next page">
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="inst-modal-backdrop" onClick={closeModal}>
          <div className="inst-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <div className="inst-modal-header">
              <h3>{editItem ? 'Edit Question' : 'Add New Question'}</h3>
              <button className="inst-btn-icon" onClick={closeModal}><X size={16} /></button>
            </div>
            <div className="inst-modal-body">
              <div className="inst-form-group">
                <label className="inst-form-label">Question Text</label>
                <textarea className="inst-form-textarea" placeholder="Enter question here..." value={form.question} onChange={(e) => setForm((p) => ({ ...p, question: e.target.value }))} />
              </div>
              <div className="inst-three-col">
                <div className="inst-form-group">
                  <label className="inst-form-label">Category</label>
                  <select className="inst-form-select" value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}>
                    <option value="GenEd">GenEd</option>
                    <option value="ProfEd">ProfEd</option>
                    <option value="Major">Major</option>
                  </select>
                </div>
                <div className="inst-form-group">
                  <label className="inst-form-label">Subject <span className="inst-form-label-sub">· optional</span></label>
                  <input className="inst-form-input" placeholder={form.category === 'Major' ? (form.major || 'Defaults to the major') : 'Mathematics, Science, English...'} value={form.subject} onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))} />
                </div>
                <div className="inst-form-group">
                  <label className="inst-form-label">Difficulty</label>
                  <select className="inst-form-select" value={form.difficulty} onChange={(e) => setForm((p) => ({ ...p, difficulty: e.target.value }))}>
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>
              </div>

              <div className="inst-form-group">
                <label className="inst-form-label">
                  Set <span className="inst-form-label-sub">· {MAX_PER_SET} questions max per set</span>
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {SETS.map((n) => {
                    const used = countFor(form.category, n);
                    return (
                      <button
                        key={n}
                        type="button"
                        className={`inst-btn inst-btn-sm ${form.set_number === n ? 'inst-btn-primary' : 'inst-btn-secondary'}`}
                        onClick={() => setForm((p) => ({ ...p, set_number: n }))}
                      >
                        Set {n} <span style={{ opacity: 0.75, fontWeight: 500 }}>({used}/{MAX_PER_SET})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {form.category === 'Major' && (
                <MajorField
                  department={user?.department}
                  label="Major"
                  value={form.major}
                  onChange={(m) => setForm((p) => ({ ...p, major: m }))}
                />
              )}

              <div className="inst-form-group">
                <label className="inst-form-label">
                  Answer Choices <span className="inst-form-label-sub">· Select correct answer, explain each</span>
                </label>
                {form.choices.map((choice, i) => (
                  <div key={i} style={{ marginBottom: 10, padding: 10, border: '1px solid var(--inst-border)', borderRadius: 'var(--inst-radius)' }}>
                    <div className="choice-row" style={{ marginBottom: 6 }}>
                      <input type="radio" name="correct-answer" checked={form.answer === i} onChange={() => setForm((p) => ({ ...p, answer: i }))} />
                      <input type="text" placeholder={`Choice ${String.fromCharCode(65 + i)}`} value={choice} onChange={(e) => handleChoiceChange(i, e.target.value)} />
                      {form.answer === i && <span className="choice-correct-label">✓ Correct</span>}
                    </div>
                    <textarea
                      className="inst-form-textarea"
                      placeholder={form.answer === i
                        ? `Why is "${choice || 'this'}" the correct answer?`
                        : `Why is "${choice || 'this'}" incorrect?`}
                      value={form.choice_explanations[i]}
                      onChange={(e) => handleChoiceExplanationChange(i, e.target.value)}
                      style={{ minHeight: 50, fontSize: 12.5 }}
                    />
                  </div>
                ))}
              </div>

              <div className="inst-form-group" style={{ marginBottom: 0 }}>
                <label className="inst-form-label">Explanation / Rationale <span className="inst-form-label-sub">· Shown after exam</span></label>
                <textarea className="inst-form-textarea" placeholder="Explain why the correct answer is right..." value={form.explanation} onChange={(e) => setForm((p) => ({ ...p, explanation: e.target.value }))} style={{ minHeight: 80 }} />
              </div>
            </div>
            <div className="inst-modal-footer">
              <button className="inst-btn inst-btn-secondary inst-btn-sm" onClick={closeModal}>Cancel</button>
              <button className="inst-btn inst-btn-primary inst-btn-sm" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : editItem ? 'Update' : 'Add Question'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Import Modal */}
      {showImport && (
        <div className="inst-modal-backdrop" onClick={closeImport}>
          <div className="inst-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="inst-modal-header">
              <h3>Import Questions from PDF</h3>
              <button className="inst-btn-icon" onClick={closeImport}><X size={16} /></button>
            </div>
            <div className="inst-modal-body">
              <div style={{ padding: '10px 14px', background: 'var(--inst-amber-soft, #fff7ed)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 8, fontSize: 12, color: 'var(--inst-text-sub)', marginBottom: 16, lineHeight: 1.5 }}>
                ⚠️ Works best for reviewers formatted as: numbered questions with A–D choices, followed by an answer key section (e.g. "1. B. Progressivism" + "Rationale: ..." + optional "Wrong Answer Explanation:" per choice). Always check the preview below before importing.
              </div>

              <div
                onClick={() => pdfRef.current.click()}
                style={{ border: '2px dashed var(--inst-border-dark)', borderRadius: 'var(--inst-radius-lg)', padding: '32px 24px', textAlign: 'center', cursor: 'pointer', background: 'var(--inst-bg)', marginBottom: 16 }}
              >
                <FileText size={32} style={{ color: 'var(--inst-text-muted)', marginBottom: 10 }} />
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--inst-text)', margin: '0 0 4px' }}>
                  {pdfFileName || 'Click to upload a PDF'}
                </p>
                <p style={{ fontSize: 12, color: 'var(--inst-text-muted)', margin: 0 }}>
                  Text-based PDFs only (not scanned images)
                </p>
                <input ref={pdfRef} type="file" accept=".pdf" style={{ display: 'none' }} onChange={handlePdfSelect} />
              </div>

              {pdfExtracting && (
                <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--inst-text-muted)', fontSize: 13 }}>
                  Reading and parsing PDF...
                </div>
              )}

              {pdfParsed && !pdfExtracting && (
                <div>
                  <div style={{ display: 'flex', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
                    <span className="inst-badge inst-badge-success"><CheckCircle size={11} /> {pdfParsed.valid.length} detected</span>
                    {pdfParsed.errors.length > 0 && (
                      <span className="inst-badge inst-badge-danger"><AlertCircle size={11} /> {pdfParsed.errors.length} need review</span>
                    )}
                    {!pdfParsed.keyFound && (
                      <span className="inst-badge inst-badge-danger"><AlertCircle size={11} /> No "Answer Key" section found</span>
                    )}
                  </div>

                  {pdfParsed.valid.length > 0 && (
                    <div className="inst-three-col" style={{ marginBottom: 16 }}>
                      <div className="inst-form-group" style={{ marginBottom: 0 }}>
                        <label className="inst-form-label">Category <span className="inst-form-label-sub">· applied to all</span></label>
                        <select className="inst-form-select" value={pdfCategory} onChange={(e) => setPdfCategory(e.target.value)}>
                          <option value="GenEd">GenEd</option>
                          <option value="ProfEd">ProfEd</option>
                          <option value="Major">Major</option>
                        </select>
                      </div>
                      <div className="inst-form-group" style={{ marginBottom: 0 }}>
                        <label className="inst-form-label">Subject <span className="inst-form-label-sub">· optional</span></label>
                        <input className="inst-form-input" placeholder="e.g. Professional Education" value={pdfSubject} onChange={(e) => setPdfSubject(e.target.value)} />
                      </div>
                      <div className="inst-form-group" style={{ marginBottom: 0 }}>
                        <label className="inst-form-label">Difficulty</label>
                        <select className="inst-form-select" value={pdfDifficulty} onChange={(e) => setPdfDifficulty(e.target.value)}>
                          <option value="Easy">Easy</option>
                          <option value="Medium">Medium</option>
                          <option value="Hard">Hard</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {pdfParsed.valid.length > 0 && (
                    <div className="inst-form-group" style={{ marginBottom: 16 }}>
                      <label className="inst-form-label">
                        Set <span className="inst-form-label-sub">· applied to all · {MAX_PER_SET} max per set</span>
                      </label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {SETS.map((n) => {
                          const used = countFor(pdfCategory, n);
                          return (
                            <button
                              key={n}
                              type="button"
                              className={`inst-btn inst-btn-sm ${pdfSet === n ? 'inst-btn-primary' : 'inst-btn-secondary'}`}
                              onClick={() => setPdfSet(n)}
                            >
                              Set {n} <span style={{ opacity: 0.75, fontWeight: 500 }}>({used}/{MAX_PER_SET})</span>
                            </button>
                          );
                        })}
                      </div>
                      {pdfCategory !== 'Major' && countFor(pdfCategory, pdfSet) + pdfParsed.valid.length > MAX_PER_SET && (
                        <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--inst-danger)' }}>
                          {pdfCategory} Set {pdfSet} has room for only {Math.max(0, MAX_PER_SET - countFor(pdfCategory, pdfSet))} more question(s).
                        </p>
                      )}
                    </div>
                  )}

                  {pdfParsed.valid.length > 0 && pdfCategory === 'Major' && (
                    <div style={{ marginBottom: 16 }}>
                      <MajorField
                        department={user?.department}
                        label="Major"
                        value={pdfMajor}
                        onChange={setPdfMajor}
                      />
                    </div>
                  )}

                  {pdfParsed.valid.length > 0 && (
                    <div style={{ border: '1px solid var(--inst-border)', borderRadius: 'var(--inst-radius)', overflow: 'hidden', maxHeight: 260, overflowY: 'auto', marginBottom: 12 }}>
                      {pdfParsed.valid.slice(0, 25).map((q, i) => (
                        <div key={i} style={{ padding: '10px 16px', borderBottom: '1px solid var(--inst-border)', fontSize: 12.5 }}>
                          <div style={{ fontWeight: 600, color: 'var(--inst-text)', marginBottom: 6 }}>{i + 1}. {q.question}</div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 6 }}>
                            {q.choices.map((c, ci) => (
                              <div key={ci}>
                                <span style={{ color: ci === q.answer ? 'var(--inst-accent, #16a34a)' : 'var(--inst-text-sub)', fontWeight: ci === q.answer ? 700 : 400 }}>
                                  {String.fromCharCode(65 + ci)}. {c} {ci === q.answer ? '✓' : ''}
                                </span>
                                {q.choice_explanations?.[ci] && (
                                  <div style={{ fontSize: 11, color: 'var(--inst-text-muted)', fontStyle: 'italic', marginLeft: 18 }}>
                                    {q.choice_explanations[ci]}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                      {pdfParsed.valid.length > 25 && (
                        <div style={{ padding: '8px 16px', fontSize: 12, color: 'var(--inst-text-muted)' }}>
                          + {pdfParsed.valid.length - 25} more not shown
                        </div>
                      )}
                    </div>
                  )}

                  {pdfParsed.errors.length > 0 && (
                    <div style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--inst-danger)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>
                        Skipped — need manual entry
                      </div>
                      <div style={{ border: '1px solid var(--inst-border)', borderRadius: 'var(--inst-radius)', overflow: 'hidden', maxHeight: 160, overflowY: 'auto' }}>
                        {pdfParsed.errors.map((e, i) => (
                          <div key={i} style={{ padding: '8px 16px', borderBottom: '1px solid var(--inst-border)', fontSize: 12 }}>
                            <strong>Item {e.number}:</strong> {e.preview}… — {e.errors.join('; ')}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    className="inst-btn inst-btn-secondary inst-btn-sm"
                    onClick={() => setShowPdfRaw((v) => !v)}
                    style={{ marginBottom: showPdfRaw ? 10 : 0 }}
                  >
                    {showPdfRaw ? 'Hide' : 'Show'} raw extracted text
                  </button>

                  {showPdfRaw && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                        <button className="inst-btn inst-btn-secondary inst-btn-sm" onClick={handleCopyPdfText}>
                          {pdfCopied ? <><ClipboardCheck size={13} /> Copied</> : <><Copy size={13} /> Copy all</>}
                        </button>
                      </div>
                      <textarea
                        readOnly
                        value={pdfRawText}
                        style={{
                          width: '100%', boxSizing: 'border-box', minHeight: 200, maxHeight: 300,
                          padding: 12, borderRadius: 'var(--inst-radius)', border: '1px solid var(--inst-border)',
                          fontSize: 12, fontFamily: 'ui-monospace, monospace', color: 'var(--inst-text)',
                          background: 'var(--inst-bg)', resize: 'vertical', lineHeight: 1.6,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="inst-modal-footer">
              <button className="inst-btn inst-btn-secondary inst-btn-sm" onClick={closeImport}>Cancel</button>
              {pdfParsed?.valid.length > 0 && (
                <button className="inst-btn inst-btn-primary inst-btn-sm" onClick={handleConfirmPdfImport}>
                  <CheckCircle size={13} /> Import {pdfParsed.valid.length} Questions
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}