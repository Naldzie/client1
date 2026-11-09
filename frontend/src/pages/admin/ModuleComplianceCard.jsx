// frontend/src/pages/admin/ModuleComplianceCard.jsx
// Admin: ilang review module na ang na-upload ng bawat instructor (para ma-monitor ang compliance).
import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import notificationsApi from '../../api/notificationsApi';
import { formatExamDate } from '../../utils/formatDate';

export default function ModuleComplianceCard({ refreshKey = 0 }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    notificationsApi.moduleCompliance()
      .then((res) => { setData(res); setFailed(false); })
      .catch(() => setFailed(true));
  }, [refreshKey]);

  if (failed) return null;

  return (
    <div className="admin-card" style={{ marginTop: 20 }}>
      <div className="admin-card-header">
        <div>
          <h3>Instructor Module Compliance</h3>
          <p>
            {data
              ? `${data.with_uploads} of ${data.total} instructor(s) have uploaded review modules`
              : 'Loading…'}
          </p>
        </div>
      </div>

      {data && data.instructors.length === 0 ? (
        <div className="empty-state">
          <ClipboardCheck size={36} />
          <p>No instructors in your scope yet.</p>
        </div>
      ) : data && (
        <div className="table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Instructor</th>
                <th>Department</th>
                <th>Modules Uploaded</th>
                <th>Last Upload</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.instructors.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{row.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--admin-text-muted)' }}>
                      {row.email}{row.major ? ` · ${row.major}` : ''}
                    </div>
                  </td>
                  <td style={{ fontSize: 12.5 }}>{row.department || '—'}</td>
                  <td style={{ fontSize: 13, fontWeight: 600 }}>{row.modules_count}</td>
                  <td style={{ fontSize: 12, color: 'var(--admin-text-muted)' }}>
                    {row.last_upload ? formatExamDate(row.last_upload) : '—'}
                  </td>
                  <td>
                    {row.modules_count > 0
                      ? <span className="badge badge-success">Complied</span>
                      : <span className="badge badge-warning">No uploads yet</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
