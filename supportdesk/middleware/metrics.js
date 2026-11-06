// Prometheus metrics -- schema defined in CONTRACT.md §4.
//
// Fed by the logger on res 'finish' (one log line = one observation), so
// metrics and logs always count the same events. Exposed by GET /metrics.

const client = require('@prometheus-io/client')

const register = new client.Registry()
client.collectDefaultMetrics({ register })

const httpRequests = new client.Counter({
  name: 'supportdesk_http_requests_total',
  help: 'HTTP requests processed',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
})

const httpDuration = new client.Histogram({
  name: 'supportdesk_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register]
})

const authAttempts = new client.Counter({
  name: 'supportdesk_auth_attempts_total',
  help: 'Login attempts',
  labelNames: ['result'],
  registers: [register]
})

const securityEvents = new client.Counter({
  name: 'supportdesk_security_events_total',
  help: 'Security-relevant application events',
  labelNames: ['event_type'],
  registers: [register]
})

const appInfo = new client.Gauge({
  name: 'supportdesk_app_info',
  help: 'Instrumented application version',
  labelNames: ['version'],
  registers: [register]
})
appInfo.set({ version: process.env.APP_VERSION || 'v1' }, 1)

const SECURITY_EVENTS = new Set([
  'auth_failure', 'auth_required', 'access_denied', 'not_found', 'server_error', 'admin_fetch'
])

// Labels must stay bounded (§4.3): route is the Express pattern or 'unmatched'
function record ({ method, route, statusCode, durationSeconds, eventType, ownershipMismatch }) {
  httpRequests.inc({ method, route, status_code: statusCode })
  httpDuration.observe({ method, route }, durationSeconds)
  if (eventType === 'auth_success') authAttempts.inc({ result: 'success' })
  if (eventType === 'auth_failure') authAttempts.inc({ result: 'failure' })
  if (SECURITY_EVENTS.has(eventType) || ownershipMismatch) securityEvents.inc({ event_type: eventType })
}

async function handler (req, res) {
  res.set('Content-Type', register.contentType)
  res.send(await register.metrics())
}

module.exports = { record, handler }
