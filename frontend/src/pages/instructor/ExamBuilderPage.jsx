// src/pages/instructor/ExamBuilderPage.jsx
import { useState, useEffect } from 'react';
import { ClipboardList, Plus, Trash2, X, Clock, BookOpen, Save, User, Check, ChevronLeft, ChevronRight, Send } from 'lucide-react';
import { examApi } from '../../api/examApi';
import useAuthStore from '../../auth/useAuthStore';
import MajorField from '../../components/MajorField';
import apiError from '../../utils/apiError';
import { showAlert, askConfirm } from '../../utils/alerts';
import { PageLoader } from '../../components/ui/Feedback';

// LET-based default durations
const CATEGORY_DEFAULTS = {
  GenEd:  120,
  ProfEd: 180,
  Major:  180,
};

const CATEGORIES = ['GenEd', 'ProfEd', 'Major'];
const MAX_QUESTIONS_PER_EXAM = 180;

const STATUS_BADGE = {
  active:    'inst-badge inst-badge-success',
  draft:     'inst-badge inst-badge-neutral',
  completed: 'inst-badge inst-badge-blue',
};

const CATEGORY_BADGE = {
  GenEd:  'inst-badge inst-badge-blue',
  ProfEd: 'inst-badge inst-badge-purple',
  Major:  'inst-badge inst-badge-amber',
};

const DIFFICULTY_BADGE = {
  Easy:   'inst-badge inst-badge-success',
  Medium: 'inst-badge inst-badge-amber',
  Hard:   'inst-badge inst-badge-danger',
};

const EMPTY_FORM = {
  name: '', description: '', category: 'GenEd', duration: 120, selectedQuestions: [], status: 'draft', major: '',
  set_number: 1,
  // Exam Settings (per exam). Default = global Exam Config (pinupunan sa openAdd).
  shuffle_questions: true, shuffle_options: false, show_results: true, allow_review: false,
};

const STEPS = ['Exam Details', 'Select Questions', 'Review & Publish'];

const SETTING_ROWS = [
  { key: 'shuffle_questions', label: 'Shuffle Questions', hint: 'Random question order per student' },
  { key: 'shuffle_options',   label: 'Shuffle Options',   hint: 'Random A–D order per question' },
  { key: 'show_results',      label: 'Show Results Immediately', hint: 'Open the score page right after submitting' },
  { key: 'allow_review',      label: 'Allow Review',      hint: 'Show answer explanations on the results page' },
];

// Bawat category ay may Set 1, 2, 3. Antas-antas ang unlock: kailangan munang
// matapos ang Set 1 ng LAHAT ng category bago mag-unlock ang Set 2 (at ang
// Set 2 ng lahat bago ang Set 3). Malaya ang pagpili ng category.
const SETS = [1, 2, 3];

function mapExamFromApi(e) {
  return {
    id: e.id,
    name: e.title,
    description: e.description || '',
    settings: e.settings || {},
    category: e.category,
    set_number: e.set_number || 1,
    major: e.major,
    department: e.department,
    duration: e.duration_minutes,
    questions: e.questions.map((q) => q.id),
    status: e.status,
    createdBy: e.createdBy || 'Unknown',
    created: new Date(e.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  };
}

function mapQuestionFromApi(q) {
  return {
    id: q.id,
    question: q.question,
    category: q.category,
    set_number: q.set_number || 1,
    difficulty: q.difficulty,
    major: q.major, // Major lang: 'Mathematics', 'Automotive Technology', ... | null
    createdBy: q.createdBy || 'Unknown', // instructor na nag-upload ng question
  };
}

const categoryLabel = (category, major) =>
  category === 'Major' && major ? `Major (${major})` : category;

export default function ExamBuilderPage() {
  const { user } = useAuthStore();
  const [exams, setExams]               = useState([]);
  const [questionPool, setQuestionPool] = useState([]);
  const [fetching, setFetching]         = useState(true);
  const [showModal, setShowModal]       = useState(false);
  const [editItem, setEditItem]         = useState(null);
  const [form, setForm]                 = useState(EMPTY_FORM);
  const [saving, setSaving]             = useState(false);
  const [savingAs, setSavingAs]         = useState(null); // 'draft' | 'active'
  const [step, setStep]                 = useState(1);
  const [difficultyFilter, setDifficultyFilter] = useState('All');
  const [globalConfig, setGlobalConfig] = useState(null);

  useEffect(() => {
    async function loadData() {
      try {
        const [examsData, questionsData, config] = await Promise.all([
          examApi.getExams(),
          examApi.getQuestions(),
          examApi.getExamConfig().catch(() => null),
        ]);
        setGlobalConfig(config);
        setExams(examsData.map(mapExamFromApi));
        setQuestionPool(questionsData.map(mapQuestionFromApi));
      } catch (err) {
        console.error('Failed to load exam builder data:', err);
      } finally {
        setFetching(false);
      }
    }
    loadData();
  }, []);

  const openAdd = () => {
    setEditItem(null);
    setForm({
      ...EMPTY_FORM,
      shuffle_questions: globalConfig?.shuffleQuestions ?? EMPTY_FORM.shuffle_questions,
      show_results: globalConfig?.showResults ?? EMPTY_FORM.show_results,
      allow_review: globalConfig?.allowReview ?? EMPTY_FORM.allow_review,
    });
    setStep(1);
    setDifficultyFilter('All');
    setShowModal(true);
  };

  const openEdit = (exam) => {
    setEditItem(exam.id);
    setForm({
      name: exam.name,
      description: exam.description || '',
      shuffle_questions: !!exam.settings.shuffle_questions,
      shuffle_options: !!exam.settings.shuffle_options,
      show_results: exam.settings.show_results ?? true,
      allow_review: !!exam.settings.allow_review,
      category: exam.category,
      duration: exam.duration,
      selectedQuestions: [...exam.questions],
      status: exam.status,
      major: exam.major || '',
      set_number: exam.set_number || 1,
    });
    setStep(1);
    setDifficultyFilter('All');
    setShowModal(true);
  };

  const closeModal = () => { setShowModal(false); setForm(EMPTY_FORM); setEditItem(null); setStep(1); };

  // Ang category tabs sa question picker ang nagtatakda ng category ng exam.
  const handleCategoryChange = async (cat) => {
    if (cat === form.category) return;
    if (form.selectedQuestions.length > 0 &&
        !(await askConfirm(`Switching to ${cat} will clear your ${form.selectedQuestions.length} selected question(s). Continue?`, {
          confirmText: 'Yes, switch',
        }))) return;
    setForm((p) => ({ ...p, category: cat, duration: CATEGORY_DEFAULTS[cat], selectedQuestions: [] }));
  };

  const handleSetChange = async (setNumber) => {
    if (setNumber === form.set_number) return;
    if (form.selectedQuestions.length > 0 &&
        !(await askConfirm(`Switching to Set ${setNumber} will clear your ${form.selectedQuestions.length} selected question(s). Continue?`, {
          confirmText: 'Yes, switch',
        }))) return;
    setForm((p) => ({ ...p, set_number: setNumber, selectedQuestions: [] }));
  };

  const handleMajorChange = async (major) => {
    if (major === form.major) return;
    if (form.selectedQuestions.length > 0 &&
        !(await askConfirm('Changing the major will clear your selected questions. Continue?', {
          confirmText: 'Yes, change',
        }))) return;
    setForm((p) => ({ ...p, major, selectedQuestions: [] }));
  };

  const toggleQuestion = (id) => {
    const isSelected = form.selectedQuestions.includes(id);
    if (!isSelected && form.selectedQuestions.length >= MAX_QUESTIONS_PER_EXAM) {
      // Nasa labas ng setState updater ang alert para hindi ito maulit
      showAlert(`You can only select up to ${MAX_QUESTIONS_PER_EXAM} questions per exam.`, 'warning');
      return;
    }
    setForm((p) => {
      const selected = p.selectedQuestions.includes(id);
      return {
        ...p,
        selectedQuestions: selected
          ? p.selectedQuestions.filter((q) => q !== id)
          : [...p.selectedQuestions, id],
      };
    });
  };

  // Tanging questions ng napiling category. Major: tugma sa napiling major
  // (kasama ang lumang Major questions na wala pang major tag).
  const filteredPool = questionPool.filter((q) => {
    if (q.category !== form.category) return false;
    if ((q.set_number || 1) !== form.set_number) return false;
    if (difficultyFilter !== 'All' && q.difficulty !== difficultyFilter) return false;
    if (q.category !== 'Major') return true;
    if (!form.major) return false;
    return !q.major || q.major === form.major;
  });

  const selectAllShown = () => {
    const merged = [...form.selectedQuestions];
    let capped = false;
    for (const q of filteredPool) {
      if (merged.includes(q.id)) continue;
      if (merged.length >= MAX_QUESTIONS_PER_EXAM) { capped = true; break; }
      merged.push(q.id);
    }
    // Nasa labas ng setState updater ang alert para hindi ito maulit
    if (capped) showAlert(`Only the first ${MAX_QUESTIONS_PER_EXAM} questions were selected (the maximum per exam).`, 'info');
    setForm((p) => ({ ...p, selectedQuestions: merged }));
  };

  const clearSelection = () => setForm((p) => ({ ...p, selectedQuestions: [] }));

  // id → pagkakasunod-sunod ng pagpili (1, 2, 3...)
  const selectedOrder = new Map(form.selectedQuestions.map((id, i) => [id, i + 1]));
  const selectedCount = form.selectedQuestions.length;
  // 1 point bawat question (Question.points = 1)
  const totalPoints = selectedCount;

  // Validation bago lumipat ng hakbang
  const stepError = (n) => {
    if (n >= 2) {
      if (!form.name.trim()) return 'Exam title is required.';
      if (!form.duration || form.duration < 1) return 'Enter a time limit in minutes.';
      if (form.category === 'Major' && !form.major) return 'Select a major for this exam.';
    }
    if (n >= 3 && selectedCount === 0) return 'Select at least one question.';
    return null;
  };
  const goToStep = (n) => {
    if (n <= step) { setStep(n); return; }
    const err = stepError(n);
    if (err) { showAlert(err, 'warning'); return; }
    setStep(n);
  };

  const handleSave = async (status = form.status) => {
    if (!form.name.trim()) return showAlert('Exam title is required.', 'warning');
    if (form.category === 'Major' && !form.major) return showAlert('Select a major for this exam.', 'warning');
    if (selectedCount === 0) return showAlert('Select at least one question.', 'warning');
    if (selectedCount > MAX_QUESTIONS_PER_EXAM) {
      return showAlert(`This exam has ${selectedCount} questions — the maximum is ${MAX_QUESTIONS_PER_EXAM}.`, 'warning');
    }

    setSaving(true);
    setSavingAs(status);
    try {
      const payload = {
        title: form.name.trim(),
        description: form.description.trim(),
        shuffle_questions: !!form.shuffle_questions,
        shuffle_options: !!form.shuffle_options,
        show_results: !!form.show_results,
        allow_review: !!form.allow_review,
        category: form.category,
        set_number: form.set_number,
        duration_minutes: form.duration,
        status,
        question_ids: form.selectedQuestions,
        major: form.category === 'Major' ? form.major : null,
      };

      if (editItem) {
        const updated = await examApi.updateExam(editItem, payload);
        setExams((prev) => prev.map((e) => (e.id === editItem ? mapExamFromApi(updated) : e)));
      } else {
        const created = await examApi.createExam(payload);
        setExams((prev) => [mapExamFromApi(created), ...prev]);
      }
      closeModal();
    } catch (err) {
      showAlert(apiError(err, 'Failed to save exam.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!(await askConfirm('Delete this exam?', { confirmText: 'Delete', danger: true }))) return;
    try {
      await examApi.deleteExam(id);
      setExams((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      showAlert(apiError(err, 'Failed to delete exam.'));
    }
  };

  if (fetching) {
    return <PageLoader area="inst" title="Exam Builder" label="Loading exam builder…" rows={6} />;
  }

  return (
    <>
      {/* Topbar */}
      <div className="inst-topbar">
        <div className="inst-topbar-left">
          <h1>Exam Builder</h1>
          <p>Create quizzes with LET-based time limits and question pools</p>
        </div>
        <div className="inst-topbar-right">
          <button className="inst-btn inst-btn-primary inst-btn-sm" onClick={openAdd}>
            <Plus size={13} /> Create Exam
          </button>
        </div>
      </div>

      <div className="inst-content">
        <div className="inst-card">
          <div className="inst-card-header">
            <div>
              <h3>All Exams</h3>
              <p>Manage your created assessments</p>
            </div>
          </div>

          {exams.length === 0 ? (
            <div className="inst-empty">
              <ClipboardList size={40} />
              <p>No exams yet. Create your first exam!</p>
            </div>
          ) : (
            <div className="table-scroll">
            <table className="inst-table">
              <thead>
                <tr>
                  <th>Exam Name</th>
                  <th>Category</th>
                  <th>Set</th>
                  <th>Duration</th>
                  <th>Questions</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Created By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {exams.map((exam) => (
                  <tr key={exam.id}>
                    <td style={{ fontWeight: 600, fontSize: 13 }}>{exam.name}</td>
                    <td>
                      <span className={CATEGORY_BADGE[exam.category]}>
                        {categoryLabel(exam.category, exam.major)}
                      </span>
                    </td>
                    <td><span className="inst-badge inst-badge-neutral">Set {exam.set_number}</span></td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: 'var(--inst-text-sub)' }}>
                        <Clock size={13} /> {exam.duration} min
                      </div>
                    </td>
                    <td>{exam.questions.length} / {MAX_QUESTIONS_PER_EXAM} items</td>
                    <td><span className={STATUS_BADGE[exam.status]}>{exam.status}</span></td>
                    <td style={{ fontSize: 12, color: 'var(--inst-text-muted)' }}>{exam.created}</td>
                    <td style={{ fontSize: 12, color: 'var(--inst-text-sub)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <User size={13} /> {exam.createdBy}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="inst-btn-icon" onClick={() => openEdit(exam)} title="Edit">
                          <BookOpen size={13} />
                        </button>
                        <button className="inst-btn-icon" onClick={() => handleDelete(exam.id)} title="Delete" style={{ color: 'var(--inst-danger)' }}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}

          <div className="inst-save-bar">
            <p>{exams.length} exam(s) total</p>
          </div>
        </div>
      </div>

      {/* ── Create/Edit Modal: 3 hakbang (Details → Questions → Review & Publish) ── */}
      {showModal && (
        <div className="inst-modal-backdrop" onClick={closeModal}>
          <div className="inst-modal eb-modal" onClick={(e) => e.stopPropagation()}>

            <div className="inst-modal-header eb-modal-header">
              <h3 style={{ flex: 1 }}>{editItem ? 'Edit Exam' : 'Create New Exam'}</h3>
              <span
                className={`inst-badge ${selectedCount > 0 ? 'inst-badge-blue' : 'inst-badge-neutral'}`}
                title="Questions selected for this exam"
              >
                {selectedCount} / {MAX_QUESTIONS_PER_EXAM} selected
              </span>
              <button className="inst-btn-icon" onClick={closeModal} title="Cancel"><X size={16} /></button>
            </div>

            {/* Stepper */}
            <ol className="eb-steps" aria-label="Exam builder steps">
              {STEPS.map((label, i) => {
                const n = i + 1;
                const state = n === step ? 'current' : n < step ? 'done' : '';
                return (
                  <li key={label} className={`eb-step ${state}`}>
                    <button type="button" onClick={() => goToStep(n)} aria-current={n === step ? 'step' : undefined}>
                      <span className="eb-step-num">{n < step ? <Check size={14} /> : n}</span>
                      <span className="eb-step-label">{label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="inst-modal-body">

              {/* ── Step 1: Exam Details + Exam Settings ── */}
              {step === 1 && (
                <div className="eb-details">
                  <div className="eb-details-main">
                    <div className="inst-form-group">
                      <label className="inst-form-label" htmlFor="eb-title">Exam Title <span className="eb-req">*</span></label>
                      <input
                        id="eb-title"
                        className="inst-form-input"
                        placeholder="e.g. LET Simulation 2026"
                        value={form.name}
                        onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                      />
                    </div>

                    <div className="inst-form-group">
                      <label className="inst-form-label" htmlFor="eb-desc">
                        Description <span className="inst-form-label-sub">· optional</span>
                      </label>
                      <textarea
                        id="eb-desc"
                        className="inst-form-textarea"
                        placeholder="Add a brief description..."
                        value={form.description}
                        onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                        style={{ minHeight: 64 }}
                      />
                    </div>

                    <div className="inst-form-group">
                      <label className="inst-form-label">Category</label>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {CATEGORIES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`inst-btn inst-btn-sm ${form.category === c ? 'inst-btn-primary' : 'inst-btn-secondary'}`}
                            onClick={() => handleCategoryChange(c)}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </div>

                    {form.category === 'Major' && (
                      <MajorField
                        department={user?.department}
                        label="Exam is for"
                        value={form.major}
                        onChange={handleMajorChange}
                      />
                    )}

                    <div className="eb-grid-2">
                      <div className="inst-form-group">
                        <label className="inst-form-label" htmlFor="exam-set">
                          {form.category} Set <span className="inst-form-label-sub">· one set per student</span>
                        </label>
                        <select
                          id="exam-set"
                          className="inst-form-select"
                          value={form.set_number}
                          onChange={(e) => handleSetChange(Number(e.target.value))}
                        >
                          {SETS.map((n) => (
                            <option key={n} value={n}>
                              Set {n} ({questionPool.filter((q) => q.category === form.category && (q.set_number || 1) === n).length} questions)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="inst-form-group">
                        <label className="inst-form-label" htmlFor="eb-difficulty">
                          Difficulty Level <span className="inst-form-label-sub">· filters the question list</span>
                        </label>
                        <select
                          id="eb-difficulty"
                          className="inst-form-select"
                          value={difficultyFilter}
                          onChange={(e) => setDifficultyFilter(e.target.value)}
                        >
                          <option value="All">All Levels</option>
                          <option value="Easy">Easy</option>
                          <option value="Medium">Medium</option>
                          <option value="Hard">Hard</option>
                        </select>
                      </div>

                      <div className="inst-form-group">
                        <label className="inst-form-label" htmlFor="eb-duration">
                          Time Limit (Minutes) <span className="eb-req">*</span>
                        </label>
                        <div className="inst-form-input-unit">
                          <input
                            id="eb-duration"
                            type="number"
                            min={30}
                            max={300}
                            value={form.duration}
                            onChange={(e) => setForm((p) => ({ ...p, duration: Number(e.target.value) }))}
                          />
                          <span className="inst-form-unit-label">min</span>
                        </div>
                      </div>

                      <div className="inst-form-group">
                        <label className="inst-form-label">
                          Total Points <span className="inst-form-label-sub">· 1 point per question</span>
                        </label>
                        <div className="eb-readonly">{totalPoints}</div>
                      </div>
                    </div>
                  </div>

                  <aside className="eb-settings" aria-label="Exam settings">
                    <h4>Exam Settings</h4>
                    {SETTING_ROWS.map(({ key, label, hint }) => (
                      <label key={key} className="eb-toggle-row">
                        <span>
                          <span className="eb-toggle-label">{label}</span>
                          <span className="eb-toggle-hint">{hint}</span>
                        </span>
                        <input
                          type="checkbox"
                          className="eb-switch"
                          checked={!!form[key]}
                          onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.checked }))}
                        />
                      </label>
                    ))}
                  </aside>
                </div>
              )}

              {/* ── Step 2: Select Questions ── */}
              {step === 2 && (
                <div className="inst-form-group" style={{ marginBottom: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
                    <label className="inst-form-label" style={{ margin: 0 }}>
                      {form.category}{form.category === 'Major' && form.major ? ` (${form.major})` : ''} · Set {form.set_number}
                      <span className="inst-form-label-sub">
                        · {filteredPool.length} available · {selectedCount} checked
                      </span>
                    </label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <select
                        className="inst-form-select eb-inline-select"
                        value={difficultyFilter}
                        onChange={(e) => setDifficultyFilter(e.target.value)}
                        aria-label="Difficulty level"
                      >
                        <option value="All">All Levels</option>
                        <option value="Easy">Easy</option>
                        <option value="Medium">Medium</option>
                        <option value="Hard">Hard</option>
                      </select>
                      <button
                        type="button"
                        className="inst-btn inst-btn-secondary inst-btn-sm"
                        onClick={selectAllShown}
                        disabled={filteredPool.length === 0}
                      >
                        Select all shown
                      </button>
                      <button
                        type="button"
                        className="inst-btn inst-btn-secondary inst-btn-sm"
                        onClick={clearSelection}
                        disabled={selectedCount === 0}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="eb-picker">
                    {form.category === 'Major' && !form.major ? (
                      <div className="eb-picker-empty">Go back and pick a major to see its questions.</div>
                    ) : filteredPool.length === 0 ? (
                      <div className="eb-picker-empty">
                        {difficultyFilter !== 'All'
                          ? `No ${difficultyFilter} questions in ${form.category} Set ${form.set_number}.`
                          : form.category === 'Major'
                            ? `No Major Set ${form.set_number} questions for ${form.major} yet. Add some in the Question Bank first.`
                            : `No ${form.category} Set ${form.set_number} questions yet. Add some in the Question Bank first.`}
                      </div>
                    ) : (
                      filteredPool.map((q, idx) => {
                        const order = selectedOrder.get(q.id);
                        const isSelected = order !== undefined;
                        const limitReached = !isSelected && selectedCount >= MAX_QUESTIONS_PER_EXAM;
                        return (
                          <div
                            key={q.id}
                            onClick={() => !limitReached && toggleQuestion(q.id)}
                            className={`eb-picker-row ${isSelected ? 'selected' : ''} ${limitReached ? 'disabled' : ''}`}
                          >
                            <span className="eb-picker-num" title="Position in this list">{idx + 1}.</span>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={limitReached}
                              onChange={() => toggleQuestion(q.id)}
                              onClick={(e) => e.stopPropagation()}
                              style={{ flexShrink: 0, accentColor: 'var(--inst-accent)' }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 13, color: 'var(--inst-text)' }}>{q.question}</div>
                              <div className="eb-picker-meta" title="Instructor who uploaded this question">
                                <User size={11} /> Uploaded by {q.createdBy}
                              </div>
                            </div>
                            {isSelected && (
                              <span className="eb-pick-order" title={`Item ${order} of ${selectedCount} in this exam`}>{order}</span>
                            )}
                            <span className={DIFFICULTY_BADGE[q.difficulty]}>{q.difficulty}</span>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {selectedCount >= MAX_QUESTIONS_PER_EXAM && (
                    <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--inst-warning)' }}>
                      Maximum of {MAX_QUESTIONS_PER_EXAM} questions reached. Uncheck one to pick another.
                    </p>
                  )}
                </div>
              )}

              {/* ── Step 3: Review & Publish ── */}
              {step === 3 && (
                <div className="eb-review">
                  <dl className="eb-review-list">
                    <div><dt>Exam Title</dt><dd>{form.name || '—'}</dd></div>
                    {form.description && <div><dt>Description</dt><dd>{form.description}</dd></div>}
                    <div>
                      <dt>Category</dt>
                      <dd>{categoryLabel(form.category, form.major)} · Set {form.set_number}</dd>
                    </div>
                    <div><dt>Time Limit</dt><dd>{form.duration} minutes</dd></div>
                    <div><dt>Questions</dt><dd>{selectedCount} / {MAX_QUESTIONS_PER_EXAM}</dd></div>
                    <div><dt>Total Points</dt><dd>{totalPoints}</dd></div>
                    {SETTING_ROWS.map(({ key, label }) => (
                      <div key={key}>
                        <dt>{label}</dt>
                        <dd>
                          <span className={`inst-badge ${form[key] ? 'inst-badge-success' : 'inst-badge-neutral'}`}>
                            {form[key] ? 'On' : 'Off'}
                          </span>
                        </dd>
                      </div>
                    ))}
                  </dl>

                  <div className="eb-publish">
                    <p>
                      <strong>Publish</strong> makes this exam available to students taking {form.category} Set {form.set_number}.
                      {' '}<strong>Save as Draft</strong> keeps it hidden until you publish it.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="inst-modal-footer eb-footer">
              {step > 1 ? (
                <button type="button" className="inst-btn inst-btn-secondary inst-btn-sm" onClick={() => setStep(step - 1)}>
                  <ChevronLeft size={13} /> Back
                </button>
              ) : (
                <button type="button" className="inst-btn inst-btn-secondary inst-btn-sm" onClick={closeModal}>Cancel</button>
              )}
              <div style={{ flex: 1 }} />
              {step < 3 ? (
                <button type="button" className="inst-btn inst-btn-primary inst-btn-sm" onClick={() => goToStep(step + 1)}>
                  Next: {STEPS[step]} <ChevronRight size={13} />
                </button>
              ) : (
                <>
                  <button type="button" className="inst-btn inst-btn-secondary inst-btn-sm" onClick={() => handleSave('draft')} disabled={saving}>
                    <Save size={13} /> {saving && savingAs === 'draft' ? 'Saving...' : 'Save as Draft'}
                  </button>
                  <button type="button" className="inst-btn inst-btn-primary inst-btn-sm" onClick={() => handleSave('active')} disabled={saving}>
                    <Send size={13} /> {saving && savingAs === 'active' ? 'Publishing...' : editItem && form.status === 'active' ? 'Update & Keep Published' : 'Publish'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
