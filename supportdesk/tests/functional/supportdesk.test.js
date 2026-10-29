const test = require('node:test')
const assert = require('node:assert/strict')

process.env.LOG_FILE = '/tmp/sentinelx-supportdesk-test.log'
const app = require('../../app')

test('exposes Prometheus metrics', async () => {
  const server = app.listen(0)
  try {
    const { port } = server.address()
    await fetch(`http://127.0.0.1:${port}/login`)
    const response = await fetch(`http://127.0.0.1:${port}/metrics`)
    const body = await response.text()
    assert.equal(response.status, 200)
    assert.match(body, /supportdesk_http_requests_total/)
    assert.match(body, /supportdesk_http_request_duration_seconds_bucket/)
  } finally {
    server.close()
  }
})

test('records failed login as a security event despite HTTP 302', async () => {
  const server = app.listen(0)
  try {
    const { port } = server.address()
    const response = await fetch(`http://127.0.0.1:${port}/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-forwarded-for': '203.0.113.42'
      },
      body: 'email=admin%40supportdesk.local&password=bad',
      redirect: 'manual'
    })
    assert.equal(response.status, 302)
    await new Promise(resolve => setTimeout(resolve, 25))
    const log = require('fs').readFileSync(process.env.LOG_FILE, 'utf8')
    assert.match(log, /"event_type":"auth_failure"/)
    assert.match(log, /"source_ip":"203\.0\.113\.42"/)
  } finally {
    server.close()
  }
})
