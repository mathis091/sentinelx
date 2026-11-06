// Structured JSON logger -- schema defined in CONTRACT.md §3.
//
// Mount in app.js AFTER the session middleware and BEFORE the routers:
//   app.use(require('./middleware/logger'))
//
// One JSON line per request, written on res 'finish' to stdout and LOG_FILE,
// and recorded in the Prometheus metrics (middleware/metrics.js).
// Routes can enrich or override the line through tag(res, fields), which merges
// into res.locals.log (e.g. { event_type: 'auth_failure', failure_reason: 'bad_password' }).

const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')
const metrics = require('./metrics')

const LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR']
const MIN_LEVEL = LEVELS.indexOf(process.env.LOG_LEVEL || 'INFO')
const LOG_FILE = process.env.LOG_FILE || '/var/log/supportdesk/app.log'

fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
const file = fs.createWriteStream(LOG_FILE, { flags: 'a' })

function truncate (value, max) {
  return value.length > max ? value.slice(0, max) : value
}

// Express gives IPv4 clients as "::ffff:1.2.3.4" -- keep the plain IPv4
function normalizeIp (ip) {
  return ip && ip.startsWith('::ffff:') ? ip.slice(7) : ip
}

// [[key, value], ...] -> "key=value&..." decoded, passwords masked (§3.6)
function serializePairs (pairs) {
  return pairs
    .map(([key, value]) => `${key}=${/password/i.test(key) ? '***' : value}`)
    .join('&')
}

function formatQuery (url) {
  const index = url.indexOf('?')
  if (index === -1) return undefined
  return serializePairs([...new URLSearchParams(url.slice(index + 1))])
}

function formatBody (body) {
  if (!body || typeof body !== 'object') return undefined
  const pairs = []
  for (const [key, value] of Object.entries(body)) {
    for (const v of [].concat(value)) pairs.push([key, v])
  }
  return serializePairs(pairs)
}

// Express sets req.route when a route matches, but restores req.baseUrl once the
// sub-router exits: record the base at that moment to rebuild the full pattern
function trackRoute (req) {
  let matched = null
  Object.defineProperty(req, 'route', {
    configurable: true,
    enumerable: true,
    get: () => matched && matched.route,
    set: (route) => { matched = { route, base: req.baseUrl } }
  })
  return () => {
    if (!matched) return 'unmatched'
    if (matched.route.path === '/' && matched.base) return matched.base
    return matched.base + matched.route.path
  }
}

function defaultEvent (status) {
  if (status === 404) return 'not_found'
  if (status >= 500) return 'server_error'
  return 'http_request'
}

function defaultLevel (status) {
  if (status >= 500) return 'ERROR'
  if (status >= 400) return 'WARN'
  return 'INFO'
}

// Business events (CONTRACT §3.4): minimum level and human-readable message
const EVENTS = {
  auth_success: { level: 'INFO', message: 'Successful login' },
  auth_failure: { level: 'WARN', message: 'Failed login attempt' },
  logout: { level: 'INFO', message: 'User logged out' },
  auth_required: { level: 'WARN', message: 'Authentication required' },
  access_denied: { level: 'WARN', message: 'Access denied' },
  admin_access: { level: 'INFO', message: 'Admin panel accessed' },
  admin_fetch: { level: 'WARN', message: 'Server-side fetch requested' },
  ticket_list: { level: 'INFO', message: 'Ticket list viewed' },
  ticket_search: { level: 'INFO', message: 'Ticket search' },
  ticket_view: { level: 'INFO', message: 'Ticket viewed' },
  ticket_export: { level: 'INFO', message: 'Ticket exported' },
  ticket_comment: { level: 'INFO', message: 'Comment added' },
  profile_update: { level: 'INFO', message: 'Profile updated' },
  kb_view: { level: 'INFO', message: 'Knowledge base document viewed' },
  not_found: { level: 'WARN', message: 'Resource not found' },
  server_error: { level: 'ERROR', message: 'Unhandled error' }
}

function maxLevel (...levels) {
  return levels.reduce((a, b) => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b))
}

// Most severe of: the event's level, the HTTP status level (§3.5), and WARN
// for an IDOR access -- so auth_failure stays WARN despite its 302, and a
// kb_view answered 404 becomes WARN
function levelFor (event, status, fields) {
  const levels = [defaultLevel(status)]
  if (EVENTS[event]) levels.push(EVENTS[event].level)
  if (fields.ownership_mismatch) levels.push('WARN')
  return maxLevel(...levels)
}

function messageFor (event, req, endpoint, status, fields) {
  if (!EVENTS[event]) return `${req.method} ${endpoint} ${status}`
  return EVENTS[event].message + (fields.ownership_mismatch ? ' by non-owner' : '')
}

// Lets routes and middlewares enrich the request's log line (merged, not replaced)
function tag (res, fields) {
  res.locals.log = { ...res.locals.log, ...fields }
}

// Writes one log line; also used outside requests (e.g. app_start)
function log (fields) {
  if (LEVELS.indexOf(fields.level) < MIN_LEVEL) return
  const entry = {
    timestamp: new Date().toISOString(),
    level: fields.level,
    service: 'supportdesk',
    event_type: fields.event_type,
    message: fields.message
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== '') entry[key] = value
  }
  const line = JSON.stringify(entry) + '\n'
  process.stdout.write(line)
  file.write(line)
}

function logger (req, res, next) {
  if (req.path === '/metrics') return next()

  const start = process.hrtime.bigint()
  const endpoint = req.path
  const routePattern = trackRoute(req)
  const requestId = randomUUID()
  res.setHeader('X-Request-Id', requestId)

  // Snapshot of the session at entry: /logout destroys it before 'finish'
  const entrySession = req.session && req.session.userId ? { ...req.session } : null

  res.on('finish', () => {
    const status = res.statusCode
    const session = req.session && req.session.userId ? req.session : entrySession
    const extra = res.locals.log || {}
    const event = extra.event_type || defaultEvent(status)
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6
    const route = routePattern()

    metrics.record({
      method: req.method,
      route,
      statusCode: status,
      durationSeconds: durationMs / 1000,
      eventType: event,
      ownershipMismatch: extra.ownership_mismatch === true
    })

    log({
      level: levelFor(event, status, extra),
      event_type: event,
      message: messageFor(event, req, endpoint, status, extra),
      request_id: requestId,
      srcip: normalizeIp(req.ip),
      socket_ip: normalizeIp(req.socket.remoteAddress),
      forwarded_for: req.headers['x-forwarded-for'],
      method: req.method,
      endpoint,
      route,
      status_code: status,
      duration_ms: Math.round(durationMs * 10) / 10,
      user_agent: truncate(req.headers['user-agent'] || '', 512),
      query: truncate(formatQuery(req.originalUrl) || '', 2048),
      body: truncate(formatBody(req.body) || '', 2048),
      user: session ? session.username : 'anonymous',
      user_id: session ? session.userId : undefined,
      role: session ? session.role : undefined,
      ...extra
    })
  })

  next()
}

module.exports = logger
module.exports.log = log
module.exports.tag = tag
