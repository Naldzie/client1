import { useState, useEffect } from 'react';
import { BarChart2, Download, TrendingUp, Users, CheckCircle, Clock } from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import { createReport, loadLogo, statBoxes, section, table, note, finish, toneFor, longDate } from '../../utils/pdfReport';
import { reportApi } from '../../api/reportApi';
import { showAlert } from '../../utils/alerts';
import { PageLoader } from '../../components/ui/Feedback';

export default function ReportsPage() {
  const { user } = useAuthStore();
  const [summary, setSummary] = useState(null);
  const [examStats, setExamStats] = useState([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    async function loadReports() {
      try {
        const data = await reportApi.getReports();
        setSummary(data.summary);
        setExamStats(data.exam_stats);
      } catch (err) {
        console.error('Failed to load reports:', err);
      } finally {
        setFetching(false);
      }
    }
    loadReports();
  }, []);

  const handleExportPDF = async () => {
    try {
      const logo = await loadLogo();
      const ctx = createReport({
        logo,
        title: 'Student Monitor Report',
        subtitle: `Generated ${longDate()}`,
        meta: [
          ['Scope', user?.department ? `${user.department} Department` : 'All departments'],
          ['Prepared by', user?.name || 'Administrator'],
          ['Exams covered', String(examStats.length)],
        ],
      });

      section(ctx, 'Summary');
      if (summary) {
        const avg = Number(summary.avg_score) || 0;
        statBoxes(ctx, [
          { label: 'Submissions', value: String(summary.total_submissions ?? 0), sub: 'All exam attempts' },
          { label: 'Average score', value: `${summary.avg_score ?? 0}%`, sub: 'Across all exams', tone: toneFor(avg) },
          { label: 'Active students', value: String(summary.active_students ?? 0), sub: 'With at least one attempt' },
          { label: 'Avg. duration', value: `${summary.avg_duration_minutes ?? 0} min`, sub: 'Per attempt' },
        ]);
      } else {
        note(ctx, 'No summary available.');
      }

      section(ctx, 'Exam Performance Summary', `${examStats.length} exam${examStats.length === 1 ? '' : 's'}`);
      table(ctx, [
        { header: 'Exam', width: 62, bold: true },
        { header: 'Submissions', width: 26, align: 'right' },
        { header: 'Avg. score', width: 24, align: 'right', bold: true, toneOf: (r) => toneFor(parseFloat(r[2])).fg },
        { header: 'Pass rate', width: 22, align: 'right' },
        { header: 'Avg. duration', width: 44, align: 'right' },
      ], examStats.map((row) => [
        String(row.exam),
        String(row.submissions),
        `${row.avg_score}%`,
        `${row.pass_rate}%`,
        String(row.avg_duration),
      ]), { empty: 'No submissions yet.' });

      note(ctx, 'Scores are percentages of correct answers. Pass rate is the share of attempts that reached the 75% passing mark.');

      finish(ctx, 'EduAssess-student-monitor-report.pdf');
    } catch (err) {
      console.error('PDF export failed:', err);
      showAlert('Could not create the PDF. Please try again.');
    }
  };

  if (fetching) {
    return <PageLoader area="admin" title="Student Monitor" label="Loading reports…" stats={4} />;
  }

  const summaryStats = summary ? [
    { label: 'Total Submissions', value: String(summary.total_submissions), icon: CheckCircle, color: 'green' },
    { label: 'Avg. Score',        value: `${summary.avg_score}%`,          icon: TrendingUp,  color: 'blue'  },
    { label: 'Active Students',   value: String(summary.active_students),  icon: Users,       color: 'purple'},
    { label: 'Avg. Duration',     value: `${summary.avg_duration_minutes}m`, icon: Clock,     color: 'amber' },
  ] : [];

  return (
    <>
      {/* Topbar */}
      <div className="admin-topbar">
        <div className="topbar-left">
          <h1>Student Monitor</h1>
          <p>Performance analytics and submission summaries</p>
        </div>
        <div className="topbar-right">
          <button className="btn btn-secondary btn-sm" onClick={handleExportPDF}>
            <Download size={13} /> Export PDF
          </button>
        </div>
      </div>

      <div className="admin-content">

        {/* Summary Stats */}
        <div className="stats-grid" style={{ marginBottom: 20 }}>
          {summaryStats.map(({ label, value, icon: Icon, color }) => (
            <div className="stat-card" key={label}>
              <div className="stat-card-header">
                <span className="stat-card-label">{label}</span>
                <div className={`stat-card-icon ${color}`}><Icon size={16} /></div>
              </div>
              <div className="stat-card-value">{value}</div>
            </div>
          ))}
        </div>

        {/* Exam Performance Table */}
        <div className="admin-card">
          <div className="admin-card-header">
            <div>
              <h3>Exam Performance Summary</h3>
              <p>Per-exam breakdown of submissions, scores, and pass rates</p>
            </div>
            <div className="stat-card-icon blue"><BarChart2 size={15} /></div>
          </div>

          <div className="table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Exam</th>
                <th>Submissions</th>
                <th>Avg. Score</th>
                <th>Pass Rate</th>
                <th>Avg. Duration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {examStats.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--admin-text-sub)' }}>
                    No submissions yet.
                  </td>
                </tr>
              ) : (
                examStats.map((row) => (
                  <tr key={row.exam}>
                    <td style={{ fontWeight: 600, fontSize: 13 }}>{row.exam}</td>
                    <td>{row.submissions}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{
                          height: 6, width: 80, background: 'var(--admin-border)',
                          borderRadius: 4, overflow: 'hidden'
                        }}>
                          <div style={{
                            height: '100%', width: `${row.avg_score}%`,
                            background: 'var(--admin-accent)', borderRadius: 4
                          }} />
                        </div>
                        <span style={{ fontSize: 12, fontWeight: 600 }}>{row.avg_score}%</span>
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${row.pass_rate >= 75 ? 'badge-success' : 'badge-warning'}`}>
                        {row.pass_rate}%
                      </span>
                    </td>
                    <td style={{ color: 'var(--admin-text-sub)', fontSize: 13 }}>{row.avg_duration}</td>
                    <td>
                      <span className="badge badge-neutral">Completed</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>

          <div className="save-bar">
            <p>Data reflects all submissions to date. Export for full records.</p>
          </div>
        </div>
      </div>
    </>
  );
}