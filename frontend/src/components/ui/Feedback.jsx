// 📁 frontend/src/components/ui/Feedback.jsx
// Shared loading at empty states para sa lahat ng panel (student, instructor, admin).
// Ang kulay ay galing sa --ui-* tokens (styles/app-ui.css) kaya tugma sa role,
// department accent at light/dark theme.

// Topbar/content classnames ng bawat panel
const AREA = {
  user:  { topbar: 'user-topbar', left: 'user-topbar-left', content: 'user-content', stats: 'user-stats-grid' },
  inst:  { topbar: 'inst-topbar', left: 'inst-topbar-left', content: 'inst-content', stats: 'inst-stats-grid' },
  admin: { topbar: 'admin-topbar', left: 'topbar-left', content: 'admin-content', stats: 'stats-grid' },
};

export function Spinner({ size = 'md', className = '' }) {
  return <span className={`ui-spinner ${size === 'lg' ? 'lg' : ''} ${className}`.trim()} aria-hidden="true" />;
}

/** Spinner + label, para sa loading sa loob ng card o buong screen (fill). */
export function InlineLoader({ label = 'Loading…', fill = false }) {
  return (
    <div className={`ui-inline-loader ${fill ? 'fill' : ''}`.trim()} role="status" aria-live="polite">
      <Spinner size={fill ? 'lg' : 'md'} />
      <span>{label}</span>
    </div>
  );
}

/** Skeleton rows (hal. habang naglo-load ang laman ng table/list). */
export function SkeletonRows({ rows = 5, avatar = false }) {
  return (
    <div className="ui-skel-rows" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="ui-skel-row" key={i}>
          {avatar && <span className="ui-skel ui-skel-avatar" />}
          <div className="ui-skel-lines">
            <span className="ui-skel ui-skel-line" style={{ width: `${55 - (i % 3) * 10}%` }} />
            <span className="ui-skel ui-skel-line" style={{ width: `${30 + (i % 2) * 12}%`, height: 10 }} />
          </div>
          <span className="ui-skel ui-skel-line" style={{ width: 64, height: 20, borderRadius: 999 }} />
        </div>
      ))}
    </div>
  );
}

/**
 * Buong-page skeleton — kapalit ng dating "Loading..." na text.
 * Ipinapakita pa rin ang topbar (title) para hindi tumalon ang layout pagka-load.
 *  area:  'user' | 'inst' | 'admin'
 *  stats: ilang stat-card skeleton (0 = wala)
 *  rows:  ilang row sa skeleton card
 */
export function PageLoader({ area = 'user', title = '', label = 'Loading…', stats = 0, rows = 5, avatar = false }) {
  const cls = AREA[area] || AREA.user;
  return (
    <>
      <div className={cls.topbar}>
        <div className={cls.left}>
          <h1>{title || <span className="ui-skel ui-skel-title" style={{ width: 160, display: 'inline-block' }} />}</h1>
          <p>{label}</p>
        </div>
      </div>
      <div className={cls.content} role="status" aria-live="polite" aria-busy="true">
        <span className="ui-sr-only">{label}</span>
        {stats > 0 && (
          <div className={stats === 3 ? 'ui-skel-stats three' : 'ui-skel-stats'} aria-hidden="true">
            {Array.from({ length: stats }, (_, i) => (
              <div className="ui-skel-card" key={i}>
                <div className="ui-skel-head">
                  <span className="ui-skel ui-skel-line" style={{ width: '45%', height: 10 }} />
                  <span className="ui-skel ui-skel-icon" />
                </div>
                <span className="ui-skel ui-skel-value" />
                <span className="ui-skel ui-skel-line" style={{ width: '60%', height: 10 }} />
              </div>
            ))}
          </div>
        )}
        <div className="ui-skel-card" aria-hidden="true" style={{ padding: 0 }}>
          <div className="ui-skel-card-head">
            <span className="ui-skel ui-skel-title" />
            <span className="ui-skel ui-skel-line" style={{ width: '25%', height: 10, marginTop: 10 }} />
          </div>
          <SkeletonRows rows={rows} avatar={avatar} />
        </div>
      </div>
    </>
  );
}

/** Empty state: icon sa soft circle + title + paliwanag + optional action. */
export function EmptyState({ icon: Icon, title, children, action, compact = false }) {
  return (
    <div className={`ui-empty ${compact ? 'compact' : ''}`.trim()}>
      {Icon && <span className="ui-empty-icon" aria-hidden="true"><Icon /></span>}
      {title && <p className="ui-empty-title">{title}</p>}
      {children && <p className="ui-empty-text">{children}</p>}
      {action && <div className="ui-empty-action">{action}</div>}
    </div>
  );
}

/** Empty state sa loob ng <tbody>. */
export function TableEmptyRow({ colSpan, ...props }) {
  return (
    <tr className="ui-table-empty">
      <td colSpan={colSpan}><EmptyState compact {...props} /></td>
    </tr>
  );
}
