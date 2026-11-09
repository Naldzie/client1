// 📁 frontend/src/pages/user/ResultsPage.jsx
import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle, XCircle, RotateCcw, Home, Clock, TrendingDown, BookOpen, Download } from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import { createReport, loadLogo, statBoxes, banner, section, table, note, finish, toneFor, longDate, C } from '../../utils/pdfReport';
import { examApi } from '../../api/examApi';
import useExamHistory from '../../hooks/useExamHistory';
import { LET_CATEGORIES, GWA_WEIGHTS, PASSING_GWA, computeGwa, points, fmt } from '../../utils/gwa';
import { PageLoader } from '../../components/ui/Feedback';
import { showAlert } from '../../utils/alerts';

const scoreColor = (pct) =>
  pct >= 80 ? 'var(--user-accent)' : pct >= 75 ? 'var(--user-amber)' : 'var(--user-danger)';

const formatTime = (secs) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${s}s`;
};

function mapAttemptToState(a) {
  return {
    examType: a.exam_type,
    label: a.label,
    short: a.category,
    color: 'green',
    score: a.score,
    total: a.total,
    percentage: a.percentage,
    timeTaken: a.time_taken_seconds,
    autoSubmit: a.auto_submit,
    questions: a.detail?.questions || [],
    answers: a.detail?.answers || {},
    subjectBreakdown: a.subject_breakdown || {},
    date: a.created_at,
    allowReview: a.allow_review,
  };
}

export default function ResultsPage() {
  const { state } = useLocation();
  const navigate   = useNavigate();
  const { attemptId } = useParams();
  const { user } = useAuthStore();
  const { history } = useExamHistory(); // ← para sa GWA (dapat nasa taas, bago ang early returns)

  // "Show Answer Explanations" setting (admin > Exam Config). Naka-off = walang explanation text.
  const [allowExplanations, setAllowExplanations] = useState(false);
  useEffect(() => {
    examApi.getExamConfig()
      .then((c) => setAllowExplanations(!!c?.allowReview))
      .catch(() => {});
  }, []);

  const [fetchedState, setFetchedState] = useState(null);
  const [fetching, setFetching] = useState(!state && !!attemptId);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (state || !attemptId) return; // already have data via navigation state
    async function loadAttempt() {
      try {
        const attempt = await examApi.getAttemptById(attemptId);
        setFetchedState(mapAttemptToState(attempt));
      } catch (err) {
        console.error('Failed to load exam result:', err);
        setNotFound(true);
      } finally {
        setFetching(false);
      }
    }
    loadAttempt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  const data = state || fetchedState;
  // Allow Review ng exam (Exam Builder); kapag wala, ang global Exam Config
  const canExplain = data?.allowReview ?? allowExplanations;

  if (fetching) {
    return <PageLoader area="user" title="Exam Results" label="Loading result…" rows={4} />;
  }

  if (!data || notFound) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: 16 }}>
        <p style={{ color: 'var(--user-text-sub)' }}>No exam result found.</p>
        <button className="exam-btn exam-btn-primary" onClick={() => navigate('/dashboard')}>Go to Dashboard</button>
      </div>
    );
  }

  const { examType, label, short, color, score, total, percentage, timeTaken, autoSubmit, questions = [], answers = {}, subjectBreakdown = {} } = data;
  const passingScore = Math.round(total * 0.75);
  const passed    = score >= passingScore;
  const correct   = score;
  const incorrect = total - score;

  const subjectEntries = Object.entries(subjectBreakdown);

  // GWA: score ng exam na 'to para sa category niya + pinakahuling score sa ibang dalawa.
  // (Nauuna ang exam na 'to sa listahan, kaya ito ang mananaig para sa category niya.)
  const gwa = computeGwa([{ short, percentage }, ...(history || [])]);

  // Note: the attempt is already saved to the backend by ExamPage
  // (examApi.createAttempt) before navigating here — nothing to save
  // in this page anymore.

  const handleExportPDF = async () => {
    try {
      const logo = await loadLogo();
      const pct = Number(percentage) || 0;
      const resultTone = passed ? { fg: C.green, bg: C.greenBg } : { fg: C.red, bg: C.redBg };
      const takenOn = data.date ? new Date(data.date) : new Date();

      const ctx = createReport({
        logo,
        title: 'Exam Result Summary',
        subtitle: `Taken ${longDate(takenOn)}`,
        meta: [
          ['Student', user?.name || 'Student'],
          ['Department', [user?.department, user?.major].filter(Boolean).join(' · ') || '—'],
          ['Exam', label],
        ],
      });

      statBoxes(ctx, [
        { label: 'Score', value: `${score} / ${total}`, sub: `${correct} correct · ${incorrect} wrong` },
        { label: 'Percentage', value: `${pct}%`, sub: `Passing ${passingScore}/${total} (75%)`, tone: toneFor(pct) },
        { label: 'Result', value: passed ? 'PASSED' : 'NOT YET', sub: short || '', tone: resultTone },
        { label: 'Time used', value: formatTime(timeTaken || 0), sub: autoSubmit ? 'Auto-submitted' : 'Submitted' },
      ]);

      banner(ctx, {
        title: passed ? 'Congratulations — you passed this simulation.' : 'Not yet passing — keep reviewing.',
        text: autoSubmit
          ? 'This attempt was auto-submitted when the time expired.'
          : `You answered ${correct} of ${total} items correctly (${pct}%).`,
        tone: resultTone,
      });

      // ── Score by subject ──
      section(ctx, 'Score by Subject', `${subjectEntries.length} subject${subjectEntries.length === 1 ? '' : 's'}`);
      const subjectRows = subjectEntries
        .map(([subject, sb]) => {
          const sp = sb.total > 0 ? Math.round((sb.correct / sb.total) * 100) : 0;
          return [subject, String(sb.correct), String(sb.total), `${sp}%`, { pct: sp, tone: toneFor(sp) }];
        });
      table(ctx, [
        { header: 'Subject', width: 66, bold: true },
        { header: 'Correct', width: 22, align: 'right' },
        { header: 'Items', width: 20, align: 'right' },
        { header: 'Score', width: 22, align: 'right', bold: true, toneOf: (r) => toneFor(parseInt(r[3], 10)).fg },
        { header: 'Performance', width: 48, bar: true },
      ], subjectRows, { empty: 'No subject breakdown available for this attempt.' });

      // ── Overall GWA ──
      section(ctx, 'Overall LET Standing', `GenEd 20% · ProfEd 40% · Major 40% · passing ${PASSING_GWA}%`);
      table(ctx, [
        { header: 'Area', width: 52, bold: true },
        { header: 'Latest score', width: 36, align: 'right' },
        { header: 'Weight', width: 30, align: 'right' },
        { header: 'Weighted points', width: 60, align: 'right', bold: true },
      ], LET_CATEGORIES.map((cat) => {
        const at = gwa.latestByCategory[cat];
        return at
          ? [cat, `${at.percentage}%`, `× ${GWA_WEIGHTS[cat]}`, `${fmt(points(at.percentage, cat))} pts`]
          : [cat, 'Not taken yet', `× ${GWA_WEIGHTS[cat]}`, '—'];
      }));

      banner(ctx, gwa.complete
        ? {
            title: `Overall GWA: ${fmt(gwa.gwa)}% — ${gwa.passed ? 'PASSING' : 'NOT YET PASSING'}`,
            text: gwa.passed
              ? 'Your weighted average meets the LET passing standard.'
              : `The passing GWA is ${PASSING_GWA}%, with no area below 50%.`,
            tone: gwa.passed ? { fg: C.green, bg: C.greenBg } : { fg: C.red, bg: C.redBg },
          }
        : {
            title: 'Overall GWA: pending',
            text: `Take a simulation for ${gwa.missing.join(', ')} to compute your overall standing.`,
            tone: { fg: C.amber, bg: C.amberBg },
          });

      note(ctx, 'This is a practice LET simulation result generated by EduAssess. It is not an official PRC licensure examination result.');

      finish(ctx, `EduAssess-${(short || 'exam').replace(/\s+/g, '_')}-result-summary.pdf`);
    } catch (err) {
      console.error('PDF export failed:', err);
      showAlert('Could not create the PDF. Please try again.');
    }
  };

  return (
    <>
      <div className="user-topbar">
        <div className="user-topbar-left">
          <h1>Exam Results</h1>
          <p>{label} — LET Simulation Result</p>
        </div>
        <div className="user-topbar-right">
          <button className="exam-btn exam-btn-secondary" style={{ fontSize: 12, padding: '6px 14px' }} onClick={handleExportPDF}>
            <Download size={13} /> Export as PDF
          </button>
          <button className="exam-btn exam-btn-secondary" style={{ fontSize: 12, padding: '6px 14px' }} onClick={() => navigate('/dashboard/selection')}>
            <RotateCcw size={13} /> Retake
          </button>
          <button className="exam-btn exam-btn-primary" style={{ fontSize: 12, padding: '6px 14px' }} onClick={() => navigate('/dashboard')}>
            <Home size={13} /> Dashboard
          </button>
        </div>
      </div>

      <div className="user-content">
        <div className="user-two-col" style={{ alignItems: 'start' }}>

          {/* Left */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

            {/* Score Hero */}
            <div className="user-card">
              <div className="result-hero">
                {autoSubmit && (
                  <div style={{ marginBottom: 14, padding: '8px 16px', background: 'var(--user-danger-soft)', border: '1px solid rgba(220,38,38,0.2)', borderRadius: 8, fontSize: 12.5, color: 'var(--user-danger)', fontWeight: 600 }}>
                    ⏰ Auto-submitted — time expired
                  </div>
                )}
                <div className={`result-score-circle ${passed ? 'pass' : 'fail'}`}>
                  <span className="result-score-num">{score}/{total}</span>
                  <span className="result-score-pct">{percentage}%</span>
                </div>
                <h2 className="result-verdict">{passed ? '🎉 Passed!' : '😔 Not Yet'}</h2>
                <p className="result-verdict-sub">
                  {passed
                    ? `Great job! You passed the ${short} simulation.`
                    : `Keep practicing! Passing score is ${passingScore}/${total}. You scored ${score}/${total}.`}
                </p>
              </div>

              <div className="user-card-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
                  {[
                    { label: 'Correct',   value: correct,            icon: CheckCircle, color: 'var(--user-accent)' },
                    { label: 'Incorrect', value: incorrect,          icon: XCircle,     color: 'var(--user-danger)' },
                    { label: 'Time Used', value: formatTime(timeTaken || 0), icon: Clock, color: 'var(--user-blue)' },
                  ].map(({ label: lbl, value, icon: Icon, color: col }) => (
                    <div key={lbl} style={{ textAlign: 'center', padding: '14px 10px', background: 'var(--user-bg)', borderRadius: 'var(--user-radius)', border: '1px solid var(--user-border)' }}>
                      <Icon size={18} style={{ color: col, marginBottom: 6 }} />
                      <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--user-text)', lineHeight: 1 }}>{value}</div>
                      <div style={{ fontSize: 11, color: 'var(--user-text-muted)', marginTop: 4 }}>{lbl}</div>
                    </div>
                  ))}
                </div>

                <div style={{ marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    <span style={{ color: 'var(--user-text-sub)' }}>Your Score</span>
                    <span style={{ color: scoreColor(percentage) }}>{score}/{total} ({percentage}%)</span>
                  </div>
                  <div style={{ height: 10, background: 'var(--user-border)', borderRadius: 5, overflow: 'hidden', position: 'relative' }}>
                    <div style={{ height: '100%', width: `${percentage}%`, background: scoreColor(percentage), borderRadius: 5, transition: 'width 0.6s' }} />
                    <div style={{ position: 'absolute', left: '75%', top: 0, bottom: 0, width: 2, background: 'rgba(0,0,0,0.3)' }} />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--user-text-muted)', marginTop: 4, textAlign: 'right' }}>Passing: {passingScore}/{total}</div>
                </div>

                {/* Reminder: single-area score ito, hindi pa ang final LET verdict. */}
                <div style={{
                  display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 4,
                  padding: '10px 14px', borderRadius: 'var(--user-radius)',
                  background: percentage < 50 ? 'var(--user-danger-soft)' : 'var(--user-bg)',
                  border: `1px solid ${percentage < 50 ? 'rgba(220,38,38,0.2)' : 'var(--user-border)'}`,
                }}>
                  {percentage < 50
                    ? <XCircle size={15} style={{ color: 'var(--user-danger)', flexShrink: 0, marginTop: 1 }} />
                    : <CheckCircle size={15} style={{ color: 'var(--user-text-muted)', flexShrink: 0, marginTop: 1 }} />}
                  <p style={{ margin: 0, fontSize: 11.5, color: 'var(--user-text-sub)', lineHeight: 1.6 }}>
                    {percentage < 50
                      ? <>Under PRC rules, a score below 50% in any single area fails the LET regardless of your average in the other areas. This {short} attempt is below that minimum.</>
                      : <>This {short} score is above the 50% area minimum required by PRC. Your official standing uses the weighted <strong>Overall GWA</strong> (GenEd 20%, ProfEd 40%, Major 40%) with a {PASSING_GWA}% passing mark — see below.</>}
                  </p>
                </div>
              </div>
            </div>

            {/* Overall GWA */}
            <div className="user-card">
              <div className="user-card-header">
                <div>
                  <h3>Overall GWA</h3>
                  <p>GenEd 20% + ProfEd 40% + Major 40% · passing {PASSING_GWA}%</p>
                </div>
                {gwa.complete && (
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1, color: gwa.passed ? 'var(--user-accent)' : 'var(--user-danger)' }}>
                      {fmt(gwa.gwa)}%
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--user-text-muted)', marginTop: 2 }}>
                      {gwa.passed ? 'Passing' : 'Not yet'}
                    </div>
                  </div>
                )}
              </div>
              <div className="user-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {LET_CATEGORIES.map((cat) => {
                  const a = gwa.latestByCategory[cat];
                  const isThis = cat === short;
                  return (
                    <div
                      key={cat}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                        padding: '10px 14px', borderRadius: 'var(--user-radius)',
                        background: 'var(--user-bg)',
                        border: `1px solid ${isThis ? 'var(--user-accent)' : 'var(--user-border)'}`,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--user-text)' }}>
                          {cat}
                          {isThis && (
                            <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, color: 'var(--user-accent)' }}>THIS EXAM</span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--user-text-muted)', marginTop: 2 }}>
                          weight {Math.round(GWA_WEIGHTS[cat] * 100)}%
                        </div>
                      </div>
                      {a ? (
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 15, fontWeight: 800, color: scoreColor(a.percentage) }}>{a.percentage}%</div>
                          <div style={{ fontSize: 11, color: 'var(--user-text-muted)' }}>
                            {a.percentage}% × {GWA_WEIGHTS[cat]} = {fmt(points(a.percentage, cat))} pts
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: 12, color: 'var(--user-text-muted)' }}>Not taken yet</div>
                      )}
                    </div>
                  );
                })}

                <p style={{ margin: '4px 0 0', fontSize: 11.5, color: 'var(--user-text-sub)', lineHeight: 1.6 }}>
                  {!gwa.complete
                    ? <>GWA is computed once all three areas have a score. Still missing: <strong>{gwa.missing.join(', ')}</strong>.</>
                    : gwa.failedAreas.length > 0
                      ? <>{gwa.failedAreas.join(' and ')} {gwa.failedAreas.length > 1 ? 'are' : 'is'} below the 50% area minimum, which fails the standing regardless of GWA.</>
                      : <>Uses your latest score in each area.</>}
                </p>
              </div>
            </div>

            {/* Score by Subject */}
            {subjectEntries.length > 0 && (
              <div className="user-card">
                <div className="user-card-header">
                  <div>
                    <h3>Score by Subject</h3>
                    <p>Breakdown per subject area — e.g. "Mathematics: 8/15"</p>
                  </div>
                </div>
                <div className="user-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {subjectEntries.map(([subject, s]) => {
                    const pct = Math.round((s.correct / s.total) * 100);
                    return (
                      <div key={subject}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>
                          <span style={{ color: 'var(--user-text)' }}>{subject}</span>
                          <span style={{ color: scoreColor(pct) }}>{s.correct}/{s.total} ({pct}%)</span>
                        </div>
                        <div style={{ height: 8, background: 'var(--user-border)', borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, background: scoreColor(pct), borderRadius: 4, transition: 'width 0.6s' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <button className="exam-btn exam-btn-primary" style={{ justifyContent: 'center', padding: 12 }} onClick={() => navigate('/dashboard/selection')}>
                <RotateCcw size={15} /> Retake Exam
              </button>
              <button className="exam-btn exam-btn-secondary" style={{ justifyContent: 'center', padding: 12 }} onClick={() => navigate('/dashboard/review')}>
                <BookOpen size={15} /> Review Modules
              </button>
            </div>

            {/* Performance Tip */}
            <div className="user-card" style={{ background: passed ? 'linear-gradient(135deg, rgba(34,197,94,0.08), rgba(34,197,94,0.2))' : 'linear-gradient(135deg, rgba(249,115,22,0.08), rgba(249,115,22,0.22))' }}>
              <div className="user-card-body">
                <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--user-text)', margin: '0 0 10px' }}>
                  {passed ? '🌟 Keep It Up!' : '💡 Study Tip'}
                </h3>
                <p style={{ fontSize: 13, color: 'var(--user-text-sub)', margin: 0, lineHeight: 1.6 }}>
                  {passed
                    ? `You passed with ${percentage}%! Review the items you missed and aim for 85%+ on the real LET.`
                    : `Focus on the items you missed. Use the Review Modules to strengthen weak areas, then retake the exam.`}
                </p>
              </div>
            </div>
          </div>

          {/* Right — Answer Key + Explanations */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="user-card">
              <div className="user-card-header">
                <div>
                  <h3>Answer Key & Explanations</h3>
                  <p>All {questions.length} questions — every choice explained</p>
                </div>
                <TrendingDown size={16} style={{ color: 'var(--user-danger)' }} />
              </div>

              <div style={{ maxHeight: 600, overflowY: 'auto' }}>
                {questions.map((q, i) => {
                  const userAnswer    = answers[i];
                  const isCorrect     = userAnswer === q.answer;
                  const isUnanswered  = userAnswer === undefined;
                  const choiceExps    = q.choice_explanations || [];

                  return (
                    <div key={q.id} style={{
                      padding: '16px 20px',
                      borderBottom: '1px solid var(--user-border)',
                      background: isCorrect ? 'rgba(22,163,74,0.03)' : isUnanswered ? 'transparent' : 'rgba(220,38,38,0.03)',
                    }}>
                      {/* Question header */}
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
                        <div style={{
                          width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
                          background: isCorrect ? 'var(--user-accent-soft)' : 'var(--user-danger-soft)',
                          color: isCorrect ? 'var(--user-accent)' : 'var(--user-danger)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800,
                        }}>
                          {isCorrect ? '✓' : '✗'}
                        </div>
                        <p style={{ fontSize: 13, color: 'var(--user-text)', margin: 0, fontWeight: 600, lineHeight: 1.5, flex: 1 }}>
                          {i + 1}. {q.question}
                          {q.subject && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 500, color: 'var(--user-text-muted)' }}>· {q.subject}</span>}
                        </p>
                      </div>

                      {isUnanswered && (
                        <div style={{ marginLeft: 32, marginBottom: 10, fontSize: 12, color: 'var(--user-amber)', background: 'var(--user-amber-soft)', padding: '4px 10px', borderRadius: 6, display: 'inline-flex', gap: 6 }}>
                          ⚠️ Not answered
                        </div>
                      )}

                      {/* Every choice, each with its own explanation */}
                      <div style={{ marginLeft: 32, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {q.choices.map((choiceText, ci) => {
                          const isTheCorrect = ci === q.answer;
                          const isThePicked  = ci === userAnswer;
                          const exp = canExplain ? (choiceExps[ci] || '').trim() : '';

                          const borderColor = isTheCorrect
                            ? 'var(--user-accent)'
                            : isThePicked
                            ? 'var(--user-danger)'
                            : 'var(--user-border)';

                          return (
                            <div
                              key={ci}
                              style={{
                                padding: '10px 14px',
                                background: 'var(--user-bg)',
                                borderRadius: 8,
                                border: '1px solid var(--user-border)',
                                borderLeft: `3px solid ${borderColor}`,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: exp ? 5 : 0, flexWrap: 'wrap' }}>
                                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--user-text)' }}>
                                  {String.fromCharCode(65 + ci)}. {choiceText}
                                </span>
                                {isTheCorrect && (
                                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--user-accent)', background: 'var(--user-accent-soft)', padding: '2px 8px', borderRadius: 10 }}>
                                    ✓ Correct answer
                                  </span>
                                )}
                                {isThePicked && !isTheCorrect && (
                                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--user-danger)', background: 'var(--user-danger-soft)', padding: '2px 8px', borderRadius: 10 }}>
                                    Your answer
                                  </span>
                                )}
                              </div>
                              {exp ? (
                                <p style={{ fontSize: 12.5, color: 'var(--user-text-sub)', margin: 0, lineHeight: 1.6 }}>{exp}</p>
                              ) : isTheCorrect && canExplain && q.explanation ? (
                                // Fallback sa lumang single explanation para sa mga attempt
                                // na na-save bago nagkaroon ng per-choice explanations.
                                <p style={{ fontSize: 12.5, color: 'var(--user-text-sub)', margin: 0, lineHeight: 1.6 }}>{q.explanation}</p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}