import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, RefreshCw, Users } from 'lucide-react';
import BorderGlow from './BorderGlow';
import FoldText from './FoldText';
import { supabase } from '../lib/supabase';
import {
  devotionDates,
  devotionError,
  devotionStats,
  manilaToday,
  type DevotionEntry,
  type DevotionMember,
  type DevotionOverview,
} from '../lib/devotions';
import './devotions.css';

function MemberMarks({
  member,
  entry,
  busy,
  date,
  coachName,
  completed,
  days,
  onSave,
}: {
  member: DevotionMember;
  entry?: DevotionEntry;
  busy: boolean;
  date: string;
  coachName: string;
  completed: number;
  days: number;
  onSave: (
    member: DevotionMember,
    reading: boolean,
    journal: boolean,
    revision: number,
  ) => Promise<void>;
}) {
  const [reading, setReading] = useState(entry?.reading_completed ?? false);
  const [journal, setJournal] = useState(entry?.journal_completed ?? false);
  const changed =
    reading !== (entry?.reading_completed ?? false) ||
    journal !== (entry?.journal_completed ?? false);
  const status = !entry
    ? 'Not checked'
    : entry.reading_completed && entry.journal_completed
      ? 'Complete'
      : 'Checked · incomplete';
  return (
    <tr>
      <th scope="row">
        <strong>{member.name}</strong>
        <small>
          {member.member_number} · {completed}/{days} complete this month
        </small>
        <small>Life Coach: {coachName}</small>
      </th>
      <td>
        <label className="lcdv-check">
          <input
            type="checkbox"
            checked={reading}
            disabled={busy || !member.can_record}
            onChange={(e) => setReading(e.target.checked)}
            aria-label={`Bible reading for ${member.name} on ${date}`}
          />
          <span>Bible reading</span>
        </label>
      </td>
      <td>
        <label className="lcdv-check">
          <input
            type="checkbox"
            checked={journal}
            disabled={busy || !member.can_record}
            onChange={(e) => setJournal(e.target.checked)}
            aria-label={`Journal for ${member.name} on ${date}`}
          />
          <span>Journal</span>
        </label>
      </td>
      <td>
        <span className={'lcdv-status ' + (status === 'Complete' ? 'is-complete' : '')}>
          {status}
        </span>
        {entry && (
          <>
            <small>
              Updated{' '}
              {new Intl.DateTimeFormat('en-PH', {
                timeZone: 'Asia/Manila',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              }).format(new Date(entry.updated_at))}
            </small>
            <small>Recorded by {entry.recorded_by_name ?? 'LifeCity team'}</small>
          </>
        )}
      </td>
      <td>
        {member.can_record ? (
          <button
            type="button"
            className="secondary-button"
            disabled={busy || (!!entry && !changed)}
            onClick={() => void onSave(member, reading, journal, entry?.revision ?? 0)}
          >
            <Check size={15} />
            Save marks
          </button>
        ) : (
          <small>View only</small>
        )}
      </td>
    </tr>
  );
}

export default function Devotions({ compact = false }: { compact?: boolean }) {
  const initial = manilaToday();
  const [month, setMonth] = useState(initial.slice(0, 7));
  const [date, setDate] = useState(initial);
  const [data, setData] = useState<DevotionOverview | null>(null);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [search, setSearch] = useState(''),
    [coach, setCoach] = useState('all');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [managementMember, setManagementMember] = useState(''),
    [assignment, setAssignment] = useState('');
  const sequence = useRef(0),
    alive = useRef(true);
  const scopeInitialized = useRef(false);
  const Heading = compact ? 'h2' : 'h1';
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sequence.current++;
    };
  }, []);
  async function load() {
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    const [year, number] = month.split('-').map(Number);
    const { data: result, error: failure } = await supabase.rpc('lc_devotion_overview', {
      p_year: year,
      p_month: number,
    });
    if (!alive.current || request !== sequence.current) return;
    if (failure) {
      setData(null);
      setError(devotionError(failure));
    } else if (
      !result ||
      !Array.isArray(result.roster) ||
      !Array.isArray(result.records) ||
      !Array.isArray(result.annual) ||
      !Array.isArray(result.coaches)
    ) {
      setData(null);
      setError('Unable to read the devotion overview. Please refresh.');
    } else {
      setData(result);
      if (!scopeInitialized.current) {
        scopeInitialized.current = true;
        if (result.is_coach && !result.can_manage && result.viewer_member_id)
          setCoach(result.viewer_member_id);
      }
      const days = devotionDates(month, result.today);
      setDate((old) => (days.includes(old) ? old : (days.at(-1) ?? `${month}-01`)));
    }
    setLoading(false);
  }
  useEffect(() => {
    setData(null);
    setNotice('');
    void load();
  }, [month]);
  const today = data?.today ?? initial;
  const dates = devotionDates(month, today);
  const roster = data?.roster ?? [];
  const members = useMemo(
    () =>
      roster.filter(
        (m) =>
          (includeInactive || m.status === 'active') &&
          (coach === 'all' || (coach === 'unassigned' ? !m.coach_id : m.coach_id === coach)),
      ),
    [data, coach, includeInactive],
  );
  const visible = members.filter((m) =>
    `${m.name} ${m.member_number}`.toLowerCase().includes(search.toLowerCase()),
  );
  useEffect(() => setPage(1), [search, coach, includeInactive, date]);
  const pageCount = Math.max(1, Math.ceil(visible.length / 20));
  const currentPage = Math.min(page, pageCount);
  const visiblePage = visible.slice((currentPage - 1) * 20, currentPage * 20);
  const stats = devotionStats(members, data?.records ?? [], dates);
  const selected = roster.find((m) => m.id === managementMember);
  const annual = (data?.annual ?? []).filter((r) => members.some((m) => m.id === r.member_id));
  const annualComplete = annual.reduce((sum, r) => sum + Number(r.completed), 0);
  const year = Number(month.slice(0, 4));
  const yearEnd = `${year}-12-31` < today ? `${year}-12-31` : today;
  const elapsedYearDays =
    yearEnd < `${year}-01-01`
      ? 0
      : Math.round((Date.parse(yearEnd) - Date.parse(`${year}-01-01`)) / 86400000) + 1;
  const yearPossible = elapsedYearDays * members.length;
  async function save(
    member: DevotionMember,
    reading: boolean,
    journal: boolean,
    revision: number,
  ) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { error: failure } = await supabase.rpc('lc_devotion_save', {
        p_member_id: member.id,
        p_date: date,
        p_reading: reading,
        p_journal: journal,
        p_expected_revision: revision,
      });
      if (failure) throw failure;
      await load();
      setNotice(`Saved ${member.name}’s marks for ${date}.`);
    } catch (failure) {
      setError(devotionError(failure));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function manage(action: string) {
    if (!selected) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { error: failure } = await supabase.rpc('lc_devotion_manage', {
        p_action: action,
        p_member_id: selected.id,
        p_coach_id: assignment || null,
        p_expected_coach: selected.coach_id,
      });
      if (failure) throw failure;
      await load();
      setNotice('Coaching assignments updated. Existing devotion records are preserved.');
    } catch (failure) {
      setError(devotionError(failure));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className={'lcdv-workspace' + (compact ? ' is-compact' : '')}>
      <BorderGlow as="section" className="lcdv-hero" borderRadius={22} animated>
        <div>
          <p className="eyebrow">Grow in Faith</p>
          <Heading>
            <FoldText text="Daily Devotions" />
          </Heading>
          <p>
            {data?.can_manage
              ? 'Support every Life Coach and follow the church’s devotional progress.'
              : data?.is_coach
                ? 'Check in with your members and record their daily progress.'
                : 'Your daily Bible reading and journal completion, recorded by your Life Coach.'}
          </p>
        </div>
        <BookOpen size={54} aria-hidden="true" />
      </BorderGlow>
      <section className="lcdv-surface" aria-label="Devotion reporting period">
        <div className="lcdv-filters">
          <label>
            Month
            <input
              type="month"
              value={month}
              min="2000-01"
              max={today.slice(0, 7)}
              disabled={busy}
              onChange={(e) => {
                if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) setMonth(e.target.value);
              }}
            />
          </label>
          {data && (data.can_manage || data.is_coach) && (
            <label>
              Life Coach
              <select value={coach} disabled={busy} onChange={(e) => setCoach(e.target.value)}>
                <option value="all">All visible members</option>
                {data.can_manage && <option value="unassigned">No Life Coach assigned</option>}
                {data.coaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="lcdv-check">
            <input
              type="checkbox"
              checked={includeInactive}
              disabled={busy}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            Include inactive members
          </label>
          <button
            className="secondary-button"
            disabled={loading || busy}
            onClick={() => void load()}
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
        <p className="lcdv-help">
          All dates use Manila time. A complete devotion has both marks. “Not checked” means no
          entry was recorded.
        </p>
      </section>
      {error && (
        <p className="lcdv-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="lcdv-notice" role="status">
          {notice}
        </p>
      )}
      {loading && (
        <p role="status" className="lcdv-loading">
          Loading devotional progress…
        </p>
      )}
      {data && (
        <>
          <section className="lcdv-stats" aria-label="Devotion overview">
            {[
              ['Members in view', members.length],
              ['Complete devotions', stats.complete],
              ['Completion', `${stats.percentage}%`],
              ['Not checked', stats.unchecked],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </section>
          <p className="lcdv-help">
            Month to date: {stats.reading} Bible readings · {stats.journal} journals ·{' '}
            {stats.reviewed} checked member-days of {stats.expected} possible. {year} to date:{' '}
            {annualComplete} complete of {yearPossible} possible (
            {yearPossible ? Math.round((annualComplete / yearPossible) * 100) : 0}%). Figures use
            the currently selected roster and elapsed days, including days without an entry.
          </p>
          <section className="lcdv-surface" aria-label="Daily devotion progress">
            <div className="lcdv-section-heading">
              <div>
                <h2>Daily progress</h2>
                <p>Select a day to review or record marks.</p>
              </div>
              <span className="lcdv-help">Darker teal = more complete</span>
            </div>
            <div className="lcdv-calendar">
              {dates.map((day) => {
                const daily = devotionStats(members, data.records, [day]);
                return (
                  <button
                    key={day}
                    className={'lcdv-day' + (day === date ? ' is-selected' : '')}
                    aria-pressed={day === date}
                    disabled={busy}
                    style={{ '--completion': `${daily.percentage}%` } as React.CSSProperties}
                    title={`${day}: ${daily.complete} complete, ${daily.reviewed} checked, ${members.length} members`}
                    aria-label={`${day}: ${daily.complete} of ${members.length} complete`}
                    onClick={() => setDate(day)}
                  >
                    <strong>{Number(day.slice(-2))}</strong>
                    <small>{daily.percentage}%</small>
                  </button>
                );
              })}
            </div>
            {!dates.length && <p>No elapsed days in this month.</p>}
          </section>
          <section className="lcdv-surface" aria-label="Daily completion marks">
            <div className="lcdv-section-heading">
              <div>
                <h2>{date}</h2>
                <p>Manual check-in by the Life Coach. Journal contents stay outside this app.</p>
              </div>
              <label>
                Find a member
                <input
                  type="search"
                  placeholder="Name or member number"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </div>
            <div className="lcdv-table-wrap">
              <table className="lcdv-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Bible reading</th>
                    <th>Journal</th>
                    <th>Record</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {dates.includes(date) &&
                    visiblePage.map((member) => {
                      const entry = data.records.find(
                        (r) => r.member_id === member.id && r.devotion_date === date,
                      );
                      return (
                        <MemberMarks
                          key={`${member.id}:${date}:${entry?.revision ?? 0}`}
                          member={member}
                          entry={entry}
                          date={date}
                          busy={busy || loading}
                          onSave={save}
                          coachName={
                            data.coaches.find((c) => c.id === member.coach_id)?.name ??
                            'Not assigned'
                          }
                          days={dates.length}
                          completed={devotionStats([member], data.records, dates).complete}
                        />
                      );
                    })}
                </tbody>
              </table>
            </div>
            {visible.length > 20 && (
              <nav className="lcdv-pagination" aria-label="Devotion member pages">
                <button
                  className="secondary-button"
                  disabled={busy || currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {currentPage} of {pageCount} · {visible.length} members
                </span>
                <button
                  className="secondary-button"
                  disabled={busy || currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </button>
              </nav>
            )}
            {(!visible.length || !dates.includes(date)) && (
              <p className="lcdv-empty">
                {data.is_coach
                  ? 'No members match this view. An administrator can assign members to your coaching group.'
                  : 'No members match this view.'}
              </p>
            )}
          </section>
          {data.can_manage && (
            <details className="lcdv-surface lcdv-management">
              <summary>
                <Users size={19} />
                Life Coaches and member assignments
              </summary>
              <p>
                Designate a member as a Life Coach, then assign their members. Coaches need an
                active login linked to their member profile. Each member has one Life Coach;
                changing coaches preserves past marks.
              </p>
              <div className="lcdv-filters">
                <label>
                  Member
                  <select
                    value={managementMember}
                    disabled={busy}
                    onChange={(e) => {
                      setManagementMember(e.target.value);
                      setAssignment(roster.find((m) => m.id === e.target.value)?.coach_id ?? '');
                    }}
                  >
                    <option value="">Choose a member</option>
                    {roster.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.member_number}
                      </option>
                    ))}
                  </select>
                </label>
                {selected && (
                  <>
                    <label>
                      Life Coach
                      <select
                        value={assignment}
                        disabled={busy}
                        onChange={(e) => setAssignment(e.target.value)}
                      >
                        <option value="">No Life Coach assigned</option>
                        {data.coaches
                          .filter((c) => c.id !== selected.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      className="secondary-button"
                      disabled={busy || assignment === (selected.coach_id ?? '')}
                      onClick={() => void manage('assign')}
                    >
                      Save assignment
                    </button>
                    <button
                      className="secondary-button"
                      disabled={busy}
                      onClick={() =>
                        void manage(selected.is_coach ? 'disable_coach' : 'enable_coach')
                      }
                    >
                      {selected.is_coach ? 'Remove Life Coach status' : 'Make Life Coach'}
                    </button>
                  </>
                )}
              </div>
              {selected && (
                <p className="lcdv-help">
                  {selected.name}: {selected.is_coach ? 'Life Coach' : 'Member'} ·{' '}
                  {selected.has_login ? 'Active linked login' : 'No active linked login'} ·{' '}
                  {members.filter((m) => m.coach_id === selected.id).length} assigned members in
                  this view.
                </p>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}
