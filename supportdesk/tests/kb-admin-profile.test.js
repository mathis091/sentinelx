const app = require('../app')
const { captureLogs, loginAs, ADMIN, JDUPONT } = require('./helpers')

let logs
beforeEach(() => { logs = captureLogs() })
afterEach(() => jest.restoreAllMocks())

const last = () => logs[logs.length - 1]

describe('GET /kb and /kb/view', () => {
  // express.static (mounted first) redirects /kb to /kb/ because public/kb exists
  test('lists the documents', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    expect((await agent.get('/kb')).headers.location).toBe('/kb/')
    const res = await agent.get('/kb/')
    expect(res.status).toBe(200)
    expect(res.text).toContain('vpn-guide.html')
  })

  test('views a document and logs doc', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/kb/view?doc=vpn-guide.html')
    expect(res.status).toBe(200)
    expect(last()).toMatchObject({ event_type: 'kb_view', level: 'INFO', doc: 'vpn-guide.html' })
  })

  test('missing document: kb_view raised to WARN by the 404', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/kb/view?doc=nope.html')
    expect(res.status).toBe(404)
    expect(last()).toMatchObject({ event_type: 'kb_view', level: 'WARN', status_code: 404 })
  })

  // Known vulnerability kept for step 2: the traversal payload is logged as is
  test('path traversal reads files outside public/kb', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/kb/view?doc=../../package.json')
    expect(res.status).toBe(200)
    expect(res.text).toContain('supportdesk')
    expect(last().doc).toBe('../../package.json')
  })

  test('missing doc parameter ends as server_error', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/kb/view')
    expect(res.status).toBe(500)
    expect(last()).toMatchObject({ event_type: 'server_error', level: 'ERROR' })
  })
})

describe('GET /admin and POST /admin/fetch', () => {
  test('admin panel logs admin_access', async () => {
    const agent = await loginAs(app, ...ADMIN)
    const res = await agent.get('/admin')
    expect(res.status).toBe(200)
    expect(last()).toMatchObject({ event_type: 'admin_access', user: 'admin' })
  })

  // No outbound traffic: port 1 on localhost refuses the connection
  test('fetch logs target_url and target_host (SSRF)', async () => {
    const agent = await loginAs(app, ...ADMIN)
    const res = await agent.post('/admin/fetch').type('form').send({ url: 'http://127.0.0.1:1/' })
    expect(res.status).toBe(200)
    expect(last()).toMatchObject({
      event_type: 'admin_fetch', level: 'WARN', target_url: 'http://127.0.0.1:1/', target_host: '127.0.0.1'
    })
  })

  test('invalid URL: no target_host', async () => {
    const agent = await loginAs(app, ...ADMIN)
    await agent.post('/admin/fetch').type('form').send({ url: 'not a url' })
    expect(last()).toMatchObject({ event_type: 'admin_fetch', target_url: 'not a url' })
    expect(last()).not.toHaveProperty('target_host')
  })
})

describe('/profile', () => {
  test('shows and updates the profile', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    expect((await agent.get('/profile')).status).toBe(200)
    const res = await agent.post('/profile').type('form').send({ display_name: 'Jean', theme: 'dark' })
    expect(res.headers.location).toBe('/profile')
    expect(last()).toMatchObject({ event_type: 'profile_update', user: 'jdupont' })
  })
})
