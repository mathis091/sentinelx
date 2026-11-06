const request = require('supertest')
const app = require('../app')
const { captureLogs, loginAs, ADMIN, JDUPONT } = require('./helpers')

let logs
beforeEach(() => { logs = captureLogs() })
afterEach(() => jest.restoreAllMocks())

const last = () => logs[logs.length - 1]

describe('POST /login', () => {
  test('success redirects to the dashboard and logs auth_success', async () => {
    const res = await request(app).post('/login').type('form')
      .send({ email: ADMIN[0], password: ADMIN[1] })
    expect(res.status).toBe(302)
    expect(res.headers.location).toBe('/dashboard')
    expect(last()).toMatchObject({
      event_type: 'auth_success', level: 'INFO', login: ADMIN[0], user: 'admin', status_code: 302
    })
  })

  test('bad password answers 302 too, logged as auth_failure WARN', async () => {
    const res = await request(app).post('/login').type('form')
      .send({ email: ADMIN[0], password: 'wrong' })
    expect(res.status).toBe(302)
    expect(res.headers.location).toBe('/login?error=1')
    expect(last()).toMatchObject({
      event_type: 'auth_failure', level: 'WARN', login: ADMIN[0], user: 'admin', failure_reason: 'bad_password'
    })
  })

  test('unknown account is logged as anonymous / unknown_user', async () => {
    await request(app).post('/login').type('form').send({ email: 'ghost@x.local', password: 'x' })
    expect(last()).toMatchObject({
      event_type: 'auth_failure', login: 'ghost@x.local', user: 'anonymous', failure_reason: 'unknown_user'
    })
  })

  test('password is masked in the logged body', async () => {
    await request(app).post('/login').type('form').send({ email: ADMIN[0], password: 'S3cret!' })
    expect(last().body).toBe(`email=${ADMIN[0]}&password=***`)
    expect(JSON.stringify(logs)).not.toContain('S3cret!')
  })
})

describe('GET /login and /logout', () => {
  test('login page renders for anonymous users', async () => {
    const res = await request(app).get('/login')
    expect(res.status).toBe(200)
  })

  test('login page redirects an authenticated user', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/login')
    expect(res.headers.location).toBe('/dashboard')
  })

  test('logout keeps the identity although the session is destroyed', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/logout')
    expect(res.headers.location).toBe('/login')
    expect(last()).toMatchObject({ event_type: 'logout', user: 'jdupont', user_id: 2, role: 'user' })
  })
})

describe('access control', () => {
  test('protected route without session logs auth_required', async () => {
    const res = await request(app).get('/tickets')
    expect(res.headers.location).toBe('/login')
    expect(last()).toMatchObject({ event_type: 'auth_required', level: 'WARN', user: 'anonymous' })
  })

  test('admin route as a user answers 403 access_denied', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/admin')
    expect(res.status).toBe(403)
    expect(last()).toMatchObject({ event_type: 'access_denied', level: 'WARN', user: 'jdupont' })
  })

  test('forged session cookie is rejected like no session', async () => {
    const res = await request(app).get('/tickets')
      .set('Cookie', 'connect.sid=s%3Aforged-session-id.forgedsignature')
    expect(res.headers.location).toBe('/login')
    expect(last()).toMatchObject({ event_type: 'auth_required', user: 'anonymous' })
  })

  test('real session cookie with a tampered signature is rejected', async () => {
    const login = await request(app).post('/login').type('form')
      .send({ email: ADMIN[0], password: ADMIN[1] })
    const cookie = login.headers['set-cookie'][0].split(';')[0] // connect.sid=s%3A<id>.<sig>
    const tampered = cookie.slice(0, -4) + (cookie.endsWith('AAAA') ? 'BBBB' : 'AAAA')
    const res = await request(app).get('/tickets').set('Cookie', tampered)
    expect(res.headers.location).toBe('/login')
    expect(last()).toMatchObject({ event_type: 'auth_required', user: 'anonymous' })
  })

  test('dashboard renders for an authenticated user', async () => {
    const agent = await loginAs(app, ...JDUPONT)
    const res = await agent.get('/dashboard')
    expect(res.status).toBe(200)
  })
})
