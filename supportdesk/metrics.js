const client = require('prom-client')

const register = new client.Registry()
client.collectDefaultMetrics({ register, prefix: 'supportdesk_' })

const httpRequests = new client.Counter({
  name: 'supportdesk_http_requests_total',
  help: 'Total number of HTTP requests handled by SupportDesk',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
})

const requestDuration = new client.Histogram({
  name: 'supportdesk_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register]
})

const authAttempts = new client.Counter({
  name: 'supportdesk_auth_attempts_total',
  help: 'Total number of authentication attempts',
  labelNames: ['result'],
  registers: [register]
})

const securityEvents = new client.Counter({
  name: 'supportdesk_security_events_total',
  help: 'Total number of security-relevant events',
  labelNames: ['event_type'],
  registers: [register]
})

const appInfo = new client.Gauge({
  name: 'supportdesk_app_info',
  help: 'SupportDesk application information',
  labelNames: ['version'],
  registers: [register]
})

appInfo.set({ version: process.env.APP_VERSION || 'v1' }, 1)

function observeRequest ({ method, route, statusCode, durationSeconds, eventType }) {
  httpRequests.inc({ method, route, status_code: String(statusCode) })
  requestDuration.observe({ method, route }, durationSeconds)

  if (eventType === 'auth_success') authAttempts.inc({ result: 'success' })
  if (eventType === 'auth_failure') authAttempts.inc({ result: 'failure' })

  const securityEventTypes = new Set([
    'auth_failure',
    'auth_required',
    'access_denied',
    'error',
    'not_found',
    'admin_fetch',
    'ticket_view',
    'ticket_export'
  ])
  if (securityEventTypes.has(eventType)) securityEvents.inc({ event_type: eventType })
}

module.exports = {
  register,
  observeRequest
}
