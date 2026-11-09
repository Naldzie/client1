import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Layers, CheckCircle, Clock, Zap, Award, AlertCircle, BarChart2, ChevronRight } from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import useExamHistory from '../../hooks/useExamHistory';
import { LET_CATEGORIES, GWA_WEIGHTS, PASSING_GWA, computeGwa, fmt } from '../../utils/gwa';
import { PageLoader, EmptyState } from '../../components/ui/Feedback';
import AssignedExamsCard from '../../components/AssignedExamsCard';
import { formatExamDate } from '../../utils/formatDate';

const CATEGORY_BADGE = {
  GenEd:  'u-badge u-badge-success',
  ProfEd: 'u-badge u-badge-blue',
  Major:  'u-badge u-badge-purple',
};

const scoreColor = (s) => s >= 80 ? 'var(--user-accent)' : s >= 70 ? 'var(--user-amber)' : 'var(--user-danger)';

// Classifies a subject's average score into a performance tier for the profile card.
function performanceLevel(pct) {
  if (pct >= 80) return { label: 'Strong', color: 'var(--user-accent)', bg: 'var(--user-accent-soft)' };
  if (pct >= 60) return { label: 'Average', color: 'var(--user-amber)', bg: 'var(--user-amber-soft)' };
  return { label: 'Needs Improvement', color: 'var(--user-danger)', bg: 'var(--user-danger-soft)' };
}

export default function UserDashboard() {
  const { user } = useAuthStore();
  const navigate  = useNavigate();
  const [greeting, setGreeting] = useState('');
  const { history, loading, getSubjectSummary } = useExamHistory();

  useEffect(() => {
    const h = new Date().getHours();
    setGreeting(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
  }, []);

  // ── Real data derived from exam history ──────────────────────────────────
  const subjectSummary = getSubjectSummary();
  const subjectRows = Object.entries(subjectSummary)
    .map(([subject, s]) => ({ subject, ...s }))
    .sort((a, b) => b.percentage - a.percentage);

  const strongest = subjectRows[0];
  const weakest    = subjectRows.length > 1 ? subjectRows[subjectRows.length - 1] : null;

  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const attemptsThisWeek = history.filter((h) => new Date(h.date).getTime() > sevenDaysAgo).length;
  // Inalis ang "Avg. Score" (lahat ng category) — nakakalito kapag marami nang attempt.
  // Ilang category (GenEd/ProfEd/Major) na ang natapos.
  const categoriesDone = LET_CATEGORIES.filter((cat) => history.some((h) => h.short === cat)).length;

  const STATS = [
    { label: 'Exams Taken',       value: String(history.length),                sub: `${attemptsThisWeek} this week`, icon: ClipboardList, color: 'blue'   },
    { label: 'Categories Done',   value: `${categoriesDone} / ${LET_CATEGORIES.length}`, sub: 'GenEd → ProfEd → Major', icon: Layers,        color: 'green'  },
    { label: 'Modules Completed', value: '8',                                   sub: 'of 24 total',                   icon: CheckCircle,   color: 'purple' },
    { label: 'Study Time',        value: '14h',                                 sub: 'Total logged',                  icon: Clock,         color: 'amber'  },
  ];

  const recentScores = history.slice(0, 5).map((h) => ({
    exam: h.label,
    score: h.percentage,
    date: formatExamDate(h.date),
    category: h.short,
  }));

  // Weighted GWA: GenEd 20% + ProfEd 40% + Major 40%, passing 75%
  const letStanding = computeGwa(history);

  if (loading) {
    return <PageLoader area="user" title="Student Dashboard" label="Loading your dashboard…" stats={4} />;
  }

  return (
    <>
      {/* Topbar */}
      <div className="user-topbar">
        <div className="user-topbar-left">
          <h1>Student Dashboard</h1>
          <p>{greeting}, {user?.name?.split(' ')[0] || 'Student'} — keep pushing for that LET! 💪</p>
        </div>
        <div className="user-topbar-right">
          <span className="user-topbar-badge">
            <span style={{ width: 7, height: 7, background: 'var(--user-accent)', borderRadius: '50%', display: 'inline-block' }} />
            Student{user?.department ? ` · ${user.department}` : ''}
          </span>
        </div>
      </div>

      <div className="user-content">

        {/* ── Stats ── */}
        <div className="user-stats-grid">
          {STATS.map(({ label, value, sub, icon: Icon, color }) => (
            <div className="user-stat-card" key={label}>
              <div className="user-stat-head">
                <span className="user-stat-label">{label}</span>
                <div className={`user-stat-icon ${color}`}><Icon size={15} /></div>
              </div>
              <div className="user-stat-value">{value}</div>
              <div className="user-stat-sub">{sub}</div>
            </div>
          ))}
        </div>

        {/* ── Assigned sets + unlock status ── */}
        <AssignedExamsCard />

        {/* ── Overall GWA ── */}
        <div className="user-card u-section">
          <div className="user-card-header">
            <div>
              <h3>Overall LET Standing</h3>
              <p>GWA = GenEd 20% + ProfEd 40% + Major 40% · passing {PASSING_GWA}%</p>
            </div>
          </div>

          <div className="user-card-body">
            {!letStanding.complete ? (
              <div className="u-callout amber">
                <AlertCircle size={18} className="u-callout-icon" />
                <div className="u-callout-body">
                  <p className="u-callout-title">Standing not yet available</p>
                  <p className="u-callout-text">
                    Take a simulation for each of the three LET areas to see your overall GWA. Still missing:{' '}
                    <strong>{letStanding.missing.join(', ')}</strong>.
                  </p>
                </div>
                <button type="button" className="exam-btn exam-btn-secondary u-callout-action" onClick={() => navigate('/dashboard/selection')}>
                  Take an exam <ChevronRight size={14} />
                </button>
              </div>
            ) : (
              <>
                <div className={`u-callout lg ${letStanding.passed ? 'green' : 'danger'}`} style={{ marginBottom: 18 }}>
                  {letStanding.passed
                    ? <Award size={26} className="u-callout-icon" />
                    : <AlertCircle size={26} className="u-callout-icon" />}
                  <div className="u-callout-body">
                    <p className="u-callout-title tone">
                      {letStanding.passed ? 'Passing Standing' : 'Not Passing Yet'}
                    </p>
                    <p className="u-callout-text">
                      {letStanding.passed
                        ? `GWA of ${fmt(letStanding.gwa)}% — weighted GenEd 20%, ProfEd 40%, Major 40%.`
                        : letStanding.failedAreas.length > 0
                          ? `${letStanding.failedAreas.join(' and ')} ${letStanding.failedAreas.length > 1 ? 'are' : 'is'} below the 50% minimum — this fails the standing regardless of GWA.`
                          : `GWA is ${fmt(letStanding.gwa)}%, below the required ${PASSING_GWA}%.`}
                    </p>
                  </div>
                  <div className="u-callout-figure">
                    <div className="u-callout-figure-num">{fmt(letStanding.gwa)}%</div>
                    <div className="u-callout-figure-label">Overall GWA</div>
                  </div>
                </div>

                <div className="u-area-grid">
                  {LET_CATEGORIES.map((cat) => {
                    const attempt = letStanding.latestByCategory[cat];
                    const isFailingArea = attempt.percentage < 50;
                    return (
                      <div key={cat} className={`u-area-card ${isFailingArea ? 'failing' : ''}`}>
                        <div className="u-area-card-head">
                          <span className={CATEGORY_BADGE[cat]}>{cat}</span>
                          {isFailingArea && <span className="u-area-flag">Below 50%</span>}
                        </div>
                        <div className="u-area-pct">{attempt.percentage}%</div>
                        <div className="u-area-meta">× {GWA_WEIGHTS[cat]} = {fmt(letStanding.weighted[cat])} pts</div>
                        <div className="u-area-meta">
                          {formatExamDate(attempt.date, { year: false })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* ── Performance Profile ── */}
        <div className="user-card u-section">
          <div className="user-card-header">
            <div>
              <h3>Performance Profile</h3>
              <p>Where you're strong and where to focus, based on all {history.length} past attempt{history.length === 1 ? '' : 's'}</p>
            </div>
          </div>

          {subjectRows.length === 0 ? (
            <EmptyState icon={BarChart2} title="No exam attempts yet">
              Take an exam to start building your performance profile — strongest subjects and focus areas will appear here.
            </EmptyState>
          ) : (
            <div className="user-card-body">
              {/* Highlight callouts */}
              <div className={`u-highlight-grid ${weakest ? 'two' : ''}`}>
                <div className="u-callout green">
                  <Award size={20} className="u-callout-icon" />
                  <div className="u-callout-body">
                    <div className="u-eyebrow">Strongest Subject</div>
                    <div className="u-callout-title">{strongest.subject} — {strongest.percentage}%</div>
                  </div>
                </div>
                {weakest && (
                  <div className="u-callout danger">
                    <AlertCircle size={20} className="u-callout-icon" />
                    <div className="u-callout-body">
                      <div className="u-eyebrow">Focus Area</div>
                      <div className="u-callout-title">{weakest.subject} — {weakest.percentage}%</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Per-subject breakdown */}
              <div className="u-subject-list">
                {subjectRows.map(({ subject, correct, total, percentage, attempts }) => {
                  const level = performanceLevel(percentage);
                  return (
                    <div key={subject}>
                      <div className="user-subject-head u-subject-head">
                        <div className="u-subject-name">
                          <span>{subject}</span>
                          <span className="u-level-pill" style={{ color: level.color, background: level.bg }}>
                            {level.label}
                          </span>
                        </div>
                        <span className="u-subject-meta">
                          {correct}/{total} correct · {attempts} attempt{attempts === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="u-bar" role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100} aria-label={`${subject} score`}>
                        <div className="u-bar-fill" style={{ width: `${percentage}%`, background: level.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="user-two-col">

          {/* ── Recent Scores ── */}
          <div className="user-card">
            <div className="user-card-header">
              <div>
                <h3>Recent Exam Scores</h3>
                <p>Your latest assessment results</p>
              </div>
            </div>
            {recentScores.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No exams taken yet" compact>
                Your latest scores will be listed here after your first simulation.
              </EmptyState>
            ) : (
              <div className="table-scroll">
              <table className="user-table">
                <thead>
                  <tr>
                    <th>Exam</th>
                    <th>Category</th>
                    <th>Score</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentScores.map((r, i) => (
                    <tr key={i}>
                      <td style={{ fontWeight: 600, fontSize: 13 }}>{r.exam}</td>
                      <td><span className={CATEGORY_BADGE[r.category] || 'u-badge u-badge-blue'}>{r.category}</span></td>
                      <td>
                        <span style={{ fontWeight: 800, fontSize: 14, color: scoreColor(r.score) }}>
                          {r.score}%
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--user-text-muted)' }}>{r.date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>

          {/* ── LET Sim Highlight ── */}
          <div className="user-card u-sim-card">
            <div className="u-sim-body">
              <div className="u-sim-kicker">
                <span className="u-sim-kicker-icon"><Zap size={18} /></span>
                LET Simulation Mode
              </div>

              <div>
                <h3 className="u-sim-title">Experience the Real Exam</h3>
                <p className="u-sim-text">
                  Full LET simulation with countdown timer, auto-submit, and real exam conditions. Timed alerts at 30, 10, and 5 minutes remaining.
                </p>
              </div>

              <div className="u-sim-list">
                {[
                  { label: 'GenEd',  detail: '150 items · 2 Hours',  tone: 'green' },
                  { label: 'ProfEd', detail: '150 items · 3 Hours',  tone: 'blue' },
                  { label: 'Major',  detail: '150 items · 3 Hours',  tone: 'purple' },
                ].map(({ label, detail, tone }) => (
                  <div key={label} className="u-sim-row">
                    <span className={`u-sim-dot ${tone}`} />
                    <span className="u-sim-row-label">{label}</span>
                    <span className="u-sim-row-detail">{detail}</span>
                  </div>
                ))}
              </div>

              <button type="button" className="exam-btn u-sim-cta" onClick={() => navigate('/dashboard/selection')}>
                <Zap size={15} /> Start LET Simulation <ChevronRight size={15} />
              </button>
            </div>
          </div>

        </div>
      </div>
    </>
  );
}
