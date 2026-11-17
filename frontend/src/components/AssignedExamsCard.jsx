// frontend/src/components/AssignedExamsCard.jsx
// Student dashboard: ang kasalukuyang set bawat category at status.
// Antas-antas ang unlock: kailangan munang matapos ang Set 1 ng LAHAT ng
// category bago mag-unlock ang Set 2 (at ang Set 2 ng lahat bago ang Set 3).
// Malaya ang pagpili ng category (GenEd / ProfEd / Major).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, ChevronRight, Clock, Lock, PlayCircle, Hourglass } from 'lucide-react';
import { examApi } from '../api/examApi';

const CATEGORY_BADGE = {
  GenEd:  'u-badge u-badge-success',
  ProfEd: 'u-badge u-badge-blue',
  Major:  'u-badge u-badge-purple',
};

function statusOf(entry) {
  if (entry.completed) return { key: 'done', label: 'Completed', icon: CheckCircle };
  if (!entry.exam) return { key: 'none', label: 'Not published yet', icon: Hourglass };
  if (entry.in_progress) return { key: 'progress', label: 'In progress', icon: Clock };
  if (entry.locked) return { key: 'locked', label: 'Locked', icon: Lock };
  return { key: 'ready', label: 'Available', icon: PlayCircle };
}

export default function AssignedExamsCard() {
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    examApi.getExamPlan()
      .then((data) => setPlan(data?.categories || []))
      .catch(() => setFailed(true));
  }, []);

  if (failed || (plan && plan.length === 0)) return null;

  return (
    <div className="user-card u-section">
      <div className="user-card-header">
        <div>
          <h3>My Assigned Exams</h3>
          <p>Set 2 unlocks only after Set 1 of every category is finished (same for Set 3) · you can start GenEd, ProfEd, or Major in any order</p>
        </div>
      </div>

      <div className="user-card-body">
        {!plan ? (
          <div className="u-assigned-loading">Loading your assigned exams…</div>
        ) : (
          <ol className="u-assigned-list">
            {plan.map((entry, i) => {
              const status = statusOf(entry);
              const Icon = status.icon;
              const canOpen = entry.exam && !entry.locked && !entry.completed;
              return (
                <li key={entry.category} className={`u-assigned-item ${status.key}`}>
                  <span className="u-assigned-step">{i + 1}</span>
                  <div className="u-assigned-main">
                    <div className="u-assigned-tags">
                      <span className={CATEGORY_BADGE[entry.category] || 'u-badge u-badge-neutral'}>{entry.category}</span>
                      {entry.set_number && (
                        <span className="u-badge u-badge-neutral">
                          Set {entry.set_number}{entry.set_count > 1 ? ` of ${entry.set_count}` : ''}
                        </span>
                      )}
                    </div>
                    <div className="u-assigned-title">
                      {entry.exam ? entry.exam.title : entry.label}
                    </div>
                    <div className="u-assigned-meta">
                      {entry.exam
                        ? `${entry.exam.question_count} questions`
                        : 'Your instructor has not published this exam yet.'}
                      {entry.locked && entry.locked_reason ? ` · ${entry.locked_reason}` : ''}
                    </div>
                  </div>
                  <span className={`u-assigned-status ${status.key}`}>
                    <Icon size={13} /> {status.label}
                  </span>
                  {canOpen && (
                    <button
                      type="button"
                      className="exam-btn exam-btn-secondary u-assigned-action"
                      onClick={() => navigate('/dashboard/selection')}
                    >
                      {entry.in_progress ? 'Continue' : 'Start'} <ChevronRight size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
