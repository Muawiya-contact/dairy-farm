import { expect, test } from "vitest";
import { freshFarmDb } from "./db-fixture";

const admin = "11111111-1111-4111-8111-111111111111";
const login = "22222222-2222-4222-8222-222222222222";

test("links one Super worker to one staff record and disables login on retirement", async () => {
  const db = await freshFarmDb({ farmDay: "2026-12-11" });
  try {
    await db.exec(`
      insert into auth.users(id) values ('${admin}'), ('${login}');
      insert into private.app_owner(user_id) values ('${admin}');
      insert into staff(id,name,phone,role,monthly_salary,joined_on) values
        ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Aamir','03001234567','Mulazim',25000,'2026-12-11');
      select public.create_super_worker('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','${admin}','${login}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aamir@internal','${"x".repeat(60)}', private.standard_assistant_permissions());
    `);
    expect((await db.query<{ is_active: boolean; phone: string }>("select is_active, phone from private.team_members")).rows)
      .toEqual([{ is_active: true, phone: "+923001234567" }]);
    await expect(db.exec("insert into salary_periods(staff_id,salary_month,agreed_amount) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','2026-11-01',25000)")).rejects.toThrow(/STAFF_SALARY_BEFORE_JOIN/);
    await db.exec("update staff set active=false, retired_on='2026-12-11' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'");
    expect((await db.query<{ is_active: boolean }>("select is_active from private.team_members")).rows).toEqual([{ is_active: false }]);
    expect((await db.query<{ banned_until: string | null }>(`select banned_until::text from auth.users where id='${login}'`)).rows[0].banned_until).toBeTruthy();
  } finally { await db.close(); }
}, 30_000);
