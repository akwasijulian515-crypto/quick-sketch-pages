import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "database", "migrations");
const schoolA = "10000000-0000-4000-8000-000000000001";
const schoolB = "10000000-0000-4000-8000-000000000002";
const schoolC = "10000000-0000-4000-8000-000000000003";
const actor = "20000000-0000-4000-8000-000000000001";
const studentA = "30000000-0000-4000-8000-000000000001";
const studentB = "30000000-0000-4000-8000-000000000002";
const studentPayment = "30000000-0000-4000-8000-000000000003";
const studentArrears = "30000000-0000-4000-8000-000000000004";
const studentPromotion = "30000000-0000-4000-8000-000000000005";
const yearA = "40000000-0000-4000-8000-000000000001";
const yearB = "40000000-0000-4000-8000-000000000002";
const sourceA = "50000000-0000-4000-8000-000000000001";
const targetA = "50000000-0000-4000-8000-000000000002";
const targetThird = "50000000-0000-4000-8000-000000000003";
const sourceYearEnd = "50000000-0000-4000-8000-000000000004";
const targetYearB = "50000000-0000-4000-8000-000000000005";
const classA = "60000000-0000-4000-8000-000000000001";
const classB = "60000000-0000-4000-8000-000000000002";
const feeSource = "70000000-0000-4000-8000-000000000001";
const feeTarget = "70000000-0000-4000-8000-000000000002";
const feeMissing = "70000000-0000-4000-8000-000000000003";
const feePayment = "70000000-0000-4000-8000-000000000004";
const feeThird = "70000000-0000-4000-8000-000000000005";
const feeYearEnd = "70000000-0000-4000-8000-000000000006";
const feeYearB = "70000000-0000-4000-8000-000000000007";
const testDb = new PGlite({ extensions: { pgcrypto } });

async function query(sql, params = []) {
  return testDb.query(sql, params);
}

async function applyMigration(file) {
  const contents = await readFile(path.join(migrationsDir, file), "utf8");
  try {
    await testDb.exec(`begin;\n${contents}\ncommit;`);
  } catch (error) {
    await testDb.exec("rollback;");
    throw new Error(`Migration ${file} failed: ${error.message}`, { cause: error });
  }
}

function migrationOrder(a, b) {
  const aSeed = a.toLowerCase().includes("seed");
  const bSeed = b.toLowerCase().includes("seed");
  if (aSeed !== bSeed) return aSeed ? 1 : -1;
  const aNumber = Number.parseInt(a.split("_")[0] ?? "0", 10);
  const bNumber = Number.parseInt(b.split("_")[0] ?? "0", 10);
  return aNumber - bNumber || a.localeCompare(b);
}

async function setSchool(schoolId) {
  await query("select set_config('app.school_id', $1, false)", [schoolId]);
}

async function setActiveTerm(termId) {
  await query("update terms set is_active = false where school_id = $1", [schoolA]);
  await query("update terms set is_active = true where school_id = $1 and id = $2", [
    schoolA,
    termId,
  ]);
}

async function addSchool(schoolId, name, subdomain) {
  await query("insert into schools(id, name, subdomain, status) values ($1, $2, $3, 'active')", [
    schoolId,
    name,
    subdomain,
  ]);
}

async function addStudent(studentId, schoolId, admissionNumber) {
  await query(
    `insert into students(id, school_id, admission_number, first_name, last_name, joined_on)
     values ($1, $2, $3, 'Test', $3, current_date - 100)`,
    [studentId, schoolId, admissionNumber],
  );
  await query(
    `insert into class_enrollments(school_id, class_id, student_id, starts_on)
     values ($1, $2, $3, current_date - 100)`,
    [schoolId, classA, studentId],
  );
}

async function addFee(
  feeId,
  termId,
  feeType,
  description,
  amount,
  billingTarget = "all",
  { classId = classA, academicYearId = yearA } = {},
) {
  await query(
    `insert into class_fees
       (id, school_id, class_id, academic_year_id, term_id, fee_type, description,
        amount, include_in_bill, billing_target)
     values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9)`,
    [feeId, schoolA, classId, academicYearId, termId, feeType, description, amount, billingTarget],
  );
}

async function insertPayment(studentId, feeId, receipt, amount, status = "pending") {
  return query(
    `insert into payments
       (school_id, student_id, fee_id, receipt_number, amount, currency, method, category, status)
     values ($1, $2, $3, $4, $5, 'GHS', 'cash', 'school_fee', $6)
     returning id, invoice_id`,
    [schoolA, studentId, feeId, receipt, amount, status],
  );
}

async function setupSchoolData() {
  await addSchool(schoolA, "Billing Test A", "billing-test-a");
  await addSchool(schoolB, "Billing Test B", "billing-test-b");
  await query(
    `insert into users(id, email, display_name) values ($1, 'billing-test@example.test', 'Billing Test')`,
    [actor],
  );
  await query(
    `insert into academic_years(id, school_id, name, starts_on, ends_on, is_current)
     values ($1, $2, '2026/2027', current_date - 100, current_date + 300, true),
            ($3, $2, '2027/2028', current_date + 301, current_date + 600, false)`,
    [yearA, schoolA, yearB],
  );
  await query(
    `insert into terms(id, school_id, academic_year_id, name, starts_on, ends_on, is_active)
     values ($1, $2, $3, 'Term 1', current_date - 80, current_date - 70, true),
            ($4, $2, $3, 'Term 2', current_date - 60, current_date - 50, false),
            ($5, $2, $3, 'Term 3', current_date - 40, current_date - 30, false),
            ($6, $2, $3, 'Term 4', current_date - 20, current_date - 10, false),
            ($7, $2, $8, 'Term 1', current_date + 301, current_date + 330, false)`,
    [sourceA, schoolA, yearA, targetA, targetThird, sourceYearEnd, targetYearB, yearB],
  );
  await query(
    `insert into classes(id, school_id, academic_year_id, name, form_level)
     values ($1, $2, $3, 'Class 1', '1'),
            ($4, $2, $5, 'Class 2', '2')`,
    [classA, schoolA, yearA, classB, yearB],
  );
  await addStudent(studentA, schoolA, "student-a");
  await addStudent(studentB, schoolA, "student-b");
  await addStudent(studentPayment, schoolA, "student-payment");
  await addStudent(studentArrears, schoolA, "student-arrears");
  await addStudent(studentPromotion, schoolA, "student-promotion");
  await query("update students set joined_on = current_date - 75 where id in ($1, $2)", [
    studentB,
    studentPayment,
  ]);
  await addFee(feeSource, sourceA, "tuition", "Term 1 tuition", 1400);
  await addFee(feeTarget, targetA, "tuition", "Term 2 tuition", 1400);
  await addFee(feeMissing, sourceA, "pta", "PTA", 100, "new_admissions_only");
  await addFee(feePayment, sourceA, "exam", "Exam fee", 80, "new_admissions_only");
  await addFee(feeThird, targetThird, "tuition", "Term 3 tuition", 900);
  await addFee(feeYearEnd, sourceYearEnd, "tuition", "Year-end tuition", 400);
  await addFee(feeYearB, targetYearB, "tuition", "Next year tuition", 900, "all", {
    classId: classB,
    academicYearId: yearB,
  });
  await query(
    `insert into promotion_decisions
       (school_id, student_id, from_class_id, term_id, decision, target_class_id, status,
        submitted_by_user_id, reviewed_by_user_id, reviewed_at)
     values ($1, $2, $3, $4, 'promote', $5, 'approved', $6, $6, now())`,
    [schoolA, studentPromotion, classA, sourceYearEnd, classB, actor],
  );
}

before(async () => {
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith(".sql"))
    .sort(migrationOrder);
  for (const file of files) {
    if (file === "0044_term_charges_and_bill_snapshots.sql") break;
    if (file === "0040_delete_all_except_jabies_and_daddy.sql") {
      await addSchool("90000000-0000-4000-8000-000000000001", "Jabies", "jabies-test");
      await addSchool("90000000-0000-4000-8000-000000000002", "Daddy's Home", "daddys-home-test");
    }
    await applyMigration(file);
  }

  await setupSchoolData();
  await setSchool(schoolA);

  process.env.TERM_BILLING_V2_ENABLED = "false";
  const legacyPayment = await insertPayment(studentPayment, feePayment, "LEGACY-PAYMENT", 10);
  assert.equal(legacyPayment.rows[0].invoice_id, null);
  const beforeMigration = await query(
    "select count(*)::int as count from live_bill_items where school_id = $1 and student_id = $2",
    [schoolA, studentPayment],
  );
  assert.equal(
    beforeMigration.rows[0].count,
    0,
    "pre-migration payment should not create a term charge",
  );

  await applyMigration("0044_term_charges_and_bill_snapshots.sql");
});

after(async () => {
  await testDb.close();
});

test("records GH₵1,400 for the current term and generates a GH₵1,400 next-term snapshot", async () => {
  await setSchool(schoolA);
  await setActiveTerm(sourceA);
  const started = await query("select term_start_charges($1, $2, $3) as inserted", [
    schoolA,
    sourceA,
    studentA,
  ]);
  assert.equal(started.rows[0].inserted, 1);

  const charge = await query(
    `select count(*)::int as count, sum(amount)::numeric(12,2)::text as total
     from live_bill_items where school_id = $1 and student_id = $2 and fee_id = $3`,
    [schoolA, studentA, feeSource],
  );
  assert.deepEqual(charge.rows[0], { count: 1, total: "1400.00" });

  await insertPayment(studentA, feeSource, "PAID-1400", 1400, "verified");
  const balance = await query(
    "select balance::text from student_live_balances where school_id = $1 and student_id = $2",
    [schoolA, studentA],
  );
  assert.equal(balance.rows[0].balance, "0.00");

  const previewResult = await query("select term_snapshot_preview($1, $2, $3, $4) as preview", [
    schoolA,
    sourceA,
    targetA,
    studentA,
  ]);
  const preview = previewResult.rows[0].preview;
  const student = preview.students.find((item) => item.id === studentA);
  assert.equal(student.total_amount_due, 1400);
  assert.deepEqual(student.missing_charges, []);

  await query("select term_snapshot_generate($1, $2, $3, $4, $5, true, $6)", [
    schoolA,
    sourceA,
    targetA,
    actor,
    preview.fingerprint,
    studentA,
  ]);
  const snapshot = await query(
    `select total_amount_due::text from term_bill_snapshots_v2
     where school_id = $1 and student_id = $2 and target_term_id = $3`,
    [schoolA, studentA, targetA],
  );
  assert.equal(snapshot.rows[0].total_amount_due, "1400.00");
});

test("carries arrears across two terms into the next-term bill", async () => {
  await setSchool(schoolA);
  await setActiveTerm(sourceA);
  await query("select term_start_charges($1, $2, $3)", [schoolA, sourceA, studentArrears]);
  await insertPayment(studentArrears, feeSource, "ARREARS-TERM1-PAYMENT", 200, "verified");
  await setActiveTerm(targetA);
  await query("select term_start_charges($1, $2, $3)", [schoolA, targetA, studentArrears]);
  await insertPayment(studentArrears, feeTarget, "ARREARS-TERM2-PAYMENT", 300, "verified");

  const balance = await query(
    `select recorded_charges::text, verified_paid::text, balance::text
     from student_live_balances where school_id = $1 and student_id = $2`,
    [schoolA, studentArrears],
  );
  assert.deepEqual(balance.rows[0], {
    recorded_charges: "2800.00",
    verified_paid: "500.00",
    balance: "2300.00",
  });

  const previewResult = await query("select term_snapshot_preview($1, $2, $3, $4) as preview", [
    schoolA,
    targetA,
    targetThird,
    studentArrears,
  ]);
  const preview = previewResult.rows[0].preview;
  const student = preview.students.find((item) => item.id === studentArrears);
  assert.equal(student.balance, 2300);
  assert.equal(student.total_amount_due, 3200);
  assert.equal(student.items.find((item) => item.kind === "arrears").amount, 2300);
  await query("select term_snapshot_generate($1, $2, $3, $4, $5, true, $6)", [
    schoolA,
    targetA,
    targetThird,
    actor,
    preview.fingerprint,
    studentArrears,
  ]);
  const saved = await query(
    `select total_amount_due::text, contents->'items'->-1->>'amount' as carried_balance
     from term_bill_snapshots_v2 where school_id = $1 and student_id = $2 and target_term_id = $3`,
    [schoolA, studentArrears, targetThird],
  );
  assert.deepEqual(saved.rows[0], {
    total_amount_due: "3200.00",
    carried_balance: "2300.00",
  });
});

test("uses the approved promotion class for the year-end bill", async () => {
  await setSchool(schoolA);
  await setActiveTerm(sourceYearEnd);
  await query("select term_start_charges($1, $2, $3)", [schoolA, sourceYearEnd, studentPromotion]);

  const previewResult = await query("select term_snapshot_preview($1, $2, $3, $4) as preview", [
    schoolA,
    sourceYearEnd,
    targetYearB,
    studentPromotion,
  ]);
  const preview = previewResult.rows[0].preview;
  const student = preview.students.find((item) => item.id === studentPromotion);
  assert.equal(student.next_class_id, classB);
  assert.equal(student.target_class, "Class 2");
  assert.equal(student.total_amount_due, 1300);
  await query("select term_snapshot_generate($1, $2, $3, $4, $5, true, $6)", [
    schoolA,
    sourceYearEnd,
    targetYearB,
    actor,
    preview.fingerprint,
    studentPromotion,
  ]);
  const saved = await query(
    `select target_class_id, total_amount_due::text from term_bill_snapshots_v2
     where school_id = $1 and student_id = $2 and target_term_id = $3`,
    [schoolA, studentPromotion, targetYearB],
  );
  assert.deepEqual(saved.rows[0], { target_class_id: classB, total_amount_due: "1300.00" });
});

test("charges each student, fee and term once; rerunning charge creation is safe", async () => {
  await setSchool(schoolA);
  await setActiveTerm(sourceA);
  const first = await query("select term_start_charges($1, $2, $3) as inserted", [
    schoolA,
    sourceA,
    studentA,
  ]);
  const repeat = await query("select term_start_charges($1, $2, $3) as inserted", [
    schoolA,
    sourceA,
    studentA,
  ]);
  assert.equal(first.rows[0].inserted, 0);
  assert.equal(repeat.rows[0].inserted, 0);

  const existing = await query(
    `select id from live_bill_items where school_id = $1 and student_id = $2 and fee_id = $3`,
    [schoolA, studentA, feeSource],
  );
  const ensured = await query("select term_ensure_charge($1, $2, $3, $4) as id", [
    schoolA,
    studentA,
    sourceA,
    feeSource,
  ]);
  assert.equal(ensured.rows[0].id, existing.rows[0].id);
  const count = await query(
    `select count(*)::int as count from live_bill_items
     where school_id = $1 and student_id = $2 and fee_id = $3`,
    [schoolA, studentA, feeSource],
  );
  assert.equal(count.rows[0].count, 1);
});

test("blocks next-term bill generation when current-term charges are missing", async () => {
  await setSchool(schoolA);
  await setActiveTerm(sourceA);
  const previewResult = await query("select term_snapshot_preview($1, $2, $3, $4) as preview", [
    schoolA,
    sourceA,
    targetA,
    studentB,
  ]);
  const preview = previewResult.rows[0].preview;
  const missingStudent = preview.students.find((item) => item.id === studentB);
  assert.ok(missingStudent.missing_charges.length > 0);

  await assert.rejects(
    query("select term_snapshot_generate($1, $2, $3, $4, $5, true, $6)", [
      schoolA,
      sourceA,
      targetA,
      actor,
      preview.fingerprint,
      studentB,
    ]),
    /MISSING_TERM_CHARGES: run term-start charging/,
  );
});

test("keeps charges and balances isolated by school", async () => {
  await query("set role klasora_runtime");
  try {
    await setSchool(schoolA);
    const ownSchool = await query("select school_id from student_live_balances");
    assert.equal(ownSchool.rows.length, 5);
    assert.ok(ownSchool.rows.every((row) => row.school_id === schoolA));
    await assert.rejects(
      query("select term_start_charges($1, $2)", [schoolB, sourceA]),
      /School access denied/,
    );

    await setSchool(schoolB);
    const otherSchool = await query("select count(*)::int as count from student_live_balances");
    assert.equal(otherSchool.rows[0].count, 0);
  } finally {
    await query("reset role");
  }
});

test("with the feature flag off, the migrated payment trigger still creates the charge", async () => {
  assert.equal(process.env.TERM_BILLING_V2_ENABLED, "false");
  await setSchool(schoolA);
  await setActiveTerm(sourceA);
  const migratedPayment = await insertPayment(
    studentPayment,
    feePayment,
    "POST-MIGRATION-PAYMENT",
    10,
  );
  assert.ok(migratedPayment.rows[0].invoice_id);

  const row = await query(
    `select count(*)::int as count, sum(amount)::numeric(12,2)::text as total
     from live_bill_items where school_id = $1 and student_id = $2 and fee_id = $3`,
    [schoolA, studentPayment, feePayment],
  );
  assert.deepEqual(row.rows[0], { count: 1, total: "80.00" });
});

test("keeps recorded charges and saved snapshots unchanged after editing and deactivating an old fee", async () => {
  await setSchool(schoolA);
  await setActiveTerm(sourceYearEnd);
  await query(
    "update class_fees set amount = 700, description = 'Revised tuition', is_active = false where id = $1",
    [feeYearEnd],
  );

  const balance = await query(
    `select recorded_charges::text, balance::text from student_live_balances
     where school_id = $1 and student_id = $2`,
    [schoolA, studentPromotion],
  );
  assert.deepEqual(balance.rows[0], { recorded_charges: "400.00", balance: "400.00" });

  const recordedCharge = await query(
    `select amount::text, description from live_bill_items
     where school_id = $1 and student_id = $2 and fee_id = $3`,
    [schoolA, studentPromotion, feeYearEnd],
  );
  assert.deepEqual(recordedCharge.rows[0], { amount: "400.00", description: "Year-end tuition" });

  const saved = await query(
    `select total_amount_due::text from term_bill_snapshots_v2
     where school_id = $1 and student_id = $2 and target_term_id = $3`,
    [schoolA, studentPromotion, targetYearB],
  );
  assert.equal(saved.rows[0].total_amount_due, "1300.00");

  const rerun = await query("select term_start_charges($1, $2, $3) as inserted", [
    schoolA,
    sourceYearEnd,
    studentPromotion,
  ]);
  assert.equal(rerun.rows[0].inserted, 0);
});

test("activates a term for every current school under tenant RLS, including newly added schools", async () => {
  await testDb.exec("begin");
  try {
    await addSchool(schoolC, "New Calendar Test", "new-calendar-test");
    await query("set local role klasora_runtime");
    await query("select set_config('app.school_id', '', true)");
    await query("select set_config('app.platform_admin', 'true', true)");

    const unrestrictedUpdate = await query(
      "update terms set is_active=false where is_active returning id",
    );
    assert.equal(
      unrestrictedUpdate.rows.length,
      0,
      "platform access alone must not write cross-school",
    );

    const template = await query(
      "select name, starts_on::text, ends_on::text from academic_years where id=$1",
      [yearA],
    );
    const schools = await query("select id from schools order by id");
    assert.ok(schools.rows.some((school) => school.id === schoolC));

    for (const { id } of schools.rows) {
      await query("select set_config('app.school_id', $1, true)", [id]);
      await query("update terms set is_active=false where school_id=$1 and is_active", [id]);
      await query("update academic_years set is_current=false where school_id=$1 and is_current", [
        id,
      ]);
      await query(
        `insert into academic_years(school_id, name, starts_on, ends_on, is_current)
         values ($1, $2, $3::date, $4::date, false)
         on conflict(school_id, name) do nothing`,
        [id, template.rows[0].name, template.rows[0].starts_on, template.rows[0].ends_on],
      );
      await query(
        `insert into terms(
           school_id, academic_year_id, name, starts_on, ends_on, is_active, dates_configured
         )
         select $1, year.id, 'Term 2', year.starts_on, year.ends_on, false, false
         from academic_years year
         where year.school_id=$1 and year.name=$2
         on conflict(academic_year_id, name) do nothing`,
        [id, template.rows[0].name],
      );
      await query(
        `update terms term set is_active=true
         from academic_years year
         where year.id=term.academic_year_id and year.school_id=term.school_id
           and term.school_id=$1 and year.name=$2 and term.name='Term 2'`,
        [id, template.rows[0].name],
      );
      await query("update academic_years set is_current=true where school_id=$1 and name=$2", [
        id,
        template.rows[0].name,
      ]);
    }

    const active = await query(
      `select term.school_id, year.is_current, term.is_active
       from terms term
       join academic_years year
         on year.id=term.academic_year_id and year.school_id=term.school_id
       where term.name='Term 2' and year.name=$1
       order by term.school_id`,
      [template.rows[0].name],
    );
    assert.equal(active.rows.length, schools.rows.length);
    assert.ok(active.rows.every((row) => row.is_active && row.is_current));
  } finally {
    await testDb.exec("rollback");
  }
});

test("adds optional school bill payment settings without requiring values", async () => {
  await applyMigration("0045_school_bill_payment_settings.sql");
  const columns = await query(
    `select column_name, is_nullable
     from information_schema.columns
     where table_schema='public' and table_name='schools'
       and column_name in ('bill_address','bill_payment_details','bill_payment_due_date')
     order by column_name`,
  );
  assert.deepEqual(columns.rows, [
    { column_name: "bill_address", is_nullable: "YES" },
    { column_name: "bill_payment_details", is_nullable: "YES" },
    { column_name: "bill_payment_due_date", is_nullable: "YES" },
  ]);
});
