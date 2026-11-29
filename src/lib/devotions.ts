export type DevotionMember = {
  id: string;
  member_number: string;
  name: string;
  status: string;
  coach_id: string | null;
  assigned_at: string | null;
  is_coach: boolean;
  has_login: boolean;
  can_record: boolean;
};
export type DevotionEntry = {
  member_id: string;
  devotion_date: string;
  reading_completed: boolean;
  journal_completed: boolean;
  recorded_by: string | null;
  coach_id: string | null;
  updated_at: string;
  revision: number;
  recorded_by_name?: string;
};
export type DevotionOverview = {
  today: string;
  can_manage: boolean;
  is_coach: boolean;
  viewer_member_id: string | null;
  roster: DevotionMember[];
  coaches: { id: string; name: string }[];
  records: DevotionEntry[];
  annual: {
    member_id: string;
    reviewed: number;
    reading: number;
    journal: number;
    completed: number;
  }[];
};

export type DevotionChange = {
  member_id: string;
  devotion_date: string;
  complete: boolean;
  expected_revision: number;
};

export function devotionComplete(entry?: DevotionEntry) {
  return !!entry?.reading_completed && !!entry?.journal_completed;
}

export function buildDevotionChanges(
  members: DevotionMember[],
  records: DevotionEntry[],
  selectedIds: string[],
  dates: string[],
  complete: boolean,
): DevotionChange[] {
  const uniqueIds = [...new Set(selectedIds)],
    uniqueDates = [...new Set(dates)].sort();
  const selected = uniqueIds.map((id) => members.find((m) => m.id === id));
  if (selected.some((m) => !m?.can_record))
    throw new Error(
      'You can only update members assigned to you. Refresh your group before continuing.',
    );
  return selected.flatMap((member) =>
    uniqueDates.flatMap((date) => {
      const entry = records.find((r) => r.member_id === member!.id && r.devotion_date === date);
      if (entry && devotionComplete(entry) === complete) return [];
      return [
        {
          member_id: member!.id,
          devotion_date: date,
          complete,
          expected_revision: entry?.revision ?? 0,
        },
      ];
    }),
  );
}

export function manilaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  return ['year', 'month', 'day']
    .map((type) => parts.find((p) => p.type === type)!.value)
    .join('-');
}

export function devotionDates(month: string, today: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from(
    { length: count },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  ).filter((date) => date <= today);
}

export function devotionStats(
  members: DevotionMember[],
  records: DevotionEntry[],
  dates: string[],
) {
  const ids = new Set(members.map((m) => m.id)),
    days = new Set(dates);
  const scoped = records.filter((r) => ids.has(r.member_id) && days.has(r.devotion_date));
  const expected = members.length * dates.length;
  const complete = scoped.filter((r) => r.reading_completed && r.journal_completed).length;
  return {
    expected,
    reviewed: scoped.length,
    complete,
    reading: scoped.filter((r) => r.reading_completed).length,
    journal: scoped.filter((r) => r.journal_completed).length,
    unchecked: Math.max(0, expected - scoped.length),
    percentage: expected ? Math.round((complete / expected) * 100) : 0,
  };
}

export function devotionError(error: unknown) {
  const message = (error as { message?: string })?.message ?? '';
  if (/schema cache|does not exist|could not find the function/i.test(message))
    return 'Devotion tracking is not available yet. Please ask the Owner to finish setting it up.';
  if (/changed|refresh/i.test(message))
    return 'Someone updated this record. Refresh before saving again.';
  if (/access|assigned members|permission|account required/i.test(message))
    return 'Your access has changed. Refresh this page or ask an administrator for help.';
  return message || 'Unable to save changes. Please try again.';
}
