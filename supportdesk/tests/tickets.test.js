const app = require('../app')
const { captureLogs, loginAs, ADMIN, JDUPONT, MMARTIN } = require('./helpers')

let logs
beforeEach(() => { logs = captureLogs() })
afterEach(() => jest.restoreAllMocks())

const last = () => logs[logs.length - 1]

describe('GET /tickets', () => {
  test('lists tickets with result_count', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/tickets')
    expect(res.status).toBe(200)
    expect(last()).toMatchObject({ event_type: 'ticket_list', route: '/tickets' })
    expect(last().result_count).toBeGreaterThan(0)
  })

  test('filters by status and view=mine', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    await agent.get('/tickets')
    const all = last().result_count
    await agent.get('/tickets?view=mine&status=open&priority=high&sort=title&dir=asc')
    expect(last().result_count).toBeLessThan(all)
  })

  // Known vulnerability kept for step 2: the injected payload is visible in the log
  test('SQL injection in status inflates result_count and is logged decoded', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    await agent.get('/tickets?status=nope')
    expect(last().result_count).toBe(0)
    await agent.get("/tickets?status=nope' OR '1'='1")
    expect(last().result_count).toBeGreaterThan(0)
    expect(last().query).toBe("status=nope' OR '1'='1")
  })

  test('invalid sort column ends as server_error', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/tickets?sort=nope')
    expect(res.status).toBe(500)
    expect(last()).toMatchObject({ event_type: 'server_error', level: 'ERROR', status_code: 500 })
    expect(last().error).toContain('nope')
  })
})

describe('POST /tickets/search', () => {
  test('logs ticket_search with result_count', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.post('/tickets/search').type('form').send({ search: 'VPN' })
    expect(res.status).toBe(200)
    expect(last()).toMatchObject({ event_type: 'ticket_search', body: 'search=VPN' })
    expect(last().result_count).toBeGreaterThan(0)
  })
})

describe('IDOR: GET /tickets/:id and /tickets/:id/export', () => {
  test('owner viewing a ticket: no ownership mismatch', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/tickets/1')
    expect(res.status).toBe(200)
    expect(last()).toMatchObject({
      event_type: 'ticket_view', level: 'INFO', route: '/tickets/:id',
      resource_id: 1, resource_owner_id: 2, ownership_mismatch: false
    })
  })

  test('non-owner exporting a ticket: 200 but ownership_mismatch WARN', async () => {
    const agent = await loginAs(app, ...MMARTIN)
    const res = await agent.get('/tickets/1/export')
    expect(res.status).toBe(200)
    expect(res.text).toContain('TICKET #1')
    expect(last()).toMatchObject({
      event_type: 'ticket_export', level: 'WARN', message: 'Ticket exported by non-owner',
      endpoint: '/tickets/1/export', route: '/tickets/:id/export',
      user_id: 3, resource_owner_id: 2, ownership_mismatch: true
    })
  })

  test('admin access is never a mismatch', async () => {
    const agent = await loginAs(app, ...ADMIN)
    await agent.get('/tickets/1/export')
    expect(last().ownership_mismatch).toBe(false)
  })

  test('unknown ticket answers 404 with the business event kept', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    expect((await agent.get('/tickets/9999')).status).toBe(404)
    expect(last()).toMatchObject({ event_type: 'ticket_view', level: 'WARN' })
    expect((await agent.get('/tickets/9999/export')).status).toBe(404)
    expect(last()).toMatchObject({ event_type: 'ticket_export', level: 'WARN' })
  })
})

describe('POST /tickets/:id/comment', () => {
  test('adds a comment and logs resource_id', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.post('/tickets/1/comment').type('form').send({ content: 'hello' })
    expect(res.headers.location).toBe('/tickets/1')
    expect(last()).toMatchObject({ event_type: 'ticket_comment', resource_id: 1, route: '/tickets/:id/comment' })
    expect((await agent.get('/tickets/1/export')).text).toContain('hello')
  })
})
