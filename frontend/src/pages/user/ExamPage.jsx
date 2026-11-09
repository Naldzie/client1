import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Flag, ChevronLeft, ChevronRight, Send, X, Clock, Save, CheckCircle2, FileQuestion } from 'lucide-react';
import { InlineLoader, EmptyState } from '../../components/ui/Feedback';
import useQuestionBank from '../../hooks/useQuestionBank';
import useExamTimer from '../../hooks/useExamTimer';
import { examApi } from '../../api/examApi';
import { showAlert } from '../../utils/alerts';

const CATEGORY_MAP = { gened: 'GenEd', profed: 'ProfEd', major: 'Major' };

const NAV_PAGE_SIZE = 25;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const WARNINGS = [
  { at: 30 * 60, label: '⚠️ 30 minutes remaining!',  shown: false },
  { at: 10 * 60, label: '⚠️ 10 minutes remaining!',  shown: false },
  { at:  5 * 60, label: '🚨 Only 5 minutes left!',   shown: false },
];

export default function ExamPage() {
  const location = useLocation();
  const navigate  = useNavigate();
  const state     = location.state;

  const { questions: bank, loading: bankLoading } = useQuestionBank();

  useEffect(() => {
    if (!state) navigate('/dashboard/selection', { replace: true });
  }, [state, navigate]);

  const {
    examId,
    examType    = 'gened',
    label       = 'General Education',
    short       = 'GenEd',
    totalItems  = 20,
    durationMin = 120,
    color       = 'green',
    shuffleQuestions = true,
  } = state || {};

  // ── State ─────────────────────────────────────────────────────────────────
  const [questions, setQuestions] = useState([]);
  const [questionsReady, setQuestionsReady] = useState(false);
  const [config, setConfig] = useState(null);       // global exam config (autoSubmit, maxAttempts, ...)
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  // Exam Settings ng exam (galing sa Exam Builder; fallback = global Exam Config)
  const [examSettings, setExamSettings] = useState(null);

  // Exam config: kailangan bago magsimula ang timer para tama ang autoSubmit
  useEffect(() => {
    examApi.getExamConfig().then(setConfig).catch(() => setConfig({}));
  }, []);

  // Save & resume: ang mga nasagot bago mag-continue ay "carried" — hindi na ipapakita ulit,
  // pero kasama sa final na score. Ang `questions` ay ang mga natitira lang.
  const [carried, setCarried] = useState({ questions: [], answers: {} });
  const [resumed, setResumed] = useState(false);
  const [elapsedBefore, setElapsedBefore] = useState(0);

  useEffect(() => {
    async function loadQuestions() {
      if (examId) {
        try {
          const exam = await examApi.getExamById(examId);
          setAttemptsUsed(exam.attempts_used ?? 0);
          setExamSettings(exam.settings || null);
          const shuffleOpts = !!exam.settings?.shuffle_options;
          const mapped = exam.questions.map((q) => ({
            id: q.id,
            question: q.question,
            choices: q.choices,
            // Shuffle Options: iba ang pagkakasunod sa screen, pero ang sagot ay naka-save
            // pa rin bilang orihinal na index (para tama ang scoring at save & resume).
            choiceOrder: shuffleOpts ? shuffle(q.choices.map((_c, i) => i)) : null,
            answer: q.answer,
            subject: q.subject || q.category,
            explanation: q.explanation,
            choice_explanations: q.choice_explanations,
          }));

          let progress = null;
          try {
            progress = await examApi.getProgress(examId);
          } catch (err) {
            if (err.response?.status !== 404) throw err;
          }

          if (progress) {
            // Ituloy: parehong randomized order, at tanging hindi pa nasasagot ang ipapakita
            const byId = new Map(mapped.map((q) => [q.id, q]));
            const ordered = (progress.question_order || []).map((id) => byId.get(id)).filter(Boolean);
            const saved = progress.answers || {};
            const done = ordered.filter((q) => saved[q.id] !== undefined);
            const rest = ordered.filter((q) => saved[q.id] === undefined);
            setCarried({
              questions: done,
              answers: Object.fromEntries(done.map((q, i) => [i, saved[q.id]])),
            });
            setQuestions(rest);
            setElapsedBefore(progress.time_taken_seconds || 0);
            setResumed(true);
          } else {
            const shouldShuffle = exam.settings?.shuffle_questions ?? shuffleQuestions;
            setQuestions(shouldShuffle ? shuffle(mapped) : mapped);
          }
        } catch (err) {
          console.error('Failed to load exam:', err);
        } finally {
          setQuestionsReady(true);
        }
        return;
      }

      if (bankLoading) return;
      const category = CATEGORY_MAP[examType] || 'GenEd';
      const pool = bank.filter((q) => q.category === category);
      const picked = shuffle(pool).slice(0, totalItems);
      setQuestions(picked.map((q) => ({
        id: q.id,
        question: q.question,
        choices: q.choices,
        answer: q.answer,
        subject: q.subject || q.category,
        explanation: q.explanation,
        choice_explanations: q.choice_explanations,
      })));
      setQuestionsReady(true);
    }
    loadQuestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, bankLoading]);

  const configReady   = config !== null;
  const autoSubmit    = config?.autoSubmit ?? true;
  const attemptLimit  = config?.maxAttempts ?? 1; // 0 = unlimited
  // Ang naka-save na attempt (resumed) ay hindi bagong attempt, kaya puwedeng ituloy
  const locked        = !!examId && configReady && questionsReady && !resumed
                        && attemptLimit > 0 && attemptsUsed >= attemptLimit;

  // Hindi puwedeng pumasok kung naubos na ang attempts (kahit i-type pa ang URL)
  useEffect(() => {
    if (locked) {
      showAlert(`You have already used your ${attemptLimit} attempt(s) for this exam.`, 'warning');
      navigate('/dashboard/selection', { replace: true });
    }
  }, [locked, attemptLimit, navigate]);

  const [current,  setCurrent]   = useState(0);
  const [navPage,  setNavPage]   = useState(0);
  const [answers,  setAnswers]   = useState({});
  const [flagged,  setFlagged]   = useState(new Set());
  const [toast,    setToast]     = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingExit, setSavingExit] = useState(false);

  const warningsRef   = useRef(WARNINGS.map((w) => ({ ...w })));
  const toastTimer    = useRef(null);
  const submittingRef = useRef(false);
  const timeLeftRef   = useRef(durationMin * 60);
  const saveChainRef  = useRef(Promise.resolve()); // sunud-sunod na save, hinihintay bago mag-submit

  const offset       = carried.questions.length;              // nasagot bago mag-continue
  const fullTotal    = offset + questions.length;
  const fullAnswered = offset + Object.keys(answers).length;

  // Buong exam (carried + natitira) — para sa score at ResultsPage
  const buildFull = () => {
    const fullQuestions = [...carried.questions, ...questions];
    const fullAnswers = { ...carried.answers };
    Object.entries(answers).forEach(([i, v]) => { fullAnswers[offset + Number(i)] = v; });
    return { fullQuestions, fullAnswers };
  };

  // ── Save progress (save & resume) ─────────────────────────────────────────
  const buildProgress = () => {
    const { fullQuestions, fullAnswers } = buildFull();
    const byId = {};
    Object.entries(fullAnswers).forEach(([i, v]) => { byId[fullQuestions[i].id] = v; });
    return {
      question_order: fullQuestions.map((q) => q.id),
      answers: byId,
      time_taken_seconds: Math.max(0, durationMin * 60 - timeLeftRef.current),
    };
  };
  const buildProgressRef = useRef(buildProgress);
  buildProgressRef.current = buildProgress;

  const saveProgress = useCallback(() => {
    if (!examId || submittingRef.current) return saveChainRef.current;
    const payload = buildProgressRef.current();
    saveChainRef.current = saveChainRef.current
      .catch(() => {})
      .then(() => examApi.saveProgress(examId, payload));
    return saveChainRef.current;
  }, [examId]);

  const showToast = (msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 8000);
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = useCallback(async (isAuto = false) => {
    if (submittingRef.current) return; // iwas double submit (manual + auto)
    submittingRef.current = true;
    setSubmitting(true);
    setShowConfirm(false);

    // Hintayin ang naka-pending na autosave para hindi ito dumating pagkatapos ng submit
    await saveChainRef.current.catch(() => {});

    const { fullQuestions: questions, fullAnswers: answers } = buildFull();

    const score = questions.reduce((acc, q, i) => {
      return answers[i] === q.answer ? acc + 1 : acc;
    }, 0);

    const pct = Math.round((score / questions.length) * 100);
    const timeTaken = Math.max(0, durationMin * 60 - timeLeftRef.current);
    const category = CATEGORY_MAP[examType] || 'GenEd';

    const subjectBreakdown = questions.reduce((acc, q, i) => {
      const subj = q.subject || 'General';
      if (!acc[subj]) acc[subj] = { correct: 0, total: 0 };
      acc[subj].total += 1;
      if (answers[i] === q.answer) acc[subj].correct += 1;
      return acc;
    }, {});

    let savedAttempt = null;
    try {
      savedAttempt = await examApi.createAttempt({
        ...(examId ? { exam: examId } : {}),
        exam_type: examType,
        category,
        label,
        score,
        total: questions.length,
        percentage: pct,
        passed: pct >= 75,
        time_taken_seconds: timeTaken,
        auto_submit: isAuto || timeLeftRef.current <= 0, // naubos ang oras = puwedeng may blangko
        subject_breakdown: subjectBreakdown,
        detail: { questions, answers },
      });
    } catch (err) {
      if (err.response?.status === 403) {
        showAlert(err.response?.data?.detail || 'You are not allowed to submit this exam.');
        navigate('/dashboard/selection', { replace: true });
        return;
      }
      if (err.response?.status === 400 && examId) {
        // Hal. may hindi pa nasasagot — balik sa exam
        showAlert(err.response?.data?.detail || 'Your exam could not be submitted yet.', 'warning');
        submittingRef.current = false;
        setSubmitting(false);
        return;
      }
      console.error('Failed to save exam attempt:', err);
    }

    // Show Results Immediately = off: hindi muna ipapakita ang score pagkatapos mag-submit
    const showResults = savedAttempt?.show_results ?? examSettings?.show_results ?? true;
    if (savedAttempt && !showResults) {
      showAlert('Your exam has been submitted. You can view your score anytime in My Scores.', 'success');
      navigate('/dashboard/scores', { replace: true });
      return;
    }

    navigate(savedAttempt ? `/dashboard/results/${savedAttempt.id}` : '/dashboard/results', {
      replace: true,
      state: {
        examType,
        label,
        short,
        color,
        score,
        total:      questions.length,
        percentage: pct,
        timeTaken,
        autoSubmit: isAuto,
        answers,
        questions,
        subjectBreakdown,
        allowReview: savedAttempt?.allow_review,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions, answers, carried, navigate, examType, examId, label, short, color, durationMin]);

  // ── Timer (clock-based, walang stale closure) ─────────────────────────────
  const { timeLeft, timeUp } = useExamTimer({
    durationMin,
    autoSubmit,
    ready: questionsReady && configReady && !locked && questions.length > 0,
    onExpire: handleSubmit,
    elapsedSec: elapsedBefore,
  });
  timeLeftRef.current = timeLeft;

  const examReady = !!examId && questionsReady && configReady && !locked && fullTotal > 0;

  // Unang save: dito na nagsisimula ang attempt (1 attempt) at naka-fix na ang randomized order
  const startedRef = useRef(false);
  useEffect(() => {
    if (!examReady || resumed || startedRef.current) return;
    startedRef.current = true;
    saveProgress().catch((err) => {
      if (err.response?.status === 403) {
        showAlert(err.response?.data?.detail || 'You have no attempts left for this exam.', 'warning');
        navigate('/dashboard/selection', { replace: true });
      }
    });
  }, [examReady, resumed, saveProgress, navigate]);

  // Autosave: pagkatapos sumagot, at bawat 20s (para sa nagamit na oras)
  useEffect(() => {
    if (!examReady) return undefined;
    const t = setTimeout(() => { saveProgress().catch(() => {}); }, 800);
    return () => clearTimeout(t);
  }, [answers, examReady, saveProgress]);

  useEffect(() => {
    if (!examReady) return undefined;
    const id = setInterval(() => { saveProgress().catch(() => {}); }, 20000);
    return () => clearInterval(id);
  }, [examReady, saveProgress]);

  // Save & Exit: naka-save ang sagot at score, pero hindi pa ipinapakita hangga't hindi tapos
  const handleSaveExit = async () => {
    setSavingExit(true);
    try {
      await saveProgress();
      submittingRef.current = true; // wala nang autosave pagkaalis
      showAlert('Your progress has been saved. Your score will be shown once you answer all questions. '
        + 'When you continue, the questions you already answered will not be shown again.', 'success', { title: 'Progress saved' });
      navigate('/dashboard/selection', { replace: true });
    } catch (err) {
      showAlert(err.response?.data?.detail || 'Failed to save your progress. Please try again.');
    } finally {
      setSavingExit(false);
    }
  };

  // 30 / 10 / 5 minute warnings (laktawan kung mas maikli ang exam kaysa sa warning)
  useEffect(() => {
    if (!questionsReady || locked || questions.length === 0) return;
    warningsRef.current.forEach((w) => {
      if (!w.shown && w.at < durationMin * 60 && timeLeft <= w.at && timeLeft > 0) {
        w.shown = true;
        showToast(w.label);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  useEffect(() => {
    setNavPage(Math.floor(current / NAV_PAGE_SIZE));
  }, [current]);

  const formatTime = (secs) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const timerClass = timeLeft <= 5 * 60
    ? 'exam-timer danger'
    : timeLeft <= 10 * 60
    ? 'exam-timer warning'
    : 'exam-timer normal';

  const handleAnswer = (choiceIdx) => {
    if (timeUp) return; // naka-lock na ang sagot kapag tapos na ang oras
    setAnswers((prev) => ({ ...prev, [current]: choiceIdx }));
  };

  const toggleFlag = () => {
    setFlagged((prev) => {
      const next = new Set(prev);
      next.has(current) ? next.delete(current) : next.add(current);
      return next;
    });
  };

  if (!state) return null;
  if (locked) return null;

  if (bankLoading || !questionsReady || !configReady) {
    return (
      <div className="exam-shell">
        <InlineLoader fill label="Preparing your exam…" />
      </div>
    );
  }

  // Naituloy pero nasagot na lahat (hal. nagsara bago pa naka-submit): i-submit na lang
  if (questions.length === 0 && offset > 0) {
    return (
      <div className="exam-shell exam-state">
        <EmptyState
          icon={CheckCircle2}
          title="All questions answered"
          action={(
            <button className="exam-btn exam-btn-submit" onClick={() => handleSubmit(false)} disabled={submitting}>
              <Send size={14} /> {submitting ? 'Submitting...' : 'Submit Exam'}
            </button>
          )}
        >
          You have answered all {offset} questions. Submit your exam to see your result.
        </EmptyState>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div className="exam-shell exam-state">
        <EmptyState
          icon={FileQuestion}
          title="No questions yet"
          action={<button className="exam-btn exam-btn-primary" onClick={() => navigate('/dashboard/selection')}>Back to Selection</button>}
        >
          No questions available for {label} yet. Ask your instructor to add some to the Question Bank.
        </EmptyState>
      </div>
    );
  }

  const q           = questions[current];
  const answered    = fullAnswered;
  const progress    = ((offset + current + 1) / fullTotal) * 100;
  const allAnswered = fullAnswered >= fullTotal;
  // Exam (may examId): puwedeng i-submit kapag sagot na lahat o tapos na ang oras.
  // Kung hindi pa, Save & Exit lang — naka-save ang score pero hidden pa.
  const canFinalize = !examId || allAnswered || timeUp;
  const isFlagged   = flagged.has(current);
  const isLast      = current === questions.length - 1;

  const totalNavPages = Math.ceil(questions.length / NAV_PAGE_SIZE) || 1;
  const navStart = navPage * NAV_PAGE_SIZE;
  const navEnd = Math.min(navStart + NAV_PAGE_SIZE, questions.length);

  const answeredPct = fullTotal > 0 ? Math.round((answered / fullTotal) * 100) : 0;
  const actionLabel = canFinalize ? 'Submit Exam' : 'Save & Exit';

  return (
    <div className="exam-shell">

      {toast && (
        <div className="exam-warning-toast" role="alert">
          <AlertTriangle size={18} />
          <span className="exam-warning-toast-text">{toast}</span>
          <button className="exam-warning-toast-close" onClick={() => setToast(null)} aria-label="Dismiss alert">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Auto-submit OFF: tapos na ang oras, hindi na puwedeng magsagot, pero kailangan pang mag-submit */}
      {timeUp && !autoSubmit && !submitting && (
        <div className="exam-warning-toast" role="alert">
          <AlertTriangle size={18} />
          <span className="exam-warning-toast-text">
            ⏰ Time&apos;s up — your answers are locked. Please submit your exam.
          </span>
        </div>
      )}

      <header className="exam-header">
        <div className="exam-header-left">
          <span className="exam-header-title">{label} — LET Simulation</span>
          <span className="exam-header-sub">
            Question {offset + current + 1} of {fullTotal}
            {offset > 0 && ` · ${offset} answered before you continued`}
          </span>
        </div>

        <div className={timerClass} role="timer" aria-label={`Time left: ${formatTime(timeLeft)}`}>
          <Clock size={18} aria-hidden="true" />
          <span className="exam-timer-text" aria-hidden="true">
            <span className="exam-timer-label">{timeUp ? "Time's up" : 'Time left'}</span>
            <span className="exam-timer-value">{formatTime(timeLeft)}</span>
          </span>
        </div>

        <div className="exam-header-right">
          <div className="exam-answered" aria-label={`${answered} of ${fullTotal} questions answered`}>
            <div className="exam-answered-top">
              <span><strong>{answered}</strong>/{fullTotal}</span>
              <span>answered</span>
            </div>
            <div className="exam-answered-bar"><span style={{ width: `${answeredPct}%` }} /></div>
          </div>

          <button
            className={`exam-btn ${canFinalize ? 'exam-btn-submit' : 'exam-btn-save'}`}
            onClick={() => setShowConfirm(true)}
            disabled={submitting}
            title={canFinalize ? 'Submit your answers for grading' : 'Save your progress and continue later'}
          >
            {canFinalize ? <><Send size={14} /> Submit Exam</> : <><Save size={14} /> Save &amp; Exit</>}
          </button>
        </div>
      </header>

      <div className="exam-body">

        <nav className="exam-nav-panel" aria-label="Question navigator">
          <div className="exam-nav-title">
            <span>Questions</span>
            <span>{offset + navStart + 1}–{offset + navEnd}</span>
          </div>

          {totalNavPages > 1 && (
            <div className="exam-nav-pages">
              {Array.from({ length: totalNavPages }, (_, p) => {
                const start = p * NAV_PAGE_SIZE + 1;
                const end = Math.min(start + NAV_PAGE_SIZE - 1, questions.length);
                const rangeLabel = `${offset + start}–${offset + end}`;
                const pageHasFlag = Array.from(flagged).some((i) => i >= p * NAV_PAGE_SIZE && i < p * NAV_PAGE_SIZE + NAV_PAGE_SIZE);
                return (
                  <button
                    key={p}
                    onClick={() => setNavPage(p)}
                    className={`exam-btn exam-nav-page ${p === navPage ? 'exam-btn-primary' : 'exam-btn-secondary'} ${pageHasFlag ? 'has-flag' : ''}`}
                    aria-pressed={p === navPage}
                    aria-label={`Questions ${rangeLabel}${pageHasFlag ? ', has flagged questions' : ''}`}
                  >
                    {rangeLabel}
                  </button>
                );
              })}
            </div>
          )}

          <div className="exam-nav-grid">
            {questions.slice(navStart, navEnd).map((_, i) => {
              const qIndex = navStart + i;
              const isAnswered = answers[qIndex] !== undefined;
              const isFlaggedQ = flagged.has(qIndex);
              return (
                <button
                  key={qIndex}
                  className={[
                    'exam-nav-btn',
                    isAnswered ? 'answered' : '',
                    qIndex === current ? 'current' : '',
                    isFlaggedQ ? 'flagged' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => setCurrent(qIndex)}
                  aria-current={qIndex === current ? 'step' : undefined}
                  aria-label={`Question ${offset + qIndex + 1}${isAnswered ? ', answered' : ', not answered'}${isFlaggedQ ? ', flagged' : ''}`}
                >
                  {offset + qIndex + 1}
                </button>
              );
            })}
          </div>

          <div className="exam-nav-legend">
            <div className="exam-nav-legend-row">
              <div className="exam-nav-legend-dot answered" />
              Answered ({answered})
            </div>
            <div className="exam-nav-legend-row">
              <div className="exam-nav-legend-dot flagged" />
              Flagged ({flagged.size})
            </div>
            <div className="exam-nav-legend-row">
              <div className="exam-nav-legend-dot unanswered" />
              Unanswered ({fullTotal - answered})
            </div>
          </div>

          <p className="exam-nav-hint">
            {canFinalize
              ? <><strong>Submit</strong> sends your answers for grading. You can&apos;t change them after.</>
              : <><strong>Save &amp; Exit</strong> keeps your progress and timer. Answer all questions to unlock <strong>Submit</strong>.</>}
          </p>
        </nav>

        <div className="exam-question-area">
          <div className="exam-q-card">

            <div className="exam-q-header">
              <span className="exam-q-number">Question {offset + current + 1} of {fullTotal}</span>
              <div className="exam-q-progress-bar" aria-hidden="true">
                <div className="exam-q-progress-fill" style={{ width: `${progress}%` }} />
              </div>
              <span className="exam-q-pct">{Math.round(progress)}%</span>
            </div>

            <div className="exam-q-body">
              <p className="exam-q-text" id="exam-q-text">{q.question}</p>

              <div className="exam-choices" role="group" aria-labelledby="exam-q-text">
                {(q.choiceOrder || q.choices.map((_c, i) => i)).map((i, pos) => {
                  const choice = q.choices[i];
                  const selected = answers[current] === i;
                  return (
                    <button
                      type="button"
                      key={i}
                      className={`exam-choice ${selected ? 'selected' : ''} ${timeUp ? 'locked' : ''}`}
                      onClick={() => handleAnswer(i)}
                      aria-pressed={selected}
                      aria-disabled={timeUp || undefined}
                    >
                      <span className="exam-choice-letter">
                        {String.fromCharCode(65 + pos)}
                      </span>
                      <span className="exam-choice-text">{choice}</span>
                      {selected && <CheckCircle2 size={18} className="exam-choice-check" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="exam-q-footer">
              <button
                className="exam-btn exam-btn-secondary"
                onClick={() => setCurrent((p) => Math.max(0, p - 1))}
                disabled={current === 0}
              >
                <ChevronLeft size={15} /> Previous
              </button>

              <div className="exam-q-footer-mid">
                <button
                  className={`exam-btn ${isFlagged ? 'exam-btn-flag' : 'exam-btn-secondary'}`}
                  onClick={toggleFlag}
                  aria-pressed={isFlagged}
                >
                  <Flag size={14} />
                  {isFlagged ? 'Flagged' : 'Flag for review'}
                </button>
              </div>

              {isLast ? (
                <button
                  className={`exam-btn ${canFinalize ? 'exam-btn-submit' : 'exam-btn-save'}`}
                  onClick={() => setShowConfirm(true)}
                  disabled={submitting}
                >
                  {canFinalize ? <><Send size={14} /> Submit</> : <><Save size={14} /> Save &amp; Exit</>}
                </button>
              ) : (
                <button
                  className="exam-btn exam-btn-primary"
                  onClick={() => setCurrent((p) => Math.min(questions.length - 1, p + 1))}
                >
                  Next <ChevronRight size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {showConfirm && (
        <div className="inst-modal-backdrop" onClick={() => setShowConfirm(false)}>
          <div
            className="inst-modal"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="exam-confirm-title"
          >
            <div className="inst-modal-header">
              <h3 id="exam-confirm-title">{canFinalize ? 'Submit Exam?' : 'Save & Exit?'}</h3>
              <button className="inst-btn-icon" onClick={() => setShowConfirm(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="inst-modal-body">
              <div className="exam-confirm-stats">
                <div className="exam-confirm-stat"><strong>{answered}</strong><span>Answered</span></div>
                <div className={`exam-confirm-stat ${answered < fullTotal ? 'warn' : ''}`}><strong>{fullTotal - answered}</strong><span>Unanswered</span></div>
                <div className={`exam-confirm-stat ${flagged.size > 0 ? 'flag' : ''}`}><strong>{flagged.size}</strong><span>Flagged</span></div>
              </div>
              <p className="exam-confirm-text">
                {canFinalize
                  ? 'Once submitted, you cannot go back. Are you sure?'
                  : 'Your answers and score will be saved, but your result will only be shown once you answer all questions. '
                    + 'You can continue later — questions you already answered will not be shown again, and the timer resumes where you left off.'}
              </p>
            </div>
            <div className="inst-modal-footer">
              <button className="inst-btn inst-btn-secondary" onClick={() => setShowConfirm(false)} autoFocus>
                Continue Exam
              </button>
              {canFinalize ? (
                <button className="inst-btn inst-btn-primary" onClick={() => handleSubmit(false)} disabled={submitting}>
                  <Send size={13} /> {submitting ? 'Submitting...' : 'Yes, Submit'}
                </button>
              ) : (
                <button className="inst-btn inst-btn-primary" onClick={handleSaveExit} disabled={savingExit}>
                  <Save size={13} /> {savingExit ? 'Saving...' : actionLabel}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
