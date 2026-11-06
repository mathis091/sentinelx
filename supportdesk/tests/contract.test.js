// CONTRACT §10: every log line is valid JSON with the mandatory fields,
// and /metrics is parsable Prometheus text
const request = require('supertest')
const app = require('../app')
const { captureLogs, loginAs, JDUPONT, MMARTIN } = require('./helpers')

let logs
beforeEach(() => { logs = captureLogs() })
afterEach(() => jest.restoreAllMocks())

const last = () => logs[logs.length - 1]

// §3.3: mandatory fields, plus HTTP fields on request events
const MANDATORY = ['timestamp', 'level', 'service', 'event_type', 'message']
const HTTP = ['request_id', 'srcip', 'socket_ip', 'method', 'endpoint', 'route', 'status_code', 'duration_ms']
const LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('log contract (§3)', () => {
  test('every line has the mandatory and HTTP fields with the right types', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    await agent.get('/tickets')
    await agent.get('/tickets/1/export')
    await agent.get('/kb/view?doc=nope.html')
    await request(app).get('/nope')

    expect(logs.length).toBeGreaterThanOrEqual(5)
    for (const line of logs) {
      for (const field of [...MANDATORY, ...HTTP]) expect(line).toHaveProperty(field)
      expect(line.service).toBe('supportdesk')
      expect(LEVELS).toContain(line.level)
      expect(new Date(line.timestamp).toISOString()).toBe(line.timestamp)
      expect(line.request_id).toMatch(UUID)
      expect(Number.isInteger(line.status_code)).toBe(true)
      expect(typeof line.duration_ms).toBe('number')
    }
  })

  test('request_id is returned in the X-Request-Id header', async () => {
    const res = await request(app).get('/login')
    expect(res.headers['x-request-id']).toBe(last().request_id)
  })

  test('srcip follows X-Forwarded-For, socket_ip keeps the TCP peer (§6)', async () => {
    await request(app).get('/login').set('X-Forwarded-For', '203.0.113.42')
    expect(last()).toMatchObject({ srcip: '203.0.113.42', forwarded_for: '203.0.113.42' })
    expect(last().socket_ip).not.toBe('203.0.113.42')
  })

  test('unknown path: not_found WARN on route "unmatched"', async () => {
    const res = await request(app).get('/nope?x=1')
    expect(res.status).toBe(404)
    expect(last()).toMatchObject({
      event_type: 'not_found', level: 'WARN', route: 'unmatched', endpoint: '/nope', query: 'x=1'
    })
  })

  test('plain request without business event is http_request', async () => {
    await request(app).get('/')
    expect(last()).toMatchObject({ event_type: 'http_request', level: 'INFO', route: '/', status_code: 302 })
  })

  test('user agent is truncated to 512 characters', async () => {
    await request(app).get('/login').set('User-Agent', 'a'.repeat(600))
    expect(last().user_agent).toHaveLength(512)
  })

  test('static files are neither logged nor counted (§3.6)', async () => {
    const res = await request(app).get('/kb/vpn-guide.html')
    expect(res.status).toBe(200)
    expect(logs).toHaveLength(0)
  })
})

// Minimal Prometheus text format check: HELP/TYPE comments, then
// `name{label="value",...} number` samples
const SAMPLE = /^[a-zA-Z_:][a-zA-Z0-9_:]*(\{([a-zA-Z_][a-zA-Z0-9_]*="([^"\\]|\\.)*",?)*\})? (-?[0-9.e+-]+|NaN|[+-]Inf)$/
const COMMENT = /^# (HELP|TYPE) [a-zA-Z_:][a-zA-Z0-9_:]* .+$/

function scrape () {
  return request(app).get('/metrics')
}

function value (text, series) {
  const line = text.split('\n').find(l => l.startsWith(series + ' '))
  return line ? Number(line.split(' ').pop()) : 0
}

describe('metrics contract (§4)', () => {
  test('/metrics is valid Prometheus text exposition', async () => {
    const res = await scrape()
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/^text\/plain/)
    for (const line of res.text.split('\n').filter(Boolean)) {
      expect(line).toMatch(line.startsWith('#') ? COMMENT : SAMPLE)
    }
  })

  test('exposes the application metrics of §4.2', async () => {
    const { text } = await scrape()
    for (const name of [
      'supportdesk_http_requests_total', 'supportdesk_http_request_duration_seconds',
      'supportdesk_auth_attempts_total', 'supportdesk_security_events_total', 'supportdesk_app_info'
    ]) expect(text).toContain(`# TYPE ${name}`)
    expect(text).toContain('supportdesk_app_info{version="v1"} 1')
  })

  test('/metrics is neither logged nor counted (§3.6)', async () => {
    await scrape()
    const { text } = await scrape()
    expect(logs).toHaveLength(0)
    expect(text).not.toContain('route="/metrics"')
  })

  test('requests, auth attempts and IDOR are counted with bounded labels', async () => {
    const before = (await scrape()).text
    const agent = await loginAs(app, ...MMARTIN)
    await request(app).post('/login').type('form').send({ email: 'x@x.local', password: 'x' })
    await agent.get('/tickets/1/export')
    const after = (await scrape()).text

    const diff = s => value(after, s) - value(before, s)
    expect(diff('supportdesk_auth_attempts_total{result="success"}')).toBe(1)
    expect(diff('supportdesk_auth_attempts_total{result="failure"}')).toBe(1)
    expect(diff('supportdesk_security_events_total{event_type="ticket_export"}')).toBe(1)
    expect(diff('supportdesk_http_requests_total{method="GET",route="/tickets/:id/export",status_code="200"}')).toBe(1)
    // §4.3: the real path never becomes a label
    expect(after).not.toContain('/tickets/1/export')
  })
})
