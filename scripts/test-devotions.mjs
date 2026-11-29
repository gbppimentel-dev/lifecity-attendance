import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { PGlite } from '@electric-sql/pglite';

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier))
        return next(specifier + '.ts', context);
      throw error;
    }
  },
});
const { buildDevotionChanges, devotionDates, devotionStats, manilaToday } =
  await import('../src/lib/devotions.ts');
const { createDemoClient } = await import('../src/demo/client.ts');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('bulk review deduplicates selections, keeps matching records and rejects unassigned members', () => {
  const members = [
    { id: 'mine', can_record: true },
    { id: 'other', can_record: false },
  ];
  const records = [
    {
      member_id: 'mine',
      devotion_date: '2026-11-01',
      reading_completed: true,
      journal_completed: true,
      revision: 3,
    },
  ];
  assert.deepEqual(
    buildDevotionChanges(
      members,
      records,
      ['mine', 'mine'],
      ['2026-11-01', '2026-11-02', '2026-11-02'],
      true,
    ),
    [{ member_id: 'mine', devotion_date: '2026-11-02', complete: true, expected_revision: 0 }],
  );
  assert.deepEqual(buildDevotionChanges(members, records, ['mine'], ['2026-11-01'], false), [
    { member_id: 'mine', devotion_date: '2026-11-01', complete: false, expected_revision: 3 },
  ]);
  assert.throws(
    () => buildDevotionChanges(members, records, ['other'], ['2026-11-01'], true),
    /assigned to you/,
  );
  assert.throws(
    () => buildDevotionChanges(members, records, ['missing'], ['2026-11-01'], true),
    /assigned to you/,
  );
});

test('Manila dates and progress distinguish unchecked days from incomplete entries', () => {
  assert.equal(manilaToday(new Date('2026-11-29T17:00:00Z')), '2026-11-30');
  assert.equal(devotionDates('2024-02', '2024-03-01').length, 29);
  assert.equal(devotionDates('2025-02', '2025-03-01').length, 28);
  assert.equal(devotionDates('2026-12', '2026-11-30').length, 0);
  assert.deepEqual(
    devotionStats(
      [{ id: 'a' }, { id: 'b' }],
      [
        {
          member_id: 'a',
          devotion_date: '2026-11-01',
          reading_completed: true,
          journal_completed: true,
        },
        {
          member_id: 'a',
          devotion_date: '2026-11-02',
          reading_completed: true,
          journal_completed: false,
        },
        {
          member_id: 'hidden',
          devotion_date: '2026-11-01',
          reading_completed: true,
          journal_completed: true,
        },
      ],
      ['2026-11-01', '2026-11-02'],
    ),
    { expected: 4, reviewed: 2, complete: 1, reading: 2, journal: 1, unchecked: 2, percentage: 25 },
  );
});

test('devotion SQL enforces coach scope, account status, assignment changes and stale writes', async (t) => {
  const db = new PGlite();
  const installer = await readFile(
    new URL('../supabase/install-devotions.sql', import.meta.url),
    'utf8',
  );
  const as = async (n, role = 'authenticated') => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(n)]);
    await db.exec(`set role ${role}`);
  };
  const manage = async (action, member, coach = null, expected = null) =>
    (
      await db.query('select lc_devotion_manage($1,$2,$3,$4) result', [
        action,
        id(member),
        coach ? id(coach) : null,
        expected ? id(expected) : null,
      ])
    ).rows[0].result;
  const bulk = async (changes) =>
    (await db.query('select lc_devotion_bulk_save($1::jsonb) result', [JSON.stringify(changes)]))
      .rows[0].result;
  const save = async (member, reading = true, journal = true, revision = 0, date = '2026-01-02') =>
    (
      await db.query('select lc_devotion_save($1,$2,$3,$4,$5) result', [
        id(member),
        date,
        reading,
        journal,
        revision,
      ])
    ).rows[0].result;
  const overview = async () =>
    (await db.query('select lc_devotion_overview(2026,1) result')).rows[0].result;
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema public,auth to authenticated,anon;
      create table members(id uuid primary key,first_name text,last_name text,member_number text,status text);
      create table app_accounts(user_id uuid primary key,member_id uuid,role text,status text);
      create function lc_has_admin_access() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.app_accounts where user_id=auth.uid() and status='active' and role in ('owner','admin'))$$;
      insert into auth.users select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,6) i;
      insert into members select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'Member',i::text,'M-'||i,'active' from generate_series(11,16) i;
      insert into app_accounts values('${id(1)}',null,'owner','active'),('${id(2)}',null,'admin','active'),('${id(3)}','${id(11)}','user','active'),('${id(4)}','${id(13)}','user','active'),('${id(5)}','${id(12)}','user','active'),('${id(6)}','${id(14)}','admin','suspended');`);
    await db.exec(installer);
    await db.exec(installer);
    await as(1);
    await manage('enable_coach', 11);
    await manage('enable_coach', 12);
    await manage('assign', 13, 11);
    await t.test('only administrators designate coaches and assign members', async () => {
      await as(3);
      await assert.rejects(manage('enable_coach', 15), /Administrator/);
      await assert.rejects(manage('assign', 15, 11), /Administrator/);
      await as(1);
      await assert.rejects(manage('assign', 11, 11), /different coach/);
      await assert.rejects(manage('assign', 15, 16), /no longer available/);
      await assert.rejects(manage('assign', 13, 12), /Assignment changed/);
      await assert.rejects(manage('disable_coach', 11), /Reassign/);
    });
    await t.test(
      'coaches only see minimal own/team profiles and write assigned members',
      async () => {
        await as(3);
        const data = await overview();
        assert.deepEqual(data.roster.map((m) => m.id).sort(), [id(11), id(13)]);
        assert.equal(data.can_manage, false);
        assert.equal(data.roster.find((m) => m.id === id(13)).can_record, true);
        assert.ok(
          data.roster.every((m) => !('qr_token' in m) && !('email' in m) && !('admin_note' in m)),
        );
        assert.equal((await save(13)).revision, 1);
        await assert.rejects(save(15), /assigned members/);
        await assert.rejects(save(11), /assigned members/);
        await as(5);
        await assert.rejects(save(13), /assigned members/);
        await assert.rejects(save(15), /assigned members/);
        assert.equal((await overview()).records.length, 0);
      },
    );
    await t.test('members see only their own progress and cannot edit it', async () => {
      await as(4);
      const data = await overview();
      assert.deepEqual(
        data.roster.map((m) => m.id),
        [id(13)],
      );
      assert.equal(data.roster[0].can_record, false);
      assert.equal(data.records.length, 1);
      await assert.rejects(save(13), /assigned members/);
    });
    await t.test(
      'stale updates cannot overwrite newer marks and no-op saves retain revision',
      async () => {
        await as(3);
        await assert.rejects(save(13, false, false, 0), /changed/);
        assert.equal((await save(13, true, true, 1)).revision, 1);
        const next = await save(13, true, false, 1);
        assert.equal(next.revision, 2);
        assert.equal(next.journal_completed, false);
        await assert.rejects(save(13, false, false, 1), /changed/);
      },
    );
    await t.test('future dates, null marks and malformed periods are rejected', async () => {
      await as(3);
      await assert.rejects(save(13, true, true, 0, '2100-01-01'), /past or current/);
      await assert.rejects(save(13, null, true, 2), /both completion/);
      await assert.rejects(db.query('select lc_devotion_overview(2026,13)'), /valid year/);
      await assert.rejects(db.query('select lc_devotion_overview(null,1)'), /valid year/);
    });
    await t.test(
      'reassignment revokes the former coach immediately and retains recorded history',
      async () => {
        await as(1);
        await manage('assign', 13, 12, 11);
        await as(3);
        assert.equal((await overview()).records.length, 0);
        await assert.rejects(save(13, false, false, 2), /assigned members/);
        await as(5);
        const data = await overview();
        assert.equal(data.records[0].coach_id, id(11));
        assert.equal(data.records[0].recorded_by, id(3));
        await save(13, true, true, 2);
        await as(2);
        assert.equal((await overview()).records[0].revision, 3);
        await manage('assign', 13, null, 12);
        await as(5);
        await assert.rejects(save(13, true, false, 3), /assigned members/);
      },
    );
    await t.test(
      'Owner and Admin completion access is limited to their own coaching group',
      async () => {
        await as(1);
        assert.ok((await overview()).roster.every((m) => !m.can_record));
        await assert.rejects(save(13, true, true, 3), /assigned members/);
        await assert.rejects(
          bulk([
            {
              member_id: id(13),
              devotion_date: '2026-01-03',
              complete: true,
              expected_revision: 0,
            },
          ]),
          /linked Life Coach/,
        );
        await manage('assign', 16, 12);
        await db.exec('reset role');
        await db.query('update app_accounts set member_id=$1 where user_id=$2', [id(12), id(1)]);
        await as(1);
        assert.equal((await save(16)).revision, 1);
        assert.equal(
          (
            await bulk([
              {
                member_id: id(16),
                devotion_date: '2026-01-03',
                complete: true,
                expected_revision: 0,
              },
            ])
          ).count,
          1,
        );
        await assert.rejects(save(15), /assigned members/);
        await as(2);
        await assert.rejects(save(16, true, false, 1), /assigned members/);
      },
    );
    await t.test(
      'bulk updates are atomic across members and days, preserving stale and unauthorized records',
      async () => {
        await as(1);
        await manage('assign', 15, 11);
        await manage('assign', 13, 11);
        await as(3);
        const changes = [13, 15].flatMap((n) =>
          ['2026-01-03', '2026-01-04'].map((date) => ({
            member_id: id(n),
            devotion_date: date,
            complete: true,
            expected_revision: 0,
          })),
        );
        assert.equal((await bulk(changes)).count, 4);
        const before = (await overview()).records;
        await assert.rejects(
          bulk([
            { ...changes[0], complete: false, expected_revision: 1 },
            { ...changes[1], complete: false, expected_revision: 0 },
          ]),
          /changed/,
        );
        assert.deepEqual((await overview()).records, before);
        await assert.rejects(
          bulk([
            { ...changes[0], complete: false, expected_revision: 1 },
            { ...changes[0], member_id: id(16), complete: false, expected_revision: 1 },
          ]),
          /assigned members/,
        );
        assert.deepEqual((await overview()).records, before);
        await assert.rejects(bulk([changes[0], changes[0]]), /twice/);
        await assert.rejects(bulk([]), /1 and 1000/);
        await assert.rejects(bulk(Array.from({ length: 1001 }, () => changes[0])), /1 and 1000/);
        await assert.rejects(
          bulk([{ ...changes[0], devotion_date: '2026-01-03T00:00:00' }]),
          /completion status/,
        );
        await assert.rejects(bulk([{ ...changes[0], complete: 'true' }]), /completion status/);
        await assert.rejects(
          bulk([{ ...changes[0], expected_revision: 0.5 }]),
          /completion status/,
        );
        await assert.rejects(
          bulk([{ ...changes[0], devotion_date: '2100-01-01' }]),
          /past or current/,
        );
        const updated = await bulk(
          changes.map((c) => ({ ...c, complete: false, expected_revision: 1 })),
        );
        assert.equal(updated.count, 4);
        assert.ok(
          updated.records.every(
            (r) => !r.reading_completed && !r.journal_completed && r.revision === 2,
          ),
        );
      },
    );
    await t.test('anonymous, suspended and direct-table access is denied', async () => {
      await as(6);
      await assert.rejects(overview(), /Active account/);
      await assert.rejects(manage('enable_coach', 15), /Administrator/);
      await assert.rejects(save(15), /Active account/);
      await as(1, 'anon');
      await assert.rejects(overview(), /permission denied/);
      await assert.rejects(bulk([]), /permission denied/);
      await as(1);
      for (const table of [
        'devotion_coaches',
        'devotion_assignments',
        'devotion_entries',
        'devotion_audit',
      ])
        await assert.rejects(db.query(`select * from ${table}`), /permission denied/);
    });
    await db.exec('reset role');
    const audit = await db.query('select * from devotion_audit');
    assert.ok(audit.rows.length >= 7);
    assert.ok(audit.rows.every((r) => r.actor_id));
    await t.test(
      'updating the installer preserves existing coaches, assignments, entries and audit history',
      async () => {
        const snapshot = async () => {
          const values = {};
          for (const name of [
            'devotion_coaches',
            'devotion_assignments',
            'devotion_entries',
            'devotion_audit',
          ])
            values[name] = (
              await db.query(`select to_jsonb(t) value from ${name} t order by to_jsonb(t)::text`)
            ).rows;
          return values;
        };
        const before = await snapshot();
        await db.exec(installer);
        assert.deepEqual(await snapshot(), before);
      },
    );
  } finally {
    await db.close();
  }
});

test('isolated demo supports coach entry, privacy, stale revisions and persistence', async () => {
  const values = new Map();
  const storage = {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  };
  const now = () => Date.parse('2026-11-30T01:00:00Z');
  const c = createDemoClient({ storage, now });
  c.__demo.setRole('member');
  let data = (await c.rpc('lc_devotion_overview', { p_year: 2026, p_month: 11 })).data;
  assert.equal(data.is_coach, true);
  assert.equal(data.can_manage, false);
  const member = data.roster.find((m) => m.can_record);
  assert.ok(member);
  let record = data.records.find(
    (e) => e.member_id === member.id && e.devotion_date === data.today,
  );
  const args = {
    p_member_id: member.id,
    p_date: data.today,
    p_reading: true,
    p_journal: false,
    p_expected_revision: record?.revision ?? 0,
  };
  assert.equal((await c.rpc('lc_devotion_save', args)).error, null);
  assert.equal((await c.rpc('lc_devotion_save', args)).error?.code, '40001');
  assert.equal(
    (await c.rpc('lc_devotion_manage', { p_action: 'enable_coach', p_member_id: member.id })).error
      ?.code,
    '42501',
  );
  assert.equal(
    (await c.rpc('lc_devotion_save', { ...args, p_member_id: data.viewer_member_id })).error?.code,
    '42501',
  );
  const reopened = createDemoClient({ storage, now });
  data = (await reopened.rpc('lc_devotion_overview', { p_year: 2026, p_month: 11 })).data;
  assert.equal(
    data.records.find((e) => e.member_id === member.id && e.devotion_date === data.today)
      .journal_completed,
    false,
  );
  c.__demo.setRole('guest');
  assert.ok((await c.rpc('lc_devotion_overview', { p_year: 2026, p_month: 11 })).error);
});

test('demo bulk actions match own-group restrictions and roll back mixed batches', async () => {
  const c = createDemoClient({ storage: null, now: () => Date.parse('2026-11-30T01:00:00Z') });
  let result = await c.rpc('lc_devotion_overview', { p_year: 2026, p_month: 1 });
  const mine = result.data.roster.filter((m) => m.can_record);
  const other = result.data.roster
    .filter((m) => !m.can_record)
    .sort((a, b) => b.id.localeCompare(a.id))[0];
  const change = {
    member_id: mine[0].id,
    devotion_date: '2026-01-03',
    complete: true,
    expected_revision: 0,
  };
  assert.equal(
    (
      await c.rpc('lc_devotion_save', {
        p_member_id: other.id,
        p_date: change.devotion_date,
        p_reading: true,
        p_journal: true,
        p_expected_revision: 0,
      })
    ).error?.code,
    '42501',
  );
  const before = result.data.records;
  assert.equal(
    (
      await c.rpc('lc_devotion_bulk_save', {
        p_changes: [change, { ...change, member_id: other.id }],
      })
    ).error?.code,
    '42501',
  );
  result = await c.rpc('lc_devotion_overview', { p_year: 2026, p_month: 1 });
  assert.deepEqual(result.data.records, before);
  assert.equal(
    (
      await c.rpc('lc_devotion_bulk_save', {
        p_changes: [change, { ...change, devotion_date: '2026-01-04' }],
      })
    ).data.count,
    2,
  );
  const saved = (await c.rpc('lc_devotion_overview', { p_year: 2026, p_month: 1 })).data.records;
  assert.equal(
    (
      await c.rpc('lc_devotion_bulk_save', {
        p_changes: [
          { ...change, complete: false, expected_revision: 1 },
          { ...change, devotion_date: '2026-01-04', complete: false, expected_revision: 0 },
        ],
      })
    ).error?.code,
    '40001',
  );
  assert.deepEqual(
    (await c.rpc('lc_devotion_overview', { p_year: 2026, p_month: 1 })).data.records,
    saved,
  );
});
