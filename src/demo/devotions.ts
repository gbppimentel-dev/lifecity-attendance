import type { DemoRow, DemoState } from './types';
import { devotionDates, manilaToday } from '../lib/devotions';

function fail(message: string, code = 'P0001'): never {
  throw Object.assign(new Error(message), { code });
}

export function devotionRpc(
  state: DemoState,
  a: DemoRow,
  name: string,
  p: DemoRow,
  now: number,
): DemoRow {
  const admin = ['owner', 'admin'].includes(a.role) && a.status === 'active';
  if (a.status !== 'active') fail('Active account required', '42501');
  const coaches = state.tables.devotion_coaches,
    assignments = state.tables.devotion_assignments,
    entries = state.tables.devotion_entries;
  const isCoach = coaches.some((c) => c.member_id === a.member_id);
  const today = manilaToday(new Date(now));
  if (name === 'lc_devotion_overview') {
    if (
      !Number.isInteger(p.p_year) ||
      p.p_year < 2000 ||
      p.p_year > 2100 ||
      !Number.isInteger(p.p_month) ||
      p.p_month < 1 ||
      p.p_month > 12
    )
      fail('Choose a valid year and month');
    const month = `${p.p_year}-${String(p.p_month).padStart(2, '0')}`;
    const dates = new Set(devotionDates(month, today));
    const roster = state.tables.members
      .filter(
        (m) =>
          admin ||
          m.id === a.member_id ||
          (isCoach && assignments.some((d) => d.member_id === m.id && d.coach_id === a.member_id)),
      )
      .map((m) => ({
        id: m.id,
        member_number: m.member_number,
        name: `${m.first_name} ${m.last_name}`,
        status: m.status,
        coach_id: assignments.find((d) => d.member_id === m.id)?.coach_id ?? null,
        assigned_at: assignments.find((d) => d.member_id === m.id)?.assigned_at ?? null,
        is_coach: coaches.some((c) => c.member_id === m.id),
        has_login: state.tables.accounts.some((c) => c.member_id === m.id && c.status === 'active'),
        can_record:
          isCoach && assignments.some((d) => d.member_id === m.id && d.coach_id === a.member_id),
      }))
      .sort((x, y) => x.name.localeCompare(y.name));
    const ids = new Set(roster.map((m) => m.id));
    const annual = roster
      .map((m) => {
        const rows = entries.filter(
          (e) =>
            e.member_id === m.id &&
            e.devotion_date >= `${p.p_year}-01-01` &&
            e.devotion_date <= `${p.p_year}-12-31` &&
            e.devotion_date <= today,
        );
        return {
          member_id: m.id,
          reviewed: rows.length,
          reading: rows.filter((e) => e.reading_completed).length,
          journal: rows.filter((e) => e.journal_completed).length,
          completed: rows.filter((e) => e.reading_completed && e.journal_completed).length,
        };
      })
      .filter((r) => r.reviewed);
    return {
      today,
      can_manage: admin,
      is_coach: isCoach,
      viewer_member_id: a.member_id,
      roster,
      coaches: coaches
        .filter(
          (c) =>
            admin || c.member_id === a.member_id || roster.some((m) => m.coach_id === c.member_id),
        )
        .map((c) => {
          const m = state.tables.members.find((m) => m.id === c.member_id)!;
          return { id: m.id, name: `${m.first_name} ${m.last_name}` };
        }),
      records: entries
        .filter((e) => ids.has(e.member_id) && dates.has(e.devotion_date))
        .map((e) => {
          const account = state.tables.accounts.find((u) => u.user_id === e.recorded_by);
          const person = state.tables.members.find((m) => m.id === account?.member_id);
          return {
            ...e,
            recorded_by_name: person
              ? `${person.first_name} ${person.last_name}`
              : account?.role === 'owner'
                ? 'Owner'
                : account?.role === 'admin'
                  ? 'Administrator'
                  : 'Former account',
          };
        }),
      annual,
    };
  }
  if (name === 'lc_devotion_bulk_save') {
    if (!isCoach || !a.member_id)
      fail('Only an active linked Life Coach may record devotions', '42501');
    const changes = p.p_changes;
    if (!Array.isArray(changes) || changes.length < 1 || changes.length > 1000)
      fail('Choose between 1 and 1000 member-days per update');
    const keys = new Set<string>();
    for (const item of changes) {
      if (
        !item ||
        typeof item.member_id !== 'string' ||
        typeof item.devotion_date !== 'string' ||
        typeof item.complete !== 'boolean' ||
        !Number.isInteger(item.expected_revision) ||
        item.expected_revision < 0
      )
        fail('Each devotion needs a member, date, completion status and current revision');
      const key = `${item.member_id}:${item.devotion_date}`;
      if (keys.has(key)) fail('The same member and date cannot appear twice');
      keys.add(key);
    }
    const beforeEntries = structuredClone(entries),
      beforeAudit = structuredClone(state.tables.devotion_audit);
    try {
      const records = [...changes]
        .sort((x, y) =>
          `${x.member_id}:${x.devotion_date}`.localeCompare(`${y.member_id}:${y.devotion_date}`),
        )
        .map((item) =>
          devotionRpc(
            state,
            a,
            'lc_devotion_save',
            {
              p_member_id: item.member_id,
              p_date: item.devotion_date,
              p_reading: item.complete,
              p_journal: item.complete,
              p_expected_revision: item.expected_revision,
            },
            now,
          ),
        );
      return { records, count: records.length };
    } catch (error) {
      state.tables.devotion_entries = beforeEntries;
      state.tables.devotion_audit = beforeAudit;
      throw error;
    }
  }
  const member = state.tables.members.find((m) => m.id === p.p_member_id);
  if (!member) fail('Member no longer exists');
  const assignment = assignments.find((d) => d.member_id === member.id);
  const before =
    name === 'lc_devotion_manage'
      ? assignment
      : entries.find((e) => e.member_id === member.id && e.devotion_date === p.p_date);
  const previous = before ? structuredClone(before) : null;
  let result: DemoRow | null = null;
  if (name === 'lc_devotion_manage') {
    if (!admin) fail('Administrator access required', '42501');
    if (p.p_action === 'enable_coach') {
      if (coaches.some((c) => c.member_id === member.id)) return { changed: false };
      coaches.push({ member_id: member.id, created_at: new Date(now).toISOString() });
      result = { is_coach: true };
    } else if (p.p_action === 'disable_coach') {
      if (assignments.some((d) => d.coach_id === member.id))
        fail('Reassign this coach’s members before removing Life Coach status');
      const index = coaches.findIndex((c) => c.member_id === member.id);
      if (index < 0) return { changed: false };
      coaches.splice(index, 1);
      result = { is_coach: false };
    } else if (p.p_action === 'assign') {
      if ((assignment?.coach_id ?? null) !== (p.p_expected_coach ?? null))
        fail('Assignment changed. Refresh before saving.', '40001');
      if (p.p_coach_id === member.id) fail('Choose a different coach for this member');
      if (p.p_coach_id && !coaches.some((c) => c.member_id === p.p_coach_id))
        fail('Selected Life Coach is no longer available');
      if ((assignment?.coach_id ?? null) === (p.p_coach_id ?? null)) return { changed: false };
      if (assignment) assignments.splice(assignments.indexOf(assignment), 1);
      if (p.p_coach_id) {
        result = {
          member_id: member.id,
          coach_id: p.p_coach_id,
          assigned_at: new Date(now).toISOString(),
        };
        assignments.push(result);
      }
    } else fail('Unknown coaching action');
  } else if (name === 'lc_devotion_save') {
    if (!isCoach || !assignment || assignment.coach_id !== a.member_id)
      fail('You may only record devotions for your assigned members', '42501');
    if (
      typeof p.p_date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(p.p_date) ||
      !devotionDates(p.p_date.slice(0, 7), today).includes(p.p_date) ||
      p.p_date < '2000-01-01' ||
      typeof p.p_reading !== 'boolean' ||
      typeof p.p_journal !== 'boolean' ||
      !Number.isInteger(p.p_expected_revision) ||
      p.p_expected_revision < 0
    )
      fail('Choose a past or current date and both completion marks');
    if ((before?.revision ?? 0) !== p.p_expected_revision)
      fail('This record changed. Refresh before saving.', '40001');
    if (
      before &&
      before.reading_completed === p.p_reading &&
      before.journal_completed === p.p_journal
    )
      return before;
    result = {
      member_id: member.id,
      devotion_date: p.p_date,
      reading_completed: p.p_reading,
      journal_completed: p.p_journal,
      recorded_by: a.user_id,
      coach_id: assignment?.coach_id ?? null,
      updated_at: new Date(now).toISOString(),
      revision: (before?.revision ?? 0) + 1,
    };
    if (before) entries.splice(entries.indexOf(before), 1);
    entries.push(result);
  } else fail('Unknown devotion action');
  state.tables.devotion_audit.push({
    actor_id: a.user_id,
    member_id: member.id,
    action: p.p_action ?? 'save_marks',
    before_value: previous,
    after_value: result,
    created_at: new Date(now).toISOString(),
  });
  return name === 'lc_devotion_manage' ? { changed: true } : result!;
}
