import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { hashPassword } from 'better-auth/crypto'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createApp } from '../src/app.js'
import { configureAuth } from '../src/auth.js'
import { connectDatabase } from '../src/db/database.js'
import { portClinicalData } from '../src/db/port-clinical-data.js'
import { seedDefaultReferences } from '../src/db/references-seed.js'
import {
  account,
  caseEvent,
  caseFinding,
  patientCard,
  patientCase,
  person,
  personClinical,
  personClinicalChange,
  referenceEntry,
  user,
  workspace,
} from '../src/db/schema.js'
import { patientResponse } from '../src/patients/patient-contract.js'
import { LocalAttachmentStorage } from '../src/patients/storage/local-storage.js'
import { obgynCard, obgynDiagnoses, pregnancyCase } from '../src/specialties/obgyn/schema.js'

const origin = 'http://localhost:5173'
const secret = 'synthetic-clinical-profile-secret-for-test-only'
const password = 'synthetic-password'
const migrations = fileURLToPath(new URL('../drizzle', import.meta.url))

test('upgrade from the original schema and keep patients usable in their journals', async t => {
  const connectionString = process.env.MEDFICHA_TEST_DATABASE_URL
  assert.ok(connectionString, 'Use a separate empty PostgreSQL database for the transfer test.')
  const db = connectDatabase({ connectionString })
  t.after(() => db.$client.end())
  const initial = await db.execute<{ person: string | null }>(sql`select to_regclass('public.person') as person`)
  assert.equal(initial.rows[0]?.person, null, 'Use a fresh, unmigrated test database.')

  const legacy = await mkdtemp(join(tmpdir(), 'medficha-transfer-'))
  t.after(() => rm(legacy, { recursive: true, force: true }))
  const journal = JSON.parse(await readFile(join(migrations, 'meta/_journal.json'), 'utf8'))
  const [first, previousMigration] = journal.entries
  await mkdir(join(legacy, 'meta'))
  await writeFile(join(legacy, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: [first] }))
  await copyFile(join(migrations, `${first.tag}.sql`), join(legacy, `${first.tag}.sql`))
  await migrate(db, { migrationsFolder: legacy })

  const doctorId = randomUUID()
  const adminId = randomUUID()
  const doctorEmail = 'doctor@example.test'
  const adminEmail = 'registry@example.test'
  await db.insert(user).values([
    { id: doctorId, email: doctorEmail, name: 'Synthetic Doctor', role: 'doctor' },
    { id: adminId, email: adminEmail, name: 'Synthetic Administrator', role: 'doctor', isRegistryAdmin: true },
  ])
  const passwordHash = await hashPassword(password)
  await db.insert(account).values(
    [doctorId, adminId].map(id => ({
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: passwordHash,
    })),
  )
  const [journalA, journalB] = await db
    .insert(workspace)
    .values([
      { ownerId: doctorId, name: 'Synthetic pregnancy', specialty: 'obgyn', defaultCaseType: 'pregnancy' },
      { ownerId: adminId, name: 'Synthetic gynecology', specialty: 'obgyn', defaultCaseType: 'general' },
    ])
    .returning({ id: workspace.id })
  const [patient] = await db
    .insert(person)
    .values({
      lastName: 'Example',
      firstName: 'Synthetic',
      birthDate: '1995-03-04',
      createdByUserId: doctorId,
    })
    .returning({ id: person.id })
  const [solo] = await db
    .insert(person)
    .values({
      lastName: 'Solo',
      firstName: 'Synthetic',
      createdByUserId: doctorId,
    })
    .returning({ id: person.id })
  const cardId = '00000000-0000-4000-8000-000000000001'
  const secondCardId = '00000000-0000-4000-8000-000000000002'
  const soloCardId = randomUUID()
  await db.insert(patientCard).values([
    { id: cardId, workspaceId: journalA.id, personId: patient.id },
    { id: secondCardId, workspaceId: journalB.id, personId: patient.id },
    { id: soloCardId, workspaceId: journalA.id, personId: solo.id },
  ])
  await db.insert(obgynCard).values([
    { cardId, rhFactor: 'positive' },
    { cardId: secondCardId, rhFactor: 'negative' },
  ])

  const [pregnancy, previous, general] = await db
    .insert(patientCase)
    .values([
      { patientCardId: cardId, caseType: 'pregnancy' },
      {
        patientCardId: cardId,
        caseType: 'general',
        reason: 'Earlier synthetic observation',
        generalStatus: 'no_followup',
      },
      { patientCardId: secondCardId, caseType: 'general', generalStatus: 'monitoring' },
    ])
    .returning({ id: patientCase.id })
  await db.execute(sql`
    insert into obgyn.pregnancy_case (case_id, status, reg_date, reg_weeks, calculated_lmp_date, leave_start, edd)
    values (${pregnancy.id}::uuid, 'active', '2026-09-15', 14, '2026-06-09', '2027-01-05', '2027-03-16')
  `)
  const freeText = '  Synthetic free entry\nwith a second line.  '
  const denominator = 3_000_000_000
  await db.insert(obgynDiagnoses).values([
    {
      caseId: pregnancy.id,
      diagnoses: [
        { code: 'gdm', value: 'insulin' },
        { code: 'preeclampsia_risk', denominator },
        { code: 'oncocytology', value: 'LSIL' },
        { code: 'other', text: freeText },
      ],
    },
    { caseId: previous.id, diagnoses: [{ code: 'archived_legacy', text: 'Original value' }] },
  ])
  await db.execute(sql`
    insert into reference_entry (catalog, specialty, code, labels, definition, archived)
    values ('diagnosis', 'obgyn', 'archived_legacy', '{"en":"Historical entry","ru":"Историческая запись"}',
            '{"param":"text"}', true)
  `)
  const schoolId = randomUUID()
  const missedId = randomUUID()
  const dueId = randomUUID()
  const openWindowId = randomUUID()
  const systemId = randomUUID()
  const leaveId = randomUUID()
  await db.execute(sql`
    insert into case_event (id, case_id, event_type, status, scheduled_date, target_start_date, target_end_date)
    values
      (${schoolId}::uuid, ${pregnancy.id}::uuid, 'school_lesson_1', 'completed', null, null, null),
      (${missedId}::uuid, ${pregnancy.id}::uuid, 'kdc_referral', 'no_show', current_date - 5, null, null),
      (${dueId}::uuid, ${pregnancy.id}::uuid, 'Synthetic review', 'scheduled', current_date - 2, current_date - 5, current_date + 5),
      (${openWindowId}::uuid, ${pregnancy.id}::uuid, 'Synthetic window', 'target', null, current_date - 5, current_date + 5)
  `)
  await db.execute(sql`
    insert into case_event (id, case_id, event_type, source, status, target_start_date)
    values
      (${systemId}::uuid, ${pregnancy.id}::uuid, 'estimated_due_date', 'system', 'target', current_date - 1),
      (${leaveId}::uuid, ${pregnancy.id}::uuid, 'maternity_leave', 'system', 'target', current_date - 30)
  `)

  await copyFile(join(migrations, `${previousMigration.tag}.sql`), join(legacy, `${previousMigration.tag}.sql`))
  await writeFile(
    join(legacy, 'meta/_journal.json'),
    JSON.stringify({ ...journal, entries: [first, previousMigration] }),
  )
  await migrate(db, { migrationsFolder: legacy })
  await db.execute(sql`update obgyn.pregnancy_case set fetus_count = 2 where case_id = ${pregnancy.id}::uuid`)
  const manualTmk = randomUUID()
  await db.execute(sql`
    insert into case_event (id, case_id, event_type, source, status, scheduled_date)
    values (${manualTmk}::uuid, ${pregnancy.id}::uuid, 'tmk', 'manual', 'scheduled', '2099-01-01')
  `)
  await db.execute(sql`
    insert into reference_entry (catalog, specialty, code, labels, definition)
    values ('diagnosis', 'obgyn', 'oncology', '{"en":"Synthetic oncology","ru":"Тестовая онкопатология"}', '{"param":"none"}')
  `)
  await migrate(db, { migrationsFolder: migrations })
  const [upgradedTwin] = await db.select().from(pregnancyCase).where(eq(pregnancyCase.caseId, pregnancy.id))
  assert.equal(upgradedTwin.highRisk, true)
  assert.equal(upgradedTwin.tmkPlannedDate, '2027-02-02')
  const tmk = (await db.select().from(caseEvent).where(eq(caseEvent.caseId, pregnancy.id))).filter(
    event => event.eventType === 'tmk',
  )
  assert.equal(tmk.find(event => event.source === 'manual')?.id, manualTmk)
  assert.equal(tmk.find(event => event.source === 'system')?.targetStartDate, upgradedTwin.tmkPlannedDate)
  const [updatedOncology] = await db.select().from(referenceEntry).where(eq(referenceEntry.code, 'oncology'))
  assert.ok(
    updatedOncology.definition && 'param' in updatedOncology.definition && updatedOncology.definition.param === 'text',
  )
  await seedDefaultReferences(db)
  const preview = await portClinicalData(db, true)
  assert.equal(preview.clinicalProfiles, 1)
  assert.equal(preview.findings, 5)
  assert.equal(preview.events, 1)
  assert.deepEqual(preview.warnings, [
    {
      patient: 'Example Synthetic',
      personId: patient.id,
      cardId: secondCardId,
      chosen: 'positive',
      different: 'negative',
    },
  ])
  assert.deepEqual(await db.select().from(personClinical), [])
  assert.deepEqual(await portClinicalData(db), preview)
  assert.equal((await portClinicalData(db)).alreadyTransferred, true)
  assert.equal((await db.select().from(caseFinding)).length, 5)
  const [lesson] = await db.select().from(caseEvent).where(eq(caseEvent.id, schoolId))
  assert.equal(lesson.uniqueKey, 'school_lesson_1')
  assert.equal(lesson.actualStartDate, null)

  const auth = configureAuth(db, { appOrigin: origin, secret })
  const { app } = createApp({
    db,
    auth,
    storage: new LocalAttachmentStorage({ directory: legacy, secret }),
    uploadSecret: secret,
    allowedOrigins: [origin],
  })
  async function login(email: string) {
    const response = await app.request(`${origin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ email, password }),
    })
    assert.equal(response.status, 200)
    const cookie = response.headers
      .getSetCookie()
      .find(value => value.startsWith('medficha.session_token='))
      ?.split(';')[0]
    assert.ok(cookie)
    return cookie
  }
  const doctorCookie = await login(doctorEmail)
  const adminCookie = await login(adminEmail)
  async function request(method: string, path: string, status: number, cookie: string, body?: unknown) {
    const response = await app.request(origin + path, {
      method,
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    assert.equal(response.status, status, () => `${method} ${path}`)
    return response
  }
  const cardPath = `/api/workspaces/${journalA.id}/patients/${cardId}`
  const secondCardPath = `/api/workspaces/${journalB.id}/patients/${secondCardId}`
  const observationPath = `${cardPath}/observations/${pregnancy.id}`
  const readCard = async (path: string, cookie: string) =>
    patientResponse.parse(await (await request('GET', path, 200, cookie)).json())

  const card = await readCard(cardPath, doctorCookie)
  assert.equal(card.clinical.rhFactor, 'positive')
  assert.equal(card.history[0]?.id, previous.id)
  assert.equal(card.history[0]?.reason, 'Earlier synthetic observation')
  assert.equal(card.history[0]?.diagnoses[0]?.reference?.labels.en, 'Historical entry')
  const migrated = card.current[0]
  assert.ok(migrated?.caseType === 'pregnancy')
  assert.equal(migrated.id, pregnancy.id)
  assert.equal(migrated.timeline?.leaveStart, '2027-01-05')
  assert.deepEqual(
    migrated.diagnoses.map(({ reference, ...entry }) => entry),
    [
      { code: 'gdm', kind: 'diagnosis', value: 'insulin' },
      { code: 'preeclampsia_risk', kind: 'risk', denominator },
      { code: 'oncocytology', kind: 'result', value: 'LSIL' },
      { code: 'other', kind: 'note', text: freeText },
    ],
  )
  const events = new Map(migrated.events.map(event => [event.id, event]))
  assert.equal(events.get(dueId)?.needsOutcome, true, 'An appointment crosses its own deadline even in an open window.')
  assert.equal(events.get(openWindowId)?.needsOutcome, false, 'An open window does not produce an overdue warning.')
  assert.equal(events.get(missedId)?.status, 'no_show')
  assert.equal(events.get(missedId)?.needsOutcome, false)
  assert.equal(events.get(systemId)?.source, 'system')
  assert.equal(events.get(systemId)?.needsOutcome, true)
  assert.equal(events.get(leaveId)?.needsOutcome, true)
  const dueEvent = events.get(dueId)
  assert.ok(dueEvent)
  const { id, source, needsOutcome, ...eventEdit } = dueEvent
  await request('PATCH', `${observationPath}/events/${id}`, 204, doctorCookie, {
    ...eventEdit,
    scheduledDate: '2099-01-01',
  })
  assert.equal(
    (await readCard(cardPath, doctorCookie)).current[0]?.events.find(event => event.id === id)?.needsOutcome,
    false,
  )
  const missedEvent = events.get(missedId)
  assert.ok(missedEvent)
  const { id: missedEventId, source: missedSource, needsOutcome: missedWarning, ...repeat } = missedEvent
  const repeated = await (
    await request('POST', `${observationPath}/events`, 201, doctorCookie, {
      ...repeat,
      status: 'scheduled',
      scheduledDate: '2099-01-01',
    })
  ).json()
  const repeatedEvents = (await readCard(cardPath, doctorCookie)).current[0]?.events ?? []
  assert.equal(repeatedEvents.find(event => event.id === repeated.id)?.status, 'scheduled')
  assert.equal(repeatedEvents.find(event => event.id === missedEventId)?.status, 'no_show')
  await request('DELETE', `${observationPath}/events/${repeated.id}`, 204, doctorCookie)
  const remainingEvents = (await readCard(cardPath, doctorCookie)).current[0]?.events ?? []
  assert.ok(!remainingEvents.some(event => event.id === repeated.id))
  assert.equal(remainingEvents.find(event => event.id === missedEventId)?.status, 'no_show')

  await request('POST', `${observationPath}/events`, 201, doctorCookie, {
    ...repeat,
    eventType: 'maternity_leave',
    status: 'completed',
    scheduledDate: null,
    actualStartDate: '2026-11-01',
  })
  assert.equal(
    (await readCard(cardPath, doctorCookie)).current[0]?.events.find(event => event.id === leaveId)?.needsOutcome,
    false,
  )
  await db.update(pregnancyCase).set({ status: 'delivered' }).where(eq(pregnancyCase.caseId, pregnancy.id))
  const finished = (await readCard(cardPath, doctorCookie)).history.find(item => item.id === pregnancy.id)
  assert.equal(finished?.events.find(event => event.id === systemId)?.needsOutcome, false)
  await db.update(pregnancyCase).set({ status: 'active' }).where(eq(pregnancyCase.caseId, pregnancy.id))

  await request('PATCH', `${cardPath}/editing`, 403, doctorCookie, {
    expectedPersonId: patient.id,
    clinical: { rhFactor: 'negative' },
    card: {},
  })
  await request('PATCH', `/api/workspaces/${journalA.id}/patients/${soloCardId}/editing`, 204, doctorCookie, {
    expectedPersonId: solo.id,
    clinical: { rhFactor: 'positive' },
    card: {},
  })
  await request('PATCH', `/api/people/${patient.id}`, 200, adminCookie, {
    lastName: 'Example',
    firstName: 'Synthetic',
    patronymic: null,
    surnameHistory: [],
    birthDate: '1995-03-04',
    clinical: { rhFactor: 'negative' },
  })
  assert.equal((await readCard(cardPath, doctorCookie)).clinical.rhFactor, 'negative')
  const otherCard = await readCard(secondCardPath, adminCookie)
  assert.equal(otherCard.clinical.rhFactor, 'negative')
  assert.equal(otherCard.current[0]?.id, general.id)
  const [change] = await db.select().from(personClinicalChange).where(eq(personClinicalChange.personId, patient.id))
  assert.equal(change.authorId, adminId)
  assert.equal(change.previousRhFactor, 'positive')
  assert.equal(change.rhFactor, 'negative')
  assert.equal((await portClinicalData(db)).alreadyTransferred, true)
  assert.equal((await readCard(cardPath, doctorCookie)).clinical.rhFactor, 'negative')

  const referencesPath = `/api/workspaces/${journalA.id}/references`
  const refBefore = await (await request('GET', referencesPath, 200, doctorCookie)).json()
  assert.ok(refBefore.some((entry: { code: string }) => entry.code === 'gdm'))
  await request('GET', referencesPath, 403, adminCookie)
  const [gdm] = await db.select({ id: referenceEntry.id }).from(referenceEntry).where(eq(referenceEntry.code, 'gdm'))
  await request('PATCH', `/api/references/${gdm.id}`, 200, adminCookie, { specialties: [] })
  const refAfter = await (await request('GET', referencesPath, 200, doctorCookie)).json()
  assert.ok(!refAfter.some((entry: { code: string }) => entry.code === 'gdm'))
  await request('PATCH', `${secondCardPath}/observations/${general.id}/diagnoses`, 400, adminCookie, {
    diagnoses: [{ code: 'gdm', value: 'insulin' }],
  })
  await request('PATCH', `${observationPath}/diagnoses`, 204, doctorCookie, {
    diagnoses: [
      { code: 'gdm', value: 'insulin' },
      { code: 'preeclampsia_risk', denominator },
      { code: 'oncocytology', value: 'LSIL' },
      { code: 'other', text: freeText },
      { code: 'other', text: 'Another free entry' },
    ],
  })
  const preserved = (await readCard(cardPath, doctorCookie)).current[0]?.diagnoses ?? []
  assert.equal(preserved[0]?.reference?.labels.en, 'Diabetes')
  assert.equal(preserved[3]?.text, freeText)
  assert.equal(preserved[4]?.text, 'Another free entry')

  await request('PATCH', observationPath, 204, doctorCookie, {
    caseType: 'pregnancy',
    status: 'active',
    highRisk: false,
    regDate: '2026-09-15',
    regWeeks: 14,
    regDays: null,
    fetusCount: 2,
    chorionCount: null,
    previousCsCount: null,
  })
  await migrate(db, { migrationsFolder: migrations })
  const afterRerun = (await readCard(cardPath, doctorCookie)).current[0]
  assert.ok(afterRerun.caseType === 'pregnancy')
  assert.equal(afterRerun.highRisk, false)
  assert.equal(
    afterRerun.events.some(event => event.id === manualTmk),
    true,
  )
  assert.ok(!afterRerun.events.some(event => event.source === 'system' && event.eventType === 'tmk'))
})
