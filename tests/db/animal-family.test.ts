import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
beforeAll(async () => { db = await freshFarmDb({ farmDay: "2026-12-15" }); }, 60_000);
afterAll(async () => { await db?.close(); });

async function animal(tag: string, sex: "female" | "male") {
  const result = await db.query<{ id: string }>(
    "insert into public.animals(tag,sex,category,arrival_date) values ($1,$2,'cow',farm_today()) returning id", [tag, sex],
  );
  return result.rows[0].id;
}

async function expectRejected(sql: string, params: unknown[], reason: RegExp) {
  await db.exec("begin");
  try { await expect(db.query(sql, params)).rejects.toThrow(reason); }
  finally { await db.exec("rollback"); }
}

describe("animal family relationships", () => {
  it("stores one mother, one father and independent optional notes on the child", async () => {
    const mother = await animal("FAMILY-MOTHER", "female");
    const father = await animal("FAMILY-FATHER", "male");
    const child = await animal("FAMILY-CHILD", "female");
    await db.query("update public.animals set mother_id=$1, father_id=$2, mother_relation_note=$3, father_relation_note=$4 where id=$5",
      [mother, father, "  Farm-born  ", "Bull 502", child]);
    const row = (await db.query<{ mother_id: string; father_id: string; mother_relation_note: string; father_relation_note: string }>(
      "select mother_id,father_id,mother_relation_note,father_relation_note from public.animals where id=$1", [child],
    )).rows[0];
    expect(row).toEqual({ mother_id: mother, father_id: father, mother_relation_note: "  Farm-born  ", father_relation_note: "Bull 502" });
    expect((await db.query<{ mother_id: string | null; father_id: string | null }>(
      "select mother_id,father_id from public.animals where tag='FAMILY-MOTHER'",
    )).rows[0]).toEqual({ mother_id: null, father_id: null });
  });

  it("rejects self-parenting, sex-role mismatches, replacement parents and cycles", async () => {
    const mother = await animal("FAMILY-GUARD-MOTHER", "female");
    const anotherMother = await animal("FAMILY-GUARD-MOTHER-2", "female");
    const father = await animal("FAMILY-GUARD-FATHER", "male");
    const child = await animal("FAMILY-GUARD-CHILD", "female");
    const unlinkedChild = await animal("FAMILY-GUARD-UNLINKED", "female");
    await db.query("update public.animals set mother_id=$1 where id=$2", [mother, child]);

    await expectRejected("update public.animals set mother_id=id where id=$1", [child], /ANIMAL_FAMILY_SELF_PARENT/);
    await expectRejected("update public.animals set mother_id=$1 where id=$2", [father, unlinkedChild], /ANIMAL_FAMILY_PARENT_ROLE_INVALID/);
    await expectRejected("update public.animals set mother_id=$1 where id=$2", [anotherMother, child], /ANIMAL_FAMILY_PARENT_ALREADY_SET/);
    await expectRejected("update public.animals set father_id=$1 where id=$2", [anotherMother, unlinkedChild], /ANIMAL_FAMILY_PARENT_ROLE_INVALID/);

    const cycleParent = await animal("FAMILY-CYCLE-PARENT", "female");
    const cycleChild = await animal("FAMILY-CYCLE-CHILD", "male");
    await db.query("update public.animals set father_id=$1 where id=$2", [cycleChild, cycleParent]);
    await expectRejected("update public.animals set mother_id=$1 where id=$2", [cycleParent, cycleChild], /ANIMAL_FAMILY_CYCLE/);
  });

  it("clears the relation note on removal and rejects oversized notes", async () => {
    const mother = await animal("FAMILY-REMOVE-MOTHER", "female");
    const child = await animal("FAMILY-REMOVE-CHILD", "female");
    await db.query("update public.animals set mother_id=$1,mother_relation_note='relation note' where id=$2", [mother, child]);
    await db.query("update public.animals set mother_id=null where id=$1", [child]);
    expect((await db.query<{ mother_id: string | null; mother_relation_note: string | null }>(
      "select mother_id,mother_relation_note from public.animals where id=$1", [child],
    )).rows[0]).toEqual({ mother_id: null, mother_relation_note: null });
    await expectRejected("update public.animals set father_relation_note=$1 where id=$2", ["x".repeat(1001), child], /animals_family_notes_length/);
  });

  it("rejects a child with a birth date at or before a known parent's birth date", async () => {
    const mother = await animal("FAMILY-DATE-MOTHER", "female");
    const olderChild = await animal("FAMILY-DATE-OLDER", "male");
    await db.query("update public.animals set birth_date='2020-01-01' where id=$1", [mother]);
    await db.query("update public.animals set birth_date='2020-01-01' where id=$1", [olderChild]);
    await expectRejected("update public.animals set mother_id=$1 where id=$2", [mother, olderChild], /ANIMAL_FAMILY_CHILD_NOT_YOUNGER/);
  });

  it("does not grant anonymous family writes outside the demo preview", async () => {
    const mother = await animal("FAMILY-RLS-MOTHER", "female");
    const child = await animal("FAMILY-RLS-CHILD", "female");
    await db.exec("update private.demo_access set enabled=false where id=1");
    await db.exec("set role anon");
    try {
      await expect(db.query("update public.animals set mother_id=$1 where id=$2", [mother, child]))
        .rejects.toThrow(/permission|denied|row-level security/i);
    } finally {
      await db.exec("reset role");
      await db.exec("update private.demo_access set enabled=true where id=1");
    }
  });
});
