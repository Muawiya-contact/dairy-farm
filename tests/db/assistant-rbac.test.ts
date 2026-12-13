import { expect, test } from "vitest";
import { freshFarmDb } from "./db-fixture";

const owner = "11111111-1111-4111-8111-111111111111";
const assistant = "22222222-2222-4222-8222-222222222222";

test("an active standard assistant gets only its allowed animal permissions and the five-seat limit is enforced", async () => {
  const db = await freshFarmDb();
  try {
    await db.exec(`
      insert into auth.users(id) values ('${owner}'), ('${assistant}');
      insert into private.app_owner(user_id) values ('${owner}');
      insert into staff(id,name,phone,role,monthly_salary,joined_on) values
        ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ali','03001234567','Mulazim',0,farm_today());
      insert into private.team_members (admin_id, auth_user_id, staff_id, name, phone, internal_email, pin_hash, permissions)
      values ('${owner}', '${assistant}', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ali', '+923001234567', 'assistant-1@dairyfarm.internal', '${"x".repeat(60)}', private.standard_assistant_permissions());
      set role authenticated;
      set request.jwt.claim.sub = '${assistant}';
    `);

    expect((await db.query<{ role: string; must_change_pin: boolean }>("select (my_farm_access()->>'role') as role, (my_farm_access()->>'must_change_pin')::boolean as must_change_pin")).rows)
      .toEqual([{ role: "assistant", must_change_pin: true }]);
    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('animals.create') as allowed")).rows).toEqual([{ allowed: true }]);
    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('galla.view') as allowed")).rows).toEqual([{ allowed: false }]);
    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('inventory.create') as allowed")).rows).toEqual([{ allowed: false }]);

    // Owner-facing Super-worker RPCs call is_team_admin() without an explicit
    // argument. Keep that default intact so production can list its members
    // and read the shared rule.
    await db.exec(`set request.jwt.claim.sub = '${owner}'`);
    expect((await db.query<{ count: number }>("select count(*)::int as count from public.team_members_for_admin()")).rows)
      .toEqual([{ count: 1 }]);
    expect((await db.query<{ allowed: boolean }>("select (permissions->>'milk.view')::boolean as allowed from public.super_worker_access_for_admin()")).rows)
      .toEqual([{ allowed: true }]);
    await db.exec(`set request.jwt.claim.sub = '${assistant}'`);

    // Staging has a synthetic demo owner. Its service-only helper changes the
    // selected login state without weakening production's owner RPC.
    await db.exec(`reset role; select public.staging_set_super_worker_login_access('${owner}', (select id from private.team_members where auth_user_id = '${assistant}'), false)`);
    expect((await db.query<{ is_active: boolean }>(`select is_active from private.team_members where auth_user_id = '${assistant}'`)).rows)
      .toEqual([{ is_active: false }]);
    await db.exec(`select public.staging_set_super_worker_login_access('${owner}', (select id from private.team_members where auth_user_id = '${assistant}'), true)`);

    // A single audited rule controls every Super worker. Legacy per-member
    // permissions remain stored for compatibility but are not consulted.
    await db.exec(`
      reset role;
      set role authenticated;
      set request.jwt.claim.sub = '${owner}';
      select public.set_super_worker_access(
        jsonb_set((select permissions from public.super_worker_access_for_admin()), array['milk.create'], 'false'::jsonb), 1
      );
      set request.jwt.claim.sub = '${assistant}';
    `);
    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('milk.create') as allowed")).rows)
      .toEqual([{ allowed: false }]);
    expect((await db.query<{ allowed: boolean }>("select (my_farm_access()->'permissions'->>'milk.create')::boolean as allowed")).rows)
      .toEqual([{ allowed: false }]);
    await db.exec("reset role");
    expect((await db.query<{ count: number }>("select count(*)::int as count from private.super_worker_access_audit")).rows)
      .toEqual([{ count: 1 }]);

    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${assistant}'`);
    await expect(db.exec(`select public.set_super_worker_access(jsonb_build_object(), 2)`))
      .rejects.toThrow(/SUPER_WORKER_NOT_ALLOWED/);
    await db.exec(`set request.jwt.claim.sub = '${owner}'`);
    await expect(db.exec(`select public.set_super_worker_access(
      jsonb_set((select permissions from public.super_worker_access_for_admin()), array['animals.view'], 'false'::jsonb), 2
    )`)).rejects.toThrow(/SUPER_WORKER_ACCESS_INVALID/);
    await expect(db.exec(`select public.set_super_worker_access((select permissions from public.super_worker_access_for_admin()), 1)`))
      .rejects.toThrow(/SUPER_WORKER_ACCESS_STALE/);
    await expect(db.exec(`select public.set_super_worker_access(jsonb_build_object('all', true), 2)`))
      .rejects.toThrow(/SUPER_WORKER_ACCESS_INVALID/);
    await db.exec(`set request.jwt.claim.sub = '${assistant}'`);

    await db.exec("insert into animals(tag, arrival_date) values ('ASSISTANT-COW', farm_today())");
    expect((await db.query("select tag from animals where tag = 'ASSISTANT-COW'")).rows).toEqual([{ tag: "ASSISTANT-COW" }]);
    await db.exec("delete from animals where tag = 'ASSISTANT-COW'");
    expect((await db.query("select tag from animals where tag = 'ASSISTANT-COW'")).rows).toEqual([{ tag: "ASSISTANT-COW" }]);

    await db.exec(`reset role;
      insert into auth.users(id) values
        ('33333333-3333-4333-8333-333333333333'), ('44444444-4444-4444-8444-444444444444'),
        ('55555555-5555-4555-8555-555555555555'), ('66666666-6666-4666-8666-666666666666'),
        ('77777777-7777-4777-8777-777777777777');
      insert into staff(id,name,phone,role,monthly_salary,joined_on) values
        ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','B','03001234568','Mulazim',0,farm_today()),
        ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','C','03001234569','Mulazim',0,farm_today()),
        ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','D','03001234570','Mulazim',0,farm_today()),
        ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','E','03001234571','Mulazim',0,farm_today()),
        ('ffffffff-ffff-4fff-8fff-ffffffffffff','F','03001234572','Mulazim',0,farm_today());
      insert into private.team_members (admin_id, auth_user_id, staff_id, name, phone, internal_email, pin_hash) values
        ('${owner}', '33333333-3333-4333-8333-333333333333', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'B', '+923001234568', 'assistant-2@dairyfarm.internal', '${"y".repeat(60)}'),
        ('${owner}', '44444444-4444-4444-8444-444444444444', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'C', '+923001234569', 'assistant-3@dairyfarm.internal', '${"z".repeat(60)}'),
        ('${owner}', '55555555-5555-4555-8555-555555555555', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'D', '+923001234570', 'assistant-4@dairyfarm.internal', '${"a".repeat(60)}'),
        ('${owner}', '66666666-6666-4666-8666-666666666666', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'E', '+923001234571', 'assistant-5@dairyfarm.internal', '${"b".repeat(60)}');
    `);
    await expect(db.exec(`insert into private.team_members (admin_id, auth_user_id, staff_id, name, phone, internal_email, pin_hash)
      values ('${owner}', '77777777-7777-4777-8777-777777777777', 'ffffffff-ffff-4fff-8fff-ffffffffffff', 'F', '+923001234572', 'assistant-6@dairyfarm.internal', '${"c".repeat(60)}')`)).rejects.toThrow(/ASSISTANT_LIMIT_REACHED/);
  } finally {
    await db.close();
  }
}, 30_000);
