import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test, { type TestContext } from 'node:test'
import { hashPassword } from 'better-auth/crypto'
import { and, eq, inArray } from 'drizzle-orm'
import { createApp } from '../src/app.js'
import { configureAuth } from '../src/auth.js'
import { connectDatabase } from '../src/db/database.js'
import {
  account,
  attachment,
  attachmentCleanup,
  patientCard,
  patientCase,
  person,
  referenceEntry,
  user,
} from '../src/db/schema.js'
import { S3AttachmentStorage } from '../src/patients/attachment-storage.js'
import { createWorkspace } from '../src/workspaces/workspace-operations.js'

async function startObjectStore(t: TestContext) {
  const objects = new Map<string, Buffer>()
  const unavailableForDeletion = new Set<string>()
  const server = createServer(async (request, response) => {
    const key = new URL(request.url ?? '/', 'http://localhost').pathname.split('/').at(-1) ?? ''
    if (request.method === 'PUT') {
      const source = request.headers['x-amz-copy-source']
      if (typeof source === 'string') {
        const bytes = objects.get(decodeURIComponent(source).split('/').at(-1) ?? '')
        if (!bytes) {
          response.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>')
          return
        }
        objects.set(key, bytes)
        response.end('<CopyObjectResult><ETag>"copied"</ETag></CopyObjectResult>')
        return
      }
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
      objects.set(key, Buffer.concat(chunks))
      response.end()
      return
    }
    if (request.method === 'DELETE') {
      if (unavailableForDeletion.has(key)) {
        response.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>')
        return
      }
      objects.delete(key)
      response.writeHead(204).end()
      return
    }
    const bytes = objects.get(key)
    if (!bytes) {
      response.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>')
      return
    }
    const range = /^bytes=0-(\d+)$/.exec(request.headers.range ?? '')
    if (range) {
      const sample = bytes.subarray(0, Number(range[1]) + 1)
      response.writeHead(206, { 'Content-Range': `bytes 0-${sample.length - 1}/${bytes.length}` }).end(sample)
      return
    }
    response.writeHead(200, { 'Content-Length': bytes.length }).end(request.method === 'HEAD' ? undefined : bytes)
  }).listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve()))))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const storage = new S3AttachmentStorage({
    endpoint: `http://127.0.0.1:${address.port}`,
    region: 'us-east-1',
    bucket: 'synthetic-attachments',
    accessKeyId: 'synthetic-key',
    secretAccessKey: 'synthetic-secret',
    forcePathStyle: true,
  })
  return { storage, objects, unavailableForDeletion }
}

const origin = 'http://localhost:5173'
const secret = 'synthetic-data-integrity-auth-secret-for-tests-only'
const cronSecret = 'synthetic-data-integrity-cron-secret'
const email = 'doctor@example.test'
const password = 'demo-password'

function manualEvent(eventType: string, notes = 'Synthetic note') {
  return {
    eventType,
    status: 'completed',
    referralDate: null,
    targetStartDate: null,
    targetEndDate: null,
    scheduledDate: null,
    scheduledTime: null,
    actualStartDate: '2025-06-01',
    actualEndDate: null,
    notes,
    result: null,
    specialist: null,
  }
}

test('data integrity against a dedicated PostgreSQL test database', async t => {
  const connectionString = process.env.MEDFICHA_TEST_DATABASE_URL
  assert.ok(connectionString, 'Set MEDFICHA_TEST_DATABASE_URL to an empty, migrated test database.')
  const db = connectDatabase({ connectionString })
  t.after(() => db.$client.end())

  assert.deepEqual(await db.select({ id: user.id }).from(user).limit(1), [], 'Use a fresh test database.')
  const doctorId = randomUUID()
  await db.insert(user).values({ id: doctorId, email, name: 'Synthetic Doctor', role: 'doctor', isRegistryAdmin: true })
  await db.insert(account).values({
    id: randomUUID(),
    accountId: doctorId,
    providerId: 'credential',
    userId: doctorId,
    password: await hashPassword(password),
  })
  const workspace = await createWorkspace(db, doctorId, {
    name: 'Synthetic Journal',
    clinicId: null,
    specialty: 'obgyn',
    defaultCaseType: 'general',
    minimumPatientAge: 0,
  })
  const [profile] = await db
    .insert(person)
    .values({ lastName: 'Example', firstName: 'Ada', birthDate: '1994-01-02', createdByUserId: doctorId })
    .returning({ id: person.id })
  const [card] = await db
    .insert(patientCard)
    .values({ personId: profile.id, workspaceId: workspace.id })
    .returning({ id: patientCard.id })
  const [observation] = await db
    .insert(patientCase)
    .values({ patientCardId: card.id, caseType: 'general', generalStatus: 'monitoring' })
    .returning({ id: patientCase.id })

  const { storage, objects, unavailableForDeletion } = await startObjectStore(t)
  const auth = configureAuth(db, { appOrigin: origin, secret })
  const { app } = createApp({ db, auth, storage, uploadSecret: secret, allowedOrigins: [origin], cronSecret })
  const login = await app.request(`${origin}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(login.status, 200)
  const cookie = login.headers
    .getSetCookie()
    .find(value => value.startsWith('medficha.session_token='))
    ?.split(';')[0]
  assert.ok(cookie)
  const patientPath = `/api/workspaces/${workspace.id}/patients/${card.id}`
  const observationPath = `${patientPath}/observations/${observation.id}`

  async function request(method: string, path: string, expected: number | number[], body?: unknown) {
    const response = await app.request(origin + path, {
      method,
      headers: {
        Cookie: cookie ?? '',
        Origin: origin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const statuses = Array.isArray(expected) ? expected : [expected]
    assert.ok(
      statuses.includes(response.status),
      `${method} ${path}: ${response.status} ${await response.clone().text()}`,
    )
    return response
  }

  await t.test('stored S3 bytes survive staging replay, replacement, rejection and queue retries', async () => {
    const { id: noteId } = await (
      await request('POST', `${patientPath}/notes`, 201, {
        visibility: 'clinical',
        text: 'Synthetic attachment test',
      })
    ).json()
    const files = `${patientPath}/notes/${noteId}/attachments`
    const initial = Buffer.from('%PDF-1.7\nfirst file\n')
    const replay = Buffer.from('%PDF-1.7\nother file\n')
    const replacement = Buffer.from('%PDF-1.7\nreplacement file\n')
    const invalid = Buffer.from('Synthetic unrecognized format')

    async function stage(bytes: Buffer, replaceFileId?: string) {
      const intent = await (
        await request('POST', `${files}/upload-intent`, 200, {
          fileName: 'synthetic.pdf',
          byteSize: bytes.length,
          replaceFileId,
        })
      ).json()
      assert.equal(
        (await fetch(intent.uploadUrl, { method: intent.method, headers: intent.headers, body: new Uint8Array(bytes) }))
          .status,
        200,
      )
      return intent
    }

    async function download(fileId: string) {
      const redirected = await request('GET', `${files}/${fileId}/content`, 302)
      const url = redirected.headers.get('Location')
      assert.ok(url)
      const response = await fetch(url)
      assert.equal(response.status, 200)
      return Buffer.from(await response.arrayBuffer())
    }

    const stageKey = (url: string) => new URL(url).pathname.split('/').at(-1) ?? ''
    const first = await stage(initial)
    const commit = () => request('POST', `${files}/commit`, [201, 400], { uploadToken: first.uploadToken })
    const commits = await Promise.all([commit(), commit()])
    assert.deepEqual(commits.map(response => response.status).sort(), [201, 400])
    const confirmed = commits.find(response => response.status === 201)
    assert.ok(confirmed)
    const file = await confirmed.json()
    const [saved] = await db.select().from(attachment).where(eq(attachment.id, file.id))
    assert.notEqual(saved.storageKey, stageKey(first.uploadUrl))
    assert.deepEqual(objects.get(saved.storageKey), initial)
    assert.equal((await fetch(first.uploadUrl, { method: 'PUT', body: replay })).status, 200)
    assert.deepEqual(objects.get(stageKey(first.uploadUrl)), replay)
    await request('POST', `${files}/commit`, 400, { uploadToken: first.uploadToken })
    assert.deepEqual(await download(file.id), initial)
    const [stagingReservation] = await db
      .select()
      .from(attachmentCleanup)
      .where(eq(attachmentCleanup.storageKey, stageKey(first.uploadUrl)))
    assert.ok(stagingReservation.after > new Date())

    const bad = await stage(invalid, file.id)
    await request('POST', `${files}/commit`, 415, { uploadToken: bad.uploadToken })
    assert.deepEqual(await download(file.id), initial)
    assert.equal(objects.size, 3)

    const next = await stage(replacement, file.id)
    unavailableForDeletion.add(saved.storageKey)
    const replaced = await (await request('POST', `${files}/commit`, 200, { uploadToken: next.uploadToken })).json()
    assert.equal(replaced.id, file.id)
    assert.deepEqual(await download(file.id), replacement)
    const [queued] = await db.select().from(attachmentCleanup).where(eq(attachmentCleanup.storageKey, saved.storageKey))
    assert.ok(queued)
    unavailableForDeletion.delete(saved.storageKey)
    const stagedKeys = [first, bad, next].map(intent => stageKey(intent.uploadUrl))
    await db
      .update(attachmentCleanup)
      .set({ after: new Date(0) })
      .where(inArray(attachmentCleanup.storageKey, stagedKeys))
    const cleaned = await app.request(`${origin}/api/cron/cleanup-attachments`, {
      headers: { Authorization: `Bearer ${cronSecret}` },
    })
    assert.equal(cleaned.status, 200)
    assert.deepEqual(await cleaned.json(), { pending: 0 })
    for (const key of [saved.storageKey, ...stagedKeys]) assert.equal(objects.has(key), false)
    assert.deepEqual(await download(file.id), replacement)
    await request('DELETE', `${files}/${file.id}`, 204)
    assert.equal(objects.size, 0)
    await request('GET', `${files}/${file.id}/content`, 404)
  })

  await t.test('reference edits and neighboring diagnosis edits preserve recorded insulin', async () => {
    const pregnancy = await (
      await request('POST', `${patientPath}/observations`, 201, {
        caseType: 'pregnancy',
        status: 'active',
        previousCsCount: null,
        regDate: null,
        regWeeks: null,
        regDays: null,
        chorionCount: null,
      })
    ).json()
    const [gdm] = await db
      .select()
      .from(referenceEntry)
      .where(and(eq(referenceEntry.catalog, 'diagnosis'), eq(referenceEntry.code, 'gdm')))
    const path = `/api/references/${gdm.id}`
    const diagnoses = [
      { code: 'gdm', value: 'insulin' },
      { code: 'other', text: 'Original synthetic diagnosis' },
    ]
    const save = () => request('PATCH', `${patientPath}/observations/${pregnancy.id}/diagnoses`, 204, { diagnoses })
    const read = async () => {
      const detail = await (await request('GET', patientPath, 200)).json()
      return detail.current.find((item: { id: string }) => item.id === pregnancy.id).diagnoses
    }
    await save()

    const incompatible = await request('PATCH', path, 400, { definition: { param: 'none' } })
    assert.equal((await incompatible.json()).code, 'diagnosis_parameter_format_in_use')
    assert.ok(gdm.definition && 'param' in gdm.definition)
    const withoutInsulin = gdm.definition.options?.filter(option => option.value !== 'insulin')
    const removed = await request('PATCH', path, 400, { definition: { ...gdm.definition, options: withoutInsulin } })
    assert.equal((await removed.json()).code, 'diagnosis_parameter_option_in_use')

    diagnoses[1].text = 'Edited synthetic diagnosis'
    await save()
    assert.deepEqual(await read(), diagnoses)
    await request('POST', '/api/references', 201, {
      catalog: 'diagnosis',
      code: 'gdm_new_format',
      labels: { en: 'Synthetic diagnosis', ru: 'Тестовый диагноз' },
      definition: { param: 'none' },
    })
    await request('PATCH', path, 200, { archived: true, definition: gdm.definition })
    diagnoses[1].text = 'Edited with an archived neighbor'
    await save()
    assert.deepEqual(await read(), diagnoses)

    // Simulate an archived definition changed by an older release.
    await db
      .update(referenceEntry)
      .set({ definition: { param: 'none' } })
      .where(eq(referenceEntry.id, gdm.id))
    diagnoses[1].text = 'Edited with a historical parameter'
    await save()
    assert.deepEqual(await read(), diagnoses)
  })

  await t.test('manual event types are checked on assignment and preserved on historical edits', async () => {
    const type = await (
      await request('POST', '/api/references', 201, {
        catalog: 'event_type',
        code: 'synthetic_event',
        labels: { en: 'Synthetic event', ru: 'Тестовое событие' },
      })
    ).json()
    const events = `${observationPath}/events`
    const historical = await (await request('POST', events, 201, manualEvent(type.code))).json()
    await request('PATCH', `/api/references/${type.id}`, 200, { archived: true })
    for (const [code, reason] of [
      [type.code, 'archived_event_type'],
      ['first_screening_pc', 'event_type_case_mismatch'],
    ]) {
      const rejected = await request('POST', events, 400, manualEvent(code))
      assert.equal((await rejected.json()).code, reason)
    }
    const custom = await (await request('POST', events, 201, manualEvent('Synthetic custom type'))).json()
    const historicalEdit = { ...manualEvent(type.code, 'Edited historical note'), actualStartDate: '2025-06-02' }
    await request('PATCH', `${events}/${historical.id}`, 204, historicalEdit)
    for (const [code, reason] of [
      [type.code, 'archived_event_type'],
      ['first_screening_pc', 'event_type_case_mismatch'],
    ]) {
      const rejected = await request('PATCH', `${events}/${custom.id}`, 400, manualEvent(code))
      assert.equal((await rejected.json()).code, reason)
    }
    await request('PATCH', `${events}/${custom.id}`, 204, manualEvent('Corrected custom type'))
    const detail = await (await request('GET', patientPath, 200)).json()
    const observationEvents = detail.current.find((item: { id: string }) => item.id === observation.id).events
    const saved = observationEvents.find((item: { id: string }) => item.id === historical.id)
    assert.equal(saved.eventType, type.code)
    assert.equal(saved.notes, historicalEdit.notes)
    assert.equal(saved.actualStartDate, historicalEdit.actualStartDate)
    assert.equal(
      observationEvents.find((item: { id: string }) => item.id === custom.id).eventType,
      'Corrected custom type',
    )
  })
})
