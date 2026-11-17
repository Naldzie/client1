import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Clock, FileText, Zap, ChevronRight, BarChart2, GraduationCap, ClipboardCheck, AlertTriangle, Eye, Lock, Layers } from 'lucide-react';
import { Spinner } from '../../components/ui/Feedback';
import { examApi } from '../../api/examApi';
import authApi from '../../api/authApi';
import useAuthStore from '../../auth/useAuthStore';
import useExamHistory from '../../hooks/useExamHistory';
import { GWA_WEIGHTS, PASSING_GWA, LET_CATEGORIES, computeGwa, points, fmt } from '../../utils/gwa';
import { majorsFor } from '../../utils/majors';
import apiError from '../../utils/apiError';
import { showAlert } from '../../utils/alerts';

const EXAM_TYPES = [
  {
    id:       'gened',
    label:    'General Education',
    short:    'GenEd',
    weight:   '20%',
    items:    150,
    hours:    2,
    minutes:  120,
    color:    'green',
    desc:     'Covers Communication Arts, Mathematics, Science, Social Sciences, Filipino, and Humanities.',
    topics:   ['Communication Arts', 'Mathematics', 'Science & Technology', 'Social Sciences', 'Filipino', 'Humanities & the Arts'],
    icon:     BookOpen,
  },
  {
    id:       'profed',
    label:    'Professional Education',
    short:    'ProfEd',
    weight:   '40%',
    items:    150,
    hours:    3,
    minutes:  180,
    color:    'blue',
    desc:     'Covers Child Development, Curriculum, Assessment, Teaching Principles, and the Teacher & Society.',
    topics:   ['Child & Adolescent Dev.', 'Curriculum Development', 'Assessment in Learning', 'Principles of Teaching', 'The Teacher & The School Curriculum'],
    icon:     FileText,
  },
  {
    id:       'major',
    label:    'Specialization (Major)',
    short:    'Major',
    weight:   '40%',
    items:    180,
    hours:    3,
    minutes:  180,
    color:    'purple',
    desc:     'Covers your major field.', // napapalitan ng major ng student sa baba
    topics:   [],                          // napapalitan ng major ng student sa baba
    icon:     Zap,
  },
];

const CATEGORY_MAP = { gened: 'GenEd', profed: 'ProfEd', major: 'Major' };

export default function ExamSelectionPage() {
  const navigate = useNavigate();
  const { user, updateUser } = useAuthStore();
  const { history } = useExamHistory();
  const [activeExams, setActiveExams] = useState([]);
  const [examConfig, setExamConfig] = useState(null);
  const [fetching, setFetching] = useState(true);
  const [savingMajor, setSavingMajor] = useState(false);

  const gwa = computeGwa(history || []);
  // Set na pinagkunan ng score bawat category (pinakahuling attempt) — para
  // malaman kung Set 1, Set 2 o Set 3 ang nasa Overall GWA.
  const gwaSources = LET_CATEGORIES
    .map((c) => {
      const attempt = gwa.latestByCategory?.[c];
      if (!attempt) return null;
      return attempt.setNumber ? `${c} Set ${attempt.setNumber}` : c;
    })
    .filter(Boolean);
  const myMajors = majorsFor(user?.department);
  const TIME_KEYS = { GenEd: 'genEd', ProfEd: 'profEd', Major: 'major' };
  // Ang global time limit ng admin (Exam Config) ang masusunod; kung wala, ang duration ng exam
  const timeLimitFor = (category, exam) => examConfig?.[TIME_KEYS[category]] ?? exam?.duration_minutes;

  useEffect(() => {
    async function loadData() {
      try {
        const [exams, config] = await Promise.all([
          examApi.getPublicExams(),
          examApi.getExamConfig().catch(() => null), // kahit mag-fail ang config, tuloy pa rin
        ]);
        setActiveExams(exams);
        setExamConfig(config);
      } catch (err) {
        console.error('Failed to load active exams:', err);
      } finally {
        setFetching(false);
      }
    }
    loadData();
  }, []);

  // Pagpili/pagpapalit ng major ng student
  const handlePickMajor = async (major) => {
    if (major === user?.major || savingMajor) return;
    setSavingMajor(true);
    try {
      const res = await authApi.updateProfile({ major });
      updateUser({ major: res?.major ?? major });
    } catch (err) {
      showAlert(apiError(err, 'Failed to save your major.'));
    } finally {
      setSavingMajor(false);
    }
  };

  // GenEd/ProfEd: shared sa lahat. Major: ang exam na naka-tag sa major ng student.
  // (Lumang Major exam na walang major tag ay gagamitin lang kung pasok sa department niya.)
  const findMatchingExam = (category) => {
    const matches = activeExams.filter((e) => e.category === category);
    if (category !== 'Major') return matches[0];
    return (
      matches.find((e) => e.major && e.major === user?.major) ||
      matches.find((e) => !e.major && (!e.department || e.department === 'BOTH' || e.department === user?.department))
    );
  };

  const handleStart = (exam) => {
    const category = CATEGORY_MAP[exam.id];
    const matchingExam = findMatchingExam(category);

    if (category === 'Major' && !user?.major) {
      showAlert('Please select your major first.', 'warning');
      return;
    }

    if (!matchingExam) {
      showAlert(`No active ${exam.label} exam has been published yet. Please check with your instructor.`, 'info');
      return;
    }

    // Malaya ang pagpili ng category — ang gate ng set (Set 1 ng lahat muna
    // bago ang Set 2, atbp.) ang hinihawakan ng backend (sequence_locked)
    if (matchingExam.sequence_locked && !matchingExam.attempt_in_progress) {
      showAlert(matchingExam.sequence_reason || 'This exam is not available right now.', 'info');
      return;
    }

    const attemptLimit = examConfig?.maxAttempts ?? 1;
    if (!matchingExam.attempt_in_progress && attemptLimit > 0 && (matchingExam.attempts_used ?? 0) >= attemptLimit) {
      showAlert(`You have already used your ${attemptLimit} attempt(s) for this exam.`, 'warning');
      return;
    }

    navigate('/dashboard/exam', {
      state: {
        examId:           matchingExam.id,
        examType:         exam.id,
        label:            matchingExam.title,
        short:            exam.short,
        totalItems:       matchingExam.questions.length,
        durationMin:      timeLimitFor(category, matchingExam),
        color:            exam.color,
        shuffleQuestions: examConfig?.shuffleQuestions ?? true,
      },
    });
  };

  return (
    <>
      {/* Topbar */}
      <div className="user-topbar">
        <div className="user-topbar-left">
          <h1>Take Exam</h1>
          <p>Select your exam category — full LET simulation with countdown timer</p>
        </div>
        <div className="user-topbar-right">
          <span className="user-topbar-badge">
            <Zap size={12} /> LET Simulation Mode
          </span>
        </div>
      </div>

      <div className="user-content">

        {/* ── Info Banner ── */}
        <div className="u-info-banner">
          <span className="u-info-banner-icon"><Zap size={20} /></span>
          <div>
            <p className="u-info-banner-title">LET Simulation Mode — Real Exam Conditions</p>
            <ul className="u-info-banner-list">
              <li>Timer auto-starts when you begin. Alerts at 30, 10, and 5 minutes. Exam auto-submits when time runs out.</li>
              <li>Questions are randomized.</li>
              <li>
                Each category has up to 3 sets. Set 2 of any category unlocks only after Set 1 of
                ALL categories is finished (same for Set 3). You can start GenEd, ProfEd, or your
                Major in any order.
              </li>
              <li>
                You can Save &amp; Exit and continue later — answered questions won&apos;t be shown again,
                and your score is revealed only after you answer all questions.
              </li>
            </ul>
          </div>
        </div>

        {/* ── Your Major ── */}
        {myMajors.length > 0 && (
          <div className="user-card u-section">
            <div className="user-card-body">
              <div className="u-major-head">
                <GraduationCap size={16} />
                <div className="u-eyebrow">Your Major · {user?.department}</div>
              </div>
              <div className={`u-major-note ${user?.major ? '' : 'missing'}`}>
                {user?.major
                  ? 'Your Specialization exam is based on this major. You can change it anytime.'
                  : 'Select your major to unlock the Specialization exam.'}
              </div>
              <div className="u-chips" role="group" aria-label="Choose your major">
                {myMajors.map((m) => {
                  const active = user?.major === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handlePickMajor(m)}
                      disabled={savingMajor}
                      aria-pressed={active}
                      className={`u-chip ${active ? 'active' : ''}`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── Overall GWA ── */}
        <div className="user-card u-section">
          <div className="user-card-body u-gwa-row">
            <div>
              <div className="u-eyebrow">Overall GWA</div>
              <div className="u-gwa-sub">
                GenEd 20% + ProfEd 40% + Major 40% · passing {PASSING_GWA}%
              </div>
              {gwaSources.length > 0 && (
                <div className="u-gwa-source">
                  Score from your latest attempt — {gwaSources.join(' · ')}
                </div>
              )}
            </div>
            {gwa.complete ? (
              <div className={`u-gwa-value ${gwa.passed ? 'pass' : 'fail'}`}>
                {fmt(gwa.gwa)}%
              </div>
            ) : (
              <div className="u-gwa-pending">
                Pending — still missing: <strong>{gwa.missing.join(', ')}</strong>
              </div>
            )}
          </div>
        </div>

        {/* ── Exam Cards ── */}
        <div className="exam-cards-grid">
          {EXAM_TYPES.map((baseExam) => {
            // Ang Major card ay naka-personalize sa major ng student
            const exam = baseExam.id === 'major'
              ? {
                  ...baseExam,
                  label: user?.major ? `Specialization — ${user.major}` : baseExam.label,
                  desc: user?.major
                    ? `Covers your major field: ${user.major}.`
                    : 'Select your major above to see your Specialization exam.',
                  topics: user?.major ? [user.major] : [],
                }
              : baseExam;

            const Icon = exam.icon;
            const category = CATEGORY_MAP[exam.id];
            const needsMajor = category === 'Major' && !user?.major;
            const matchingExam = needsMajor ? null : findMatchingExam(category);
            const latest = (history || []).find((h) => h.short === exam.short);
            const limit = examConfig?.maxAttempts ?? 1;
            const used = matchingExam?.attempts_used ?? 0;
            const inProgress = !!matchingExam?.attempt_in_progress;
            const locked = !!matchingExam && !inProgress && limit > 0 && used >= limit;
            const seqLocked = !!matchingExam?.sequence_locked && !inProgress && !locked;
            return (
              <div className={`exam-sel-card ${inProgress ? 'in-progress' : ''}`} key={exam.id}>
                <div className="exam-sel-card-top">
                  <div className={`exam-sel-icon ${exam.color}`}>
                    <Icon size={24} />
                  </div>
                  <div className="exam-sel-tags">
                    {inProgress && <span className="u-badge u-badge-amber">In progress</span>}
                    {locked && <span className="u-badge u-badge-neutral">Limit reached</span>}
                    {seqLocked && <span className="u-badge u-badge-neutral"><Lock size={11} /> Locked</span>}
                    {matchingExam?.set_number && (
                      <span className="u-badge u-badge-blue">
                        <Layers size={11} /> Set {matchingExam.set_number}
                        {matchingExam.set_count > 1 ? ` of ${matchingExam.set_count}` : ''}
                      </span>
                    )}
                    <span className={`exam-sel-weight ${exam.color}`}>
                      LET {exam.weight}
                    </span>
                  </div>
                </div>

                <h3 className="exam-sel-title">{exam.label}</h3>
                <p className="exam-sel-sub">{exam.desc}</p>
                {seqLocked && matchingExam.sequence_reason && (
                  <p className="exam-sel-lock-note"><Lock size={13} /> {matchingExam.sequence_reason}</p>
                )}

                <div className="exam-sel-meta">
                  <div className="exam-sel-meta-row">
                    <Clock size={14} />
                    <span>Duration: <strong>{matchingExam ? `${timeLimitFor(category, matchingExam)} min` : `${exam.hours} Hours`}</strong></span>
                  </div>
                  <div className="exam-sel-meta-row">
                    <FileText size={14} />
                    <span>Items: <strong>{matchingExam ? matchingExam.questions.length : 0} questions</strong></span>
                  </div>
                  <div className="exam-sel-meta-row">
                    <Zap size={14} />
                    <span>LET Weight: <strong>{exam.weight}</strong></span>
                  </div>
                  <div className="exam-sel-meta-row">
                    <BarChart2 size={14} />
                    <span>
                      Latest score:{' '}
                      <strong>
                        {latest
                          ? `${latest.percentage}% (× ${GWA_WEIGHTS[exam.short]} = ${fmt(points(latest.percentage, exam.short))} pts)`
                          : 'Not taken yet'}
                      </strong>
                    </span>
                  </div>
                  <div className="exam-sel-meta-row">
                    <ClipboardCheck size={14} />
                    <span>
                      Attempts: <strong>{matchingExam ? `${used} / ${limit === 0 ? '∞' : limit}` : '—'}</strong>
                    </span>
                  </div>
                </div>

                {/* Topics */}
                {exam.topics.length > 0 && (
                  <div className="exam-sel-topics">
                    <div className="u-eyebrow">Coverage Areas</div>
                    <div className="exam-sel-topics-list">
                      {exam.topics.map((t) => (
                        <span key={t} className="u-badge u-badge-neutral">{t}</span>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  className={`exam-sel-btn ${inProgress ? 'continue' : exam.color}`}
                  onClick={() => handleStart(exam)}
                  disabled={!matchingExam || locked || seqLocked}
                  aria-busy={fetching || undefined}
                >
                  {fetching && <Spinner />}
                  {fetching
                    ? 'Checking availability…'
                    : needsMajor
                      ? 'Select Your Major First'
                      : inProgress
                        ? `Continue ${exam.short} Exam`
                      : locked
                        ? 'Attempt Limit Reached'
                      : seqLocked
                        ? `${exam.short} Locked`
                      : matchingExam
                        ? `Start ${exam.short} Exam`
                        : 'Not Available Yet'}
                  {!fetching && matchingExam && !locked && !seqLocked && <ChevronRight size={15} />}
                </button>

                {/* Naubos na ang attempts: puwede pa ring tingnan ang pinakahuling resulta */}
                {locked && latest?.id && (
                  <button
                    type="button"
                    className="exam-sel-btn exam-sel-btn-results"
                    onClick={() => navigate(`/dashboard/results/${latest.id}`)}
                  >
                    <Eye size={15} /> View Results ({latest.percentage}%)
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* ── Note ── */}
        <p className="u-sel-note">
          <AlertTriangle size={14} />
          Starting an exam uses your attempt. If you Save &amp; Exit, the timer resumes where you left off when you continue.
        </p>

      </div>
    </>
  );
}