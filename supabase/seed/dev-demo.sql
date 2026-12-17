-- ═══════════════════════════════════════════════════════════════════
-- DEMO DATA for the STAGING Supabase project (never production).
-- Run once on a fresh staging project, after all migrations. Generic
-- accounts/categories are already in migration 000004. All dates use farm_today(),
-- so the demo always looks "fresh": last 14 days of milk, alerts due soon, etc.
-- Safe numbers to check by hand (see tests/db/dev-demo.test.ts):
--   * milk produced = milk delivered every day (farq 0)
--   * Farm galla balance today = Rs 7,500
-- ═══════════════════════════════════════════════════════════════════

begin;

update settings set farm_name = 'Demo Dairy Farm', owner_name = 'Demo Owner',
  go_live_date = farm_today() - 30 where id = 1;
update accounts set opening_date = farm_today() - 30;
update accounts set opening_balance = 5000 where is_farm_cash;
insert into accounts (name, kind, opening_date, sort_order)
values ('Jahangir Sahab', 'person', farm_today() - 30, 2);
insert into accounts (name, kind, opening_date, sort_order, is_owner)
values ('Demo Owner', 'person', farm_today() - 30, 3, true);

-- Balanced sample owner movements keep the documented Rs 7,500 Farm Galla
-- closing amount unchanged while making both report directions visible.
insert into transfers (transfer_date, from_account_id, to_account_id, amount, note)
select farm_today() - 2, farm.id, owner_account.id, 250, 'Demo: owner withdrawal'
from accounts farm cross join accounts owner_account
where farm.is_farm_cash and owner_account.name = 'Demo Owner';
insert into transfers (transfer_date, from_account_id, to_account_id, amount, note)
select farm_today() - 1, owner_account.id, farm.id, 250, 'Demo: owner deposit'
from accounts farm cross join accounts owner_account
where farm.is_farm_cash and owner_account.name = 'Demo Owner';

-- ── Customers ──────────────────────────────────────────────────────
insert into customers (name, kind, free_reason, phone, default_morning, default_evening, opening_balance, opening_date, sort_order) values
  ('Ahmed',        'regular',    null,     null, 5,  5,  12000, farm_today() - 30, 1),
  ('Bilal Hotel',  'regular',    null,     null, 10, 10, 0,     farm_today() - 30, 2),
  ('Naqd',         'cash',       null,     null,          3,  2,  0,     farm_today() - 30, 3),
  ('Rana Sweets',  'contractor', null,     null, 20, 15, 25000, farm_today() - 30, 4),
  ('Nestle',       'company',    null,     null,          0,  0,  0,     farm_today() - 30, 5),
  ('Ghar',         'free',       'owner',  null,          2,  2,  0,     farm_today() - 30, 6),
  ('Bachhre',      'free',       'calves', null,          4,  4,  0,     farm_today() - 30, 7);
update customers set default_noon = case name when 'Ahmed' then 2 when 'Bilal Hotel' then 2
  when 'Rana Sweets' then 3 when 'Ghar' then 1 else 0 end;

insert into customer_rates (customer_id, rate, effective_from)
select id, 150, farm_today() - 30 from customers where kind in ('regular','cash','contractor');
-- Demo company deliveries need a configured reference rate too; the company
-- bill remains the only Khata income source.
insert into customer_rates (customer_id, rate, effective_from)
select id, 180, farm_today() - 30 from customers where kind = 'company';

-- ── Animals ────────────────────────────────────────────────────────
insert into animals (tag, breed, category, milking_status, source, arrival_date, purchase_date, purchase_price, birth_date)
select t::text, 'Holstein', 'cow', 'milking', 'purchased', farm_today() - 400, farm_today() - 400, 350000, farm_today() - 365 * 4
from generate_series(101, 110) t;

insert into animals (tag, species, breed, sex, category, milking_status, source, arrival_date, birth_date)
select t::text, 'buffalo', 'Nili Ravi', 'female', 'cow',
       case t when 114 then 'dry' else 'milking' end, 'purchased', farm_today() - 600, farm_today() - 365 * 5
from generate_series(111, 115) t;

insert into animals (tag, breed, category, milking_status, source, birth_date, arrival_date) values
  ('201', 'Holstein', 'heifer', 'none', 'born', farm_today() - 450, farm_today() - 450),
  ('202', 'Holstein', 'heifer', 'none', 'born', farm_today() - 420, farm_today() - 420);

-- Seed completed cow calvings through the same transaction used by the app so
-- calf records, lactation snapshots, status, and history all stay consistent.
select public.set_breeding_existing_status(id, 'pregnant', farm_today() - 350, null, 'Demo cow bull', null, null, null, null)
from animals where tag in ('101', '102');
select public.record_breeding_calving('d3c5a1c0-95a9-4f21-a271-101000000001', id, null, farm_today() - 90,
  '[{"sex":"female","tag":"301","farm_status":"on_farm"}]'::jsonb, 'Demo calving')
from animals where tag = '101';
select public.record_breeding_calving('d3c5a1c0-95a9-4f21-a271-101000000002', id, null, farm_today() - 60,
  '[{"sex":"male","tag":"302","farm_status":"on_farm"}]'::jsonb, 'Demo calving')
from animals where tag = '102';

-- Breeding: 103 calving soon, 104 ultrasound overdue, 105 just inseminated
insert into inseminations (animal_id, service_date, semen_type, semen_name, status, ultrasound_date, ultrasound_result, checkup_date, checkup_result)
select id, farm_today() - 255, 'sexed', 'Holetown', 'pregnant',
       farm_today() - 225, 'pregnant', farm_today() - 180, 'pregnant'
from animals where tag = '103';
update animals set milking_status = 'dry' where tag = '103';   -- dried off at ~210 days
insert into inseminations (animal_id, service_date, semen_type)
select id, farm_today() - 40, 'normal' from animals where tag = '104';
insert into inseminations (animal_id, service_date, semen_type, semen_name)
select id, farm_today() - 10, 'sexed', 'Dolce' from animals where tag = '105';

-- Show each dashboard status for both species, plus history that remains
-- isolated from current status and does not create alerts or reminders.
select public.set_breeding_existing_status(id, 'dry', null, null, null, null, null, null, null)
from animals where tag = '109';
select public.set_breeding_existing_status(id, 'open', null, null, null, null, null, null, null)
from animals where tag = '111';
select public.set_breeding_existing_status(id, 'ai_done', farm_today() - 1, null, 'Buffalo semen', null, null, null, null)
from animals where tag = '112';
insert into inseminations (animal_id, service_date, semen_type, semen_name, status)
select id, farm_today() - 1, 'normal', 'Nili Ravi bull', 'pregnant' from animals where tag = '113';
select public.set_breeding_existing_status(id, 'dry', null, null, null, null, null, null, null)
from animals where tag = '114';
select public.set_breeding_existing_status(id, 'fresh', null, farm_today() - 10, null, null, null, null, null)
from animals where tag = '115';
select public.add_breeding_past_record(id, 1, farm_today() - 380, farm_today() - 80, 'Imported Nili Ravi bull',
  farm_today() - 50, 'female', '111-OLD-1', 'on_farm', 'Demo historical cycle')
from animals where tag = '111';
select public.add_breeding_past_record(id, 1, farm_today() - 380, farm_today() - 60, 'Imported buffalo semen',
  farm_today() - 40, 'male', '112-OLD-1', 'sold', 'Demo historical cycle')
from animals where tag = '112';

-- Vaccine due again in 5 days for cow 106
insert into health_events (animal_id, event_date, kind, title, next_due_date)
select id, farm_today() - 175, 'vaccine', 'Mun-khur (FMD)', farm_today() + 5 from animals where tag = '106';

-- ── Milk: last 14 days; the most recent 3 also have a 25 L noon shift ──
insert into milk_shift_config(effective_from,noon_enabled) values(farm_today()-3,true);
insert into milk_shifts (milk_date, shift, total_litres)
select d::date, s.shift, case s.shift when 'morning' then 80 when 'noon' then 25 else 70 end
from generate_series(farm_today() - 14, farm_today() - 1, interval '1 day') d
cross join (values ('morning'), ('noon'), ('evening')) s(shift)
where s.shift <> 'noon' or d::date >= farm_today()-3;

-- Everyone gets their default; Nestle takes the rest (36 morning, 32 evening) => farq 0
insert into milk_deliveries (delivery_date, shift, customer_id, litres)
select ms.milk_date, ms.shift, c.id,
       case when c.kind = 'company' then case ms.shift when 'morning' then 36 when 'noon' then 17 else 32 end
            when ms.shift = 'morning' then c.default_morning
            when ms.shift = 'noon' then c.default_noon else c.default_evening end
from milk_shifts ms cross join customers c
where (c.kind = 'company') or (case ms.shift when 'morning' then c.default_morning
  when 'noon' then c.default_noon else c.default_evening end) > 0;

-- Nestle slip for the first 7 days: 7 x 68 = 476 L at ~Rs 132
insert into company_bills (customer_id, from_date, to_date, litres, amount)
select id, farm_today() - 14, farm_today() - 8, 476, 62832 from customers where name = 'Nestle';

-- ── Money ──────────────────────────────────────────────────────────
insert into payments (customer_id, payment_date, amount, method, account_id)
select c.id, farm_today() - 5, 10000, 'cash', a.id
from customers c, accounts a where c.name = 'Ahmed' and a.is_farm_cash;
insert into payments (customer_id, payment_date, amount, method, account_id)
select c.id, farm_today() - 3, 30000, 'bank', a.id
from customers c, accounts a where c.name = 'Rana Sweets' and a.name = 'Jahangir Sahab';

insert into staff (name, role, monthly_salary, joined_on) values ('Ismail', 'Worker', 25000, farm_today() - 30);
insert into salary_periods (staff_id, salary_month, agreed_amount)
select id, date_trunc('month', farm_today())::date, 25000
from staff where name = 'Ismail';

insert into expenses (expense_date, category_id, amount, account_id, staff_id, salary_period_id, quantity, unit, note)
select farm_today() - v.days_ago, ec.id, v.amount, a.id, s.id, p.id, v.qty, v.unit, v.note
from (values
  (10, 'Wanda',           21000, 'Jahangir Sahab', null,     10, 'bori', '10 bori wanda'),
  (8,  'Bijli bill',      12000, 'Jahangir Sahab', null,     null, null, 'Bijli ka bill'),
  (2,  'Farm ka kharcha',  3000, 'Farm galla',     null,     null, null, 'Chhota mota saman'),
  (least(1, extract(day from farm_today())::int - 1), 'Tankhwah', 25000, 'Jahangir Sahab', 'Ismail', null, null, 'Tankhwah')
) v(days_ago, cat, amount, acct, staff, qty, unit, note)
join expense_categories ec on ec.name = v.cat
join accounts a on a.name = v.acct
left join staff s on s.name = v.staff
left join salary_periods p on p.staff_id = s.id
  and p.salary_month = date_trunc('month', farm_today() - v.days_ago)::date;

insert into transfers (transfer_date, from_account_id, to_account_id, amount, note)
select farm_today() - 1, f.id, t.id, 15000, 'Hafte ka cash'
from accounts f, accounts t where f.is_farm_cash and t.name = 'Jahangir Sahab';

commit;
