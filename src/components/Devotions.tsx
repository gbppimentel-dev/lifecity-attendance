import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BookOpen,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import BorderGlow from './BorderGlow';
import FoldText from './FoldText';
import GlideSelect from './GlideSelect';
import RubberSegment from './RubberSegment';
import { supabase } from '../lib/supabase';
import { revealWorkspaceRegion } from '../lib/workspaceViewport';
import {
  buildDevotionChanges,
  devotionComplete,
  devotionDates,
  devotionError,
  devotionStats,
  manilaToday,
  type DevotionChange,
  type DevotionMember,
  type DevotionOverview,
} from '../lib/devotions';
import './devotions.css';

type View = 'team' | 'overview' | 'coaches';
type Plan =
  | {
      kind: 'marks';
      changes: DevotionChange[];
      memberNames: string[];
      dates: string[];
      complete: boolean;
      total: number;
    }
  | {
      kind: 'manage';
      action: string;
      member: DevotionMember;
      coachId: string | null;
      coachName?: string;
    };
const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const prettyDate = (date: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${date}T12:00:00Z`));
const updatedAt = (value: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));

function SearchField({
  label,
  placeholder,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="lcdv-search">
      <span>{label}</span>
      <div>
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
        {value && (
          <button
            type="button"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => onChange('')}
            disabled={disabled}
          >
            <X size={15} />
          </button>
        )}
      </div>
    </label>
  );
}

export default function Devotions({
  compact = false,
  onOpenMemberSpace,
}: {
  compact?: boolean;
  onOpenMemberSpace?: () => void;
}) {
  const initial = manilaToday();
  const [month, setMonth] = useState(initial.slice(0, 7)),
    [view, setView] = useState<View>('team');
  const [data, setData] = useState<DevotionOverview | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [plan, setPlan] = useState<Plan | null>(null),
    [planError, setPlanError] = useState('');
  const [search, setSearch] = useState(''),
    [coachFilter, setCoachFilter] = useState('all'),
    [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]),
    [selectedDates, setSelectedDates] = useState<string[]>([initial]),
    [focusDate, setFocusDate] = useState(initial),
    [complete, setComplete] = useState('complete');
  const [page, setPage] = useState(1),
    [selectedCoachId, setSelectedCoachId] = useState(''),
    [newCoachId, setNewCoachId] = useState(''),
    [assignMemberId, setAssignMemberId] = useState(''),
    [teamSearch, setTeamSearch] = useState('');
  const sequence = useRef(0),
    alive = useRef(true),
    initialized = useRef(false),
    dialog = useRef<HTMLDialogElement>(null);
  const Heading = compact ? 'h2' : 'h1';
  const membersPanel = useRef<HTMLElement>(null),
    datesPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (plan && !node.open) node.showModal();
    else if (!plan && node.open) node.close();
    if (!plan) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [plan]);
  async function load() {
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const [year, number] = month.split('-').map(Number);
      const { data: result, error: failure } = await supabase.rpc('lc_devotion_overview', {
        p_year: year,
        p_month: number,
      });
      if (!alive.current || request !== sequence.current) return;
      if (failure) throw failure;
      if (
        !result ||
        !Array.isArray(result.roster) ||
        !Array.isArray(result.records) ||
        !Array.isArray(result.coaches) ||
        !Array.isArray(result.annual)
      )
        throw new Error('Unable to load devotions. Please refresh.');
      setData(result);
      if (!result.can_manage && (view === 'coaches' || (view === 'team' && !result.is_coach)))
        setView(result.is_coach ? 'team' : 'overview');
      const available = devotionDates(month, result.today),
        last = available.at(-1) ?? `${month}-01`;
      setFocusDate((old) => (available.includes(old) ? old : last));
      setSelectedDates((old) =>
        old.some((d) => available.includes(d)) ? old.filter((d) => available.includes(d)) : [last],
      );
      if (!initialized.current) {
        initialized.current = true;
        if (!result.can_manage && !result.is_coach) setView('overview');
      }
    } catch (failure) {
      if (alive.current && request === sequence.current) {
        setData(null);
        setError(devotionError(failure));
      }
    } finally {
      if (alive.current && request === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    setData(null);
    setSelectedDates([]);
    setNotice('');
    setPlan(null);
    void load();
  }, [month]);
  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
    setSearch('');
    setStatusFilter('all');
    setNotice('');
    setError('');
  }, [view]);
  useEffect(() => setPage(1), [search, statusFilter, coachFilter]);
  const today = data?.today ?? initial,
    dates = devotionDates(month, today),
    roster = data?.roster ?? [];
  const myMembers = roster.filter(
    (m) =>
      data?.is_coach &&
      !!data.viewer_member_id &&
      m.coach_id === data.viewer_member_id &&
      m.can_record &&
      m.status === 'active',
  );
  const overviewMembers = roster.filter(
    (m) =>
      m.status === 'active' &&
      (data?.can_manage
        ? coachFilter === 'all' ||
          (coachFilter === 'unassigned' ? !m.coach_id : m.coach_id === coachFilter)
        : m.id === data?.viewer_member_id),
  );
  const members = view === 'team' ? myMembers : overviewMembers;
  const stats = devotionStats(members, data?.records ?? [], dates);
  const records = data?.records ?? [];
  const selectedMembers = myMembers.filter((m) => selectedIds.includes(m.id));
  const selectedDays = [...selectedDates].filter((d) => dates.includes(d)).sort();
  const changes = useMemo(() => {
    try {
      return buildDevotionChanges(
        myMembers,
        records,
        selectedMembers.map((m) => m.id),
        selectedDays,
        complete === 'complete',
      );
    } catch {
      return [];
    }
  }, [data, selectedIds, selectedDates, month, complete]);
  const visible = members
    .filter((m) =>
      `${m.name} ${m.member_number}`.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .filter((m) => {
      const entry = records.find((r) => r.member_id === m.id && r.devotion_date === focusDate);
      return (
        statusFilter === 'all' ||
        (statusFilter === 'complete' ? devotionComplete(entry) : !devotionComplete(entry))
      );
    });
  const pageCount = Math.max(1, Math.ceil(visible.length / 12)),
    currentPage = Math.min(page, pageCount),
    visiblePage = visible.slice((currentPage - 1) * 12, currentPage * 12);
  const selectedCoach = roster.find(
    (m) => m.id === (selectedCoachId || data?.coaches[0]?.id) && m.is_coach,
  );
  const coachMembers = roster.filter((m) => m.coach_id === selectedCoach?.id);
  const coachName = (id: string | null) =>
    data?.coaches.find((c) => c.id === id)?.name ?? 'Not assigned';
  const years = Array.from({ length: Number(today.slice(0, 4)) - 1999 }, (_, i) =>
    String(Number(today.slice(0, 4)) - i),
  );
  function changeMonth(next: string) {
    if (next > today.slice(0, 7)) next = today.slice(0, 7);
    if (next >= '2000-01' && next !== month) setMonth(next);
  }
  function moveMonth(amount: number) {
    const [y, m] = month.split('-').map(Number),
      next = new Date(Date.UTC(y, m - 1 + amount, 1));
    changeMonth(next.toISOString().slice(0, 7));
  }
  function selectDay(day: string) {
    if (view === 'team')
      setSelectedDates((old) => (old.includes(day) ? old.filter((d) => d !== day) : [...old, day]));
    else setFocusDate(day);
  }
  function toggleMember(id: string) {
    setSelectedIds((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  }
  function review(
    memberIds = selectedMembers.map((m) => m.id),
    days = selectedDays,
    done = complete === 'complete',
  ) {
    try {
      const batch = buildDevotionChanges(myMembers, records, memberIds, days, done);
      if (!batch.length) {
        setNotice('These devotions already have the selected status.');
        return;
      }
      if (batch.length > 1000) {
        setError('Choose fewer members or dates. You can update up to 1,000 devotions at a time.');
        return;
      }
      setPlanError('');
      setPlan({
        kind: 'marks',
        changes: batch,
        memberNames: myMembers.filter((m) => memberIds.includes(m.id)).map((m) => m.name),
        dates: [...days].sort(),
        complete: done,
        total: memberIds.length * days.length,
      });
    } catch (failure) {
      setError(devotionError(failure));
    }
  }
  function reviewManagement(action: string, member: DevotionMember, coachId: string | null = null) {
    setPlanError('');
    setPlan({
      kind: 'manage',
      action,
      member,
      coachId,
      coachName: coachId ? coachName(coachId) : undefined,
    });
  }
  async function confirmPlan() {
    if (!plan) return;
    setBusy(true);
    setError('');
    setPlanError('');
    setNotice('');
    try {
      if (plan.kind === 'marks') {
        const { error: failure } = await supabase.rpc('lc_devotion_bulk_save', {
          p_changes: plan.changes,
        });
        if (failure) throw failure;
        setNotice(
          `Saved ${plan.changes.length} devotion ${plan.changes.length === 1 ? 'update' : 'updates'}.`,
        );
      } else {
        const { error: failure } = await supabase.rpc('lc_devotion_manage', {
          p_action: plan.action,
          p_member_id: plan.member.id,
          p_coach_id: plan.coachId,
          p_expected_coach: plan.member.coach_id,
        });
        if (failure) throw failure;
        if (plan.action === 'enable_coach') {
          setSelectedCoachId(plan.member.id);
          setNewCoachId('');
        }
        setAssignMemberId('');
        setNotice(
          plan.action === 'assign'
            ? 'Member assignment updated. Previous devotion records are preserved.'
            : 'Life Coach designation updated.',
        );
      }
      setPlan(null);
      await load();
    } catch (failure) {
      setPlanError(devotionError(failure));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const annualTotal = (data?.annual ?? [])
    .filter((r) => members.some((m) => m.id === r.member_id))
    .reduce((sum, r) => sum + Number(r.completed), 0);
  const disableActions = busy || loading;
  const renderCalendar = (multi: boolean) => {
    const [year, number] = month.split('-').map(Number),
      count = new Date(Date.UTC(year, number, 0)).getUTCDate(),
      offset = new Date(Date.UTC(year, number - 1, 1)).getUTCDay();
    return (
      <div
        className="lcdv-calendar"
        aria-label={multi ? 'Select devotion dates' : 'Devotion progress calendar'}
      >
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <span className="lcdv-weekday" key={d}>
            {d}
          </span>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <span key={`blank-${i}`} aria-hidden="true" />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, '0')}`,
            future = day > today,
            daily = devotionStats(members, records, [day]);
          const selected = multi ? selectedDays.includes(day) : focusDate === day;
          return (
            <button
              type="button"
              key={day}
              className={'lcdv-day' + (selected ? ' is-selected' : '')}
              disabled={disableActions || future}
              aria-pressed={selected}
              aria-label={`${multi ? 'Select' : 'View'} ${prettyDate(day)}`}
              title={
                future ? 'Future date' : `${daily.complete} of ${members.length} devotions complete`
              }
              style={{ '--completion': `${daily.percentage}%` } as CSSProperties}
              onClick={() => selectDay(day)}
            >
              <strong>{i + 1}</strong>
              {multi ? (
                selected ? (
                  <Check size={12} />
                ) : (
                  <span />
                )
              ) : (
                <small>{future ? '—' : `${daily.percentage}%`}</small>
              )}
            </button>
          );
        })}
      </div>
    );
  };
  const renderPeriod = () => (
    <div className="lcdv-period">
      <button
        className="lcdv-icon-button"
        type="button"
        aria-label="Previous month"
        disabled={disableActions || month === '2000-01'}
        onClick={() => moveMonth(-1)}
      >
        <ChevronLeft size={19} />
      </button>
      <div>
        <span className="lcdv-field-label">Month</span>
        <GlideSelect
          ariaLabel="Devotion month"
          searchPlaceholder="Search months…"
          value={month.slice(5)}
          options={monthNames.map((label, i) => ({
            value: String(i + 1).padStart(2, '0'),
            label,
            disabled: `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}` > today.slice(0, 7),
          }))}
          onChange={(v) => changeMonth(`${month.slice(0, 4)}-${v}`)}
          disabled={disableActions}
          size="lg"
        />
      </div>
      <div>
        <span className="lcdv-field-label">Year</span>
        <GlideSelect
          ariaLabel="Devotion year"
          searchPlaceholder="Search years…"
          value={month.slice(0, 4)}
          options={years}
          onChange={(v) => changeMonth(`${v}-${month.slice(5)}`)}
          disabled={disableActions}
          size="lg"
        />
      </div>
      <button
        className="lcdv-icon-button"
        type="button"
        aria-label="Next month"
        disabled={disableActions || month === today.slice(0, 7)}
        onClick={() => moveMonth(1)}
      >
        <ChevronRight size={19} />
      </button>
    </div>
  );
  return (
    <div className={'lcdv-workspace' + (compact ? ' is-compact' : '')}>
      <BorderGlow as="section" className="lcdv-hero" borderRadius={22} animated>
        <div>
          <p className="eyebrow">Grow in Faith</p>
          <Heading>
            <FoldText text="Daily Devotions" />
          </Heading>
          <p>Follow up with your members. Keep a simple record of their daily devotions.</p>
        </div>
        <div className="lcdv-hero-tools">
          <BookOpen size={40} aria-hidden="true" />
          <button
            type="button"
            className="lcdv-icon-button"
            aria-label="Refresh devotions"
            title="Refresh devotions"
            disabled={disableActions}
            onClick={() => void load()}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </BorderGlow>
      {data && (
        <div className="lcdv-tabs">
          <RubberSegment
            variant="tabs"
            ariaLabel="Devotion workspace"
            value={view}
            disabled={busy}
            onChange={(v) => setView(v as View)}
            size="lg"
            equalSlots={false}
            items={[
              ...(data.can_manage || data.is_coach
                ? [{ value: 'team', label: 'My Members', icon: <Users size={17} /> }]
                : []),
              {
                value: 'overview',
                label: data.can_manage ? (
                  <>
                    <span className="lcdv-long-label">Church Overview</span>
                    <span className="lcdv-short-label">Overview</span>
                  </>
                ) : (
                  'My Progress'
                ),
                icon: <ClipboardCheck size={17} />,
              },
              ...(data.can_manage
                ? [{ value: 'coaches', label: 'Life Coaches', icon: <UserPlus size={17} /> }]
                : []),
            ]}
          />
        </div>
      )}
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
      {loading && !data && (
        <p className="lcdv-loading" role="status">
          Loading your devotion workspace…
        </p>
      )}
      {data && (
        <>
          {view === 'overview' && (
            <section className="lcdv-toolbar" aria-label="Devotion reporting month">
              {renderPeriod()}
              <button
                className="secondary-button"
                type="button"
                disabled={disableActions}
                onClick={() => void load()}
              >
                <RefreshCw size={16} />
                Refresh
              </button>
            </section>
          )}
          {view === 'team' && (
            <>
              <div className="lcdv-intro">
                <div>
                  <h2>
                    My Members <span>{myMembers.length}</span>
                  </h2>
                  <p>
                    Record devotions for the members assigned to you. Select several members and
                    dates to update them together.
                  </p>
                </div>
                <span className="lcdv-access">
                  <ShieldCheck size={15} />
                  Your assigned members only
                </span>
              </div>
              {!myMembers.length ? (
                <section className="lcdv-surface lcdv-empty">
                  <Users size={35} />
                  <h3>
                    {!data.viewer_member_id
                      ? 'Connect your member profile'
                      : !data.is_coach
                        ? 'Your Life Coach workspace'
                        : 'No members assigned yet'}
                  </h3>
                  <p>
                    {!data.viewer_member_id
                      ? 'Your login needs a linked member profile before you can coach a group. Open My Member Space to request a connection.'
                      : !data.is_coach
                        ? 'Once you are designated as a Life Coach and members are assigned to you, your group will appear here.'
                        : 'Members assigned to your Life Coach profile will appear here. Your own devotion progress stays in the overview.'}
                  </p>
                  <div className="lcdv-actions">
                    {!data.viewer_member_id && onOpenMemberSpace && (
                      <button className="primary-button" onClick={onOpenMemberSpace}>
                        Open My Member Space
                      </button>
                    )}
                    {data.can_manage && (
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setView('coaches');
                          if (data.viewer_member_id) {
                            if (data.is_coach) setSelectedCoachId(data.viewer_member_id);
                            else setNewCoachId(data.viewer_member_id);
                          }
                        }}
                      >
                        {data.viewer_member_id ? 'Set up my coaching group' : 'Set up Life Coaches'}
                      </button>
                    )}
                  </div>
                  {data.can_manage && (
                    <small>
                      Owner and Admin access lets you manage coaches and view church progress. It
                      does not grant completion access to other groups.
                    </small>
                  )}
                </section>
              ) : (
                <>
                  <div className="lcdv-editor">
                    <section className="lcdv-surface" ref={membersPanel}>
                      <div className="lcdv-section-heading">
                        <div>
                          <p className="eyebrow">Step 1</p>
                          <h3>Choose members</h3>
                        </div>
                        <span className="lcdv-count">{selectedMembers.length} selected</span>
                      </div>
                      <SearchField
                        label="Search my members"
                        placeholder="Search names or member numbers…"
                        value={search}
                        onChange={setSearch}
                        disabled={disableActions}
                      />
                      <div className="lcdv-selection-actions">
                        <button
                          type="button"
                          disabled={disableActions || !visible.length}
                          onClick={() =>
                            setSelectedIds([
                              ...new Set([...selectedIds, ...visible.map((m) => m.id)]),
                            ])
                          }
                        >
                          Select all {visible.length} matches
                        </button>
                        <button
                          type="button"
                          disabled={disableActions || !selectedIds.length}
                          onClick={() => setSelectedIds([])}
                        >
                          Clear selection
                        </button>
                      </div>
                      {selectedMembers.length > 0 && (
                        <button
                          className="secondary-button lcdv-step-jump"
                          type="button"
                          onClick={() => revealWorkspaceRegion(datesPanel.current, 'start')}
                        >
                          {selectedMembers.length} selected · Choose dates <ArrowRight size={16} />
                        </button>
                      )}
                      <div className="lcdv-member-list">
                        {visiblePage.map((member) => {
                          const completeDays = devotionStats([member], records, dates).complete,
                            selectedComplete = devotionStats(
                              [member],
                              records,
                              selectedDays,
                            ).complete;
                          return (
                            <label
                              key={member.id}
                              className={
                                'lcdv-member-choice' +
                                (selectedIds.includes(member.id) ? ' is-selected' : '')
                              }
                            >
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(member.id)}
                                disabled={disableActions}
                                onChange={() => toggleMember(member.id)}
                                aria-label={`Select ${member.name}`}
                              />
                              <span>
                                <strong>{member.name}</strong>
                                <small>
                                  {member.member_number} · {completeDays}/{dates.length} devotions
                                  complete this month
                                </small>
                                <span className="lcdv-progress-track">
                                  <span
                                    style={{
                                      width: `${dates.length ? (completeDays / dates.length) * 100 : 0}%`,
                                    }}
                                  />
                                </span>
                                {selectedDays.length > 0 && (
                                  <small>
                                    {selectedComplete} of {selectedDays.length} selected{' '}
                                    {selectedDays.length === 1 ? 'date' : 'dates'} already complete
                                  </small>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {!visible.length && (
                        <p className="lcdv-empty-copy">
                          No members match “{search}”. Try a name or member number.
                        </p>
                      )}
                      {pageCount > 1 && (
                        <div className="lcdv-pagination">
                          <button
                            className="secondary-button"
                            disabled={disableActions || currentPage === 1}
                            onClick={() => setPage(currentPage - 1)}
                          >
                            Previous
                          </button>
                          <span>
                            {currentPage} / {pageCount}
                          </span>
                          <button
                            className="secondary-button"
                            disabled={disableActions || currentPage === pageCount}
                            onClick={() => setPage(currentPage + 1)}
                          >
                            Next
                          </button>
                        </div>
                      )}
                    </section>
                    <section className="lcdv-surface lcdv-date-panel" ref={datesPanel}>
                      <div className="lcdv-section-heading">
                        <div>
                          <p className="eyebrow">Step 2</p>
                          <h3>Choose dates</h3>
                        </div>
                        <span className="lcdv-count">{selectedDays.length} selected</span>
                      </div>
                      {renderPeriod()}
                      <p className="lcdv-help">
                        Choose one day or several. Only past and current dates can be marked.
                      </p>
                      <div className="lcdv-date-shortcuts">
                        <button
                          disabled={disableActions || !dates.includes(today)}
                          onClick={() => setSelectedDates([today])}
                        >
                          Today
                        </button>
                        <button
                          disabled={disableActions || !dates.length}
                          onClick={() => setSelectedDates(dates.slice(-7))}
                        >
                          Last 7 days
                        </button>
                        <button
                          disabled={disableActions || !dates.length}
                          onClick={() => setSelectedDates(dates)}
                        >
                          Entire month
                        </button>
                        <button
                          disabled={disableActions || !selectedDays.length}
                          onClick={() => setSelectedDates([])}
                        >
                          Clear dates
                        </button>
                      </div>
                      {renderCalendar(true)}
                      <div className="lcdv-apply">
                        <p className="eyebrow">Step 3</p>
                        <h3>Update devotions</h3>
                        <div>
                          <span className="lcdv-field-label">Set selected devotions to</span>
                          <GlideSelect
                            ariaLabel="Devotion completion status"
                            value={complete}
                            options={[
                              { value: 'complete', label: 'Devotion complete' },
                              { value: 'incomplete', label: 'Not complete' },
                            ]}
                            onChange={setComplete}
                            disabled={disableActions}
                            size="lg"
                          />
                        </div>
                        <p>
                          <strong>
                            {selectedMembers.length}{' '}
                            {selectedMembers.length === 1 ? 'member' : 'members'}
                          </strong>{' '}
                          ×{' '}
                          <strong>
                            {selectedDays.length} {selectedDays.length === 1 ? 'date' : 'dates'}
                          </strong>
                          <span>
                            {selectedMembers.length * selectedDays.length} devotions selected
                          </span>
                        </p>
                        {changes.length > 1000 ? (
                          <p className="lcdv-error">
                            Select fewer members or dates. The limit is 1,000 updates at once.
                          </p>
                        ) : !selectedMembers.length || !selectedDays.length ? (
                          <p className="lcdv-help">
                            Choose at least one member and date to continue.
                          </p>
                        ) : changes.length === 0 ? (
                          <p className="lcdv-help">
                            All selected devotions already have this status.
                          </p>
                        ) : (
                          <p className="lcdv-help">
                            {changes.length} {changes.length === 1 ? 'update' : 'updates'} to
                            review. Existing matching marks are kept.
                          </p>
                        )}
                        <button
                          type="button"
                          className="primary-button"
                          disabled={disableActions || !changes.length || changes.length > 1000}
                          onClick={() => review()}
                        >
                          <CheckCircle2 size={18} />
                          Review {changes.length || ''}{' '}
                          {changes.length === 1 ? 'update' : 'updates'}
                        </button>
                      </div>
                    </section>
                  </div>
                </>
              )}
            </>
          )}
          {view === 'overview' && (
            <>
              <div className="lcdv-intro">
                <div>
                  <h2>{data.can_manage ? 'Church Overview' : 'My Progress'}</h2>
                  <p>
                    {data.can_manage
                      ? 'Review devotional progress across the church. Completion updates are made in each coach’s My Members workspace.'
                      : 'Your Life Coach records your devotion completion. This is your personal progress.'}
                  </p>
                </div>
                <span className="lcdv-access">
                  <ShieldCheck size={15} />
                  View only
                </span>
              </div>
              {data.can_manage && (
                <section className="lcdv-toolbar">
                  <div className="lcdv-filter">
                    <span className="lcdv-field-label">View a coaching group</span>
                    <GlideSelect
                      ariaLabel="Overview Life Coach"
                      value={coachFilter}
                      searchable
                      searchPlaceholder="Search Life Coaches…"
                      options={[
                        { value: 'all', label: 'All active members' },
                        { value: 'unassigned', label: 'Members without a Life Coach' },
                        ...data.coaches.map((c) => ({ value: c.id, label: c.name })),
                      ]}
                      onChange={setCoachFilter}
                      disabled={disableActions}
                      size="lg"
                    />
                  </div>
                </section>
              )}
              <section className="lcdv-stats" aria-label="Devotion overview">
                {[
                  ['Members in view', members.length],
                  ['Devotions complete', stats.complete],
                  ['Completion this month', `${stats.percentage}%`],
                ].map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </section>
              <p className="lcdv-help">
                {stats.reviewed} of {stats.expected} member-days recorded this month ·{' '}
                {stats.unchecked} not recorded · {annualTotal} devotions complete in{' '}
                {month.slice(0, 4)}. Percentages use the current active roster and elapsed days; no
                entry means not recorded.
              </p>
              <div className="lcdv-overview-grid">
                <section className="lcdv-surface">
                  <div className="lcdv-section-heading">
                    <div>
                      <h3>Progress by day</h3>
                      <p>Choose a date to review the records below.</p>
                    </div>
                  </div>
                  {renderCalendar(false)}
                </section>
                <section className="lcdv-surface lcdv-summary">
                  <BookOpen size={30} />
                  <h3>{prettyDate(focusDate)}</h3>
                  <strong>
                    {devotionStats(members, records, [focusDate]).complete} / {members.length}
                  </strong>
                  <p>members with a complete devotion</p>
                  <p className="lcdv-help">
                    Each member’s assigned Life Coach records one completion mark per day.
                  </p>
                </section>
              </div>
              <section className="lcdv-surface">
                <div className="lcdv-section-heading">
                  <div>
                    <h3>Member records · {prettyDate(focusDate)}</h3>
                    <p>Read-only records for the group in view.</p>
                  </div>
                </div>
                <div className="lcdv-record-filters">
                  <SearchField
                    label="Search member records"
                    placeholder="Search names or member numbers…"
                    value={search}
                    onChange={setSearch}
                  />
                  <div className="lcdv-filter">
                    <span className="lcdv-field-label">Completion</span>
                    <GlideSelect
                      ariaLabel="Filter devotion records"
                      value={statusFilter}
                      options={[
                        { value: 'all', label: 'All records' },
                        { value: 'complete', label: 'Devotion complete' },
                        { value: 'incomplete', label: 'Not complete or not recorded' },
                      ]}
                      onChange={setStatusFilter}
                      size="lg"
                    />
                  </div>
                </div>
                <div className="lcdv-record-list">
                  {visiblePage.map((member) => {
                    const entry = records.find(
                      (r) => r.member_id === member.id && r.devotion_date === focusDate,
                    );
                    return (
                      <article className="lcdv-record" key={member.id}>
                        <div>
                          <strong>{member.name}</strong>
                          <small>
                            {member.member_number} · Life Coach: {coachName(member.coach_id)}
                          </small>
                        </div>
                        <span
                          className={
                            'lcdv-status' + (devotionComplete(entry) ? ' is-complete' : '')
                          }
                        >
                          {!entry
                            ? 'Not recorded'
                            : devotionComplete(entry)
                              ? 'Devotion complete'
                              : 'Not complete'}
                        </span>
                        {entry && (
                          <small>
                            Recorded by {entry.recorded_by_name ?? 'Life Coach'} ·{' '}
                            {updatedAt(entry.updated_at)}
                          </small>
                        )}
                      </article>
                    );
                  })}
                </div>
                {!visible.length && (
                  <p className="lcdv-empty-copy">No member records match this view.</p>
                )}
                {pageCount > 1 && (
                  <div className="lcdv-pagination">
                    <button
                      className="secondary-button"
                      disabled={currentPage === 1}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      Previous
                    </button>
                    <span>
                      Page {currentPage} of {pageCount}
                    </span>
                    <button
                      className="secondary-button"
                      disabled={currentPage === pageCount}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {view === 'coaches' && data.can_manage && (
            <>
              <div className="lcdv-intro">
                <div>
                  <h2>Life Coaches</h2>
                  <p>
                    First designate a coach, then assign their members. Completion access follows
                    the assigned group.
                  </p>
                </div>
                <span className="lcdv-access">
                  <ShieldCheck size={15} />
                  Owner & Admin setup
                </span>
              </div>
              <section className="lcdv-surface">
                <div className="lcdv-section-heading">
                  <div>
                    <p className="eyebrow">Add a coach</p>
                    <h3>Who will lead a group?</h3>
                    <p>
                      Choose an existing member. Their login must be linked to that profile to
                      record devotions.
                    </p>
                  </div>
                </div>
                <div className="lcdv-add-coach">
                  <GlideSelect
                    ariaLabel="Member to designate as Life Coach"
                    value={newCoachId}
                    placeholder="Choose a member to make a Life Coach…"
                    searchable
                    searchPlaceholder="Search member names or numbers…"
                    options={roster
                      .filter((m) => !m.is_coach)
                      .map((m) => ({
                        value: m.id,
                        label: `${m.name} · ${m.member_number}`,
                        tag: m.has_login ? 'Linked login' : 'Login not linked',
                      }))}
                    onChange={setNewCoachId}
                    disabled={disableActions}
                    size="lg"
                  />
                  <button
                    className="primary-button"
                    disabled={disableActions || !newCoachId}
                    onClick={() => {
                      const m = roster.find((m) => m.id === newCoachId);
                      if (m) reviewManagement('enable_coach', m);
                    }}
                  >
                    <UserPlus size={17} />
                    Add Life Coach
                  </button>
                </div>
              </section>
              {!data.coaches.length ? (
                <section className="lcdv-surface lcdv-empty">
                  <Users size={34} />
                  <h3>No Life Coaches yet</h3>
                  <p>
                    Add the first coach above. Then select their name to start assigning members.
                  </p>
                </section>
              ) : (
                <div className="lcdv-coach-layout">
                  <section className="lcdv-surface">
                    <div className="lcdv-section-heading">
                      <div>
                        <h3>Choose a Life Coach</h3>
                        <p>
                          {data.coaches.length} {data.coaches.length === 1 ? 'coach' : 'coaches'}{' '}
                          available
                        </p>
                      </div>
                    </div>
                    <div className="lcdv-coach-list">
                      {data.coaches.map((c) => {
                        const count = roster.filter((m) => m.coach_id === c.id).length;
                        return (
                          <button
                            type="button"
                            key={c.id}
                            aria-pressed={selectedCoach?.id === c.id}
                            onClick={() => {
                              setSelectedCoachId(c.id);
                              setAssignMemberId('');
                              setTeamSearch('');
                            }}
                            className={selectedCoach?.id === c.id ? 'is-selected' : ''}
                          >
                            <span className="lcdv-avatar">
                              {c.name
                                .split(' ')
                                .slice(0, 2)
                                .map((n) => n[0])
                                .join('')}
                            </span>
                            <span>
                              <strong>{c.name}</strong>
                              <small>
                                {count} assigned {count === 1 ? 'member' : 'members'}
                              </small>
                            </span>
                            <ChevronRight size={18} />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                  {selectedCoach && (
                    <section className="lcdv-surface">
                      <div className="lcdv-section-heading">
                        <div>
                          <p className="eyebrow">Manage group</p>
                          <h3>{selectedCoach.name}</h3>
                          <p>
                            {selectedCoach.has_login
                              ? 'Active login linked to this member.'
                              : 'No active linked login. Ask the Owner to connect this member’s login in Accounts.'}
                          </p>
                        </div>
                        <span className="lcdv-count">
                          {coachMembers.length} {coachMembers.length === 1 ? 'member' : 'members'}
                        </span>
                      </div>
                      <div className="lcdv-assignment">
                        <span className="lcdv-field-label">Add a member to this group</span>
                        <GlideSelect
                          ariaLabel="Member to assign to coach"
                          value={assignMemberId}
                          placeholder={`Find a member for ${selectedCoach.name.split(' ')[0]}’s group…`}
                          searchable
                          searchPlaceholder="Search member names or numbers…"
                          options={roster
                            .filter(
                              (m) => m.id !== selectedCoach.id && m.coach_id !== selectedCoach.id,
                            )
                            .map((m) => ({
                              value: m.id,
                              label: `${m.name} · ${m.member_number}`,
                              tag: m.coach_id ? `With ${coachName(m.coach_id)}` : 'Unassigned',
                            }))}
                          onChange={setAssignMemberId}
                          disabled={disableActions}
                          size="lg"
                        />
                        <button
                          className="primary-button"
                          disabled={disableActions || !assignMemberId}
                          onClick={() => {
                            const m = roster.find((m) => m.id === assignMemberId);
                            if (m) reviewManagement('assign', m, selectedCoach.id);
                          }}
                        >
                          Assign member
                        </button>
                      </div>
                      <SearchField
                        label="Search this coaching group"
                        placeholder="Find an assigned member…"
                        value={teamSearch}
                        onChange={setTeamSearch}
                      />
                      <div className="lcdv-record-list">
                        {coachMembers
                          .filter((m) =>
                            `${m.name} ${m.member_number}`
                              .toLowerCase()
                              .includes(teamSearch.toLowerCase()),
                          )
                          .map((m) => (
                            <article className="lcdv-record" key={m.id}>
                              <div>
                                <strong>{m.name}</strong>
                                <small>
                                  {m.member_number}
                                  {m.status !== 'active' ? ' · Inactive' : ''}
                                </small>
                              </div>
                              <button
                                className="lcdv-text-button"
                                disabled={disableActions}
                                onClick={() => reviewManagement('assign', m, null)}
                              >
                                Remove from group
                              </button>
                            </article>
                          ))}
                      </div>
                      {!coachMembers.length && (
                        <p className="lcdv-empty-copy">
                          No members assigned yet. Use the search selector above to add the first
                          member.
                        </p>
                      )}
                      <div className="lcdv-remove-coach">
                        <button
                          className="secondary-button"
                          disabled={disableActions || coachMembers.length > 0}
                          onClick={() => reviewManagement('disable_coach', selectedCoach)}
                        >
                          Remove Life Coach designation
                        </button>
                        {coachMembers.length > 0 && (
                          <small>
                            Reassign or remove this coach’s members first. Existing devotion records
                            are always preserved.
                          </small>
                        )}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
      <dialog
        ref={dialog}
        className="lcdv-confirm"
        aria-labelledby="lcdv-confirm-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) setPlan(null);
        }}
      >
        {plan && (
          <>
            <header>
              <span className="lcdv-confirm-icon">
                {plan.kind === 'marks' ? <ClipboardCheck size={24} /> : <Users size={24} />}
              </span>
              <button
                type="button"
                className="lcdv-icon-button"
                aria-label="Close update review"
                disabled={busy}
                onClick={() => setPlan(null)}
              >
                <X size={20} />
              </button>
            </header>
            <h2 id="lcdv-confirm-title">
              {plan.kind === 'marks'
                ? 'Review devotion updates'
                : plan.action === 'enable_coach'
                  ? 'Add Life Coach?'
                  : plan.action === 'disable_coach'
                    ? 'Remove Life Coach designation?'
                    : plan.coachId
                      ? 'Assign member to this coach?'
                      : 'Remove member from group?'}
            </h2>
            {plan.kind === 'marks' ? (
              <>
                <p>
                  Mark <strong>{plan.changes.length} devotions</strong> as{' '}
                  <strong>{plan.complete ? 'complete' : 'not complete'}</strong>.
                </p>
                <dl>
                  <div>
                    <dt>Members</dt>
                    <dd>{plan.memberNames.join(', ')}</dd>
                  </div>
                  <div>
                    <dt>Dates · Manila time</dt>
                    <dd>{plan.dates.map(prettyDate).join(' · ')}</dd>
                  </div>
                </dl>
                {plan.total > plan.changes.length && (
                  <p className="lcdv-help">
                    {plan.total - plan.changes.length} selected devotions already match and will be
                    kept.
                  </p>
                )}
                <p className="lcdv-help">
                  The entire update is saved together. If a member’s assignment or any record has
                  changed, nothing in this update will be saved.
                </p>
              </>
            ) : (
              <>
                <p>
                  <strong>{plan.member.name}</strong>
                  {plan.action === 'enable_coach' ? (
                    ' will become a Life Coach. They can record devotions once members are assigned and their login is linked.'
                  ) : plan.action === 'disable_coach' ? (
                    ' will no longer be a Life Coach. Their previous devotion records will be preserved.'
                  ) : plan.coachId ? (
                    <>
                      {' '}
                      will be assigned to <strong>{plan.coachName}</strong>.
                      {plan.member.coach_id
                        ? ' Their previous coach will lose completion access.'
                        : ''}
                    </>
                  ) : (
                    ' will no longer be assigned to a Life Coach.'
                  )}
                </p>
                {plan.action === 'assign' && (
                  <p className="lcdv-help">Past devotion records stay unchanged.</p>
                )}
              </>
            )}
            {planError && (
              <p className="lcdv-error" role="alert">
                {planError}
              </p>
            )}
            <footer>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => setPlan(null)}
                autoFocus
              >
                Go back
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => void confirmPlan()}
              >
                {busy
                  ? 'Saving…'
                  : plan.kind === 'marks'
                    ? `Save ${plan.changes.length} ${plan.changes.length === 1 ? 'update' : 'updates'}`
                    : 'Confirm change'}
              </button>
            </footer>
          </>
        )}
      </dialog>
    </div>
  );
}
