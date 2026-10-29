const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { observeRequest } = require('../metrics')

const logFile = process.env.LOG_FILE || '/var/log/supportdesk/app.log'

function ensureLogDirectory () {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true })
  } catch (_) {
    // stdout remains available when the configured file is not writable.
  }
}

function firstForwardedIp (req) {
  const forwarded = req.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.ip || req.socket.remoteAddress || 'unknown'
}

function routePattern (req) {
  if (req.route && req.route.path) return `${req.baseUrl || ''}${req.route.path}`
  return 'unmatched'
}

function safeBody (body) {
  if (!body || typeof body !== 'object') return undefined
  const values = new URLSearchParams()
  for (const [key, value] of Object.entries(body)) {
    const normalized = /password|token|secret|cookie/i.test(key) ? '***' : value
    values.append(key, typeof normalized === 'string' ? normalized : JSON.stringify(normalized))
  }
  return values.toString().slice(0, 2048)
}

function levelFor (statusCode, eventType) {
  if (eventType === 'auth_failure' || eventType === 'auth_required' || eventType === 'access_denied') return 'WARN'
  if (eventType === 'error' || statusCode >= 500) return 'ERROR'
  if (statusCode >= 400) return 'WARN'
  return 'INFO'
}

function logger (req, res, next) {
  const startedAt = process.hrtime.bigint()
  const requestId = req.get('x-request-id') || crypto.randomUUID()
  const sourceIp = firstForwardedIp(req)
  const userAtStart = req.session && req.session.username
  const userIdAtStart = req.session && req.session.userId
  const roleAtStart = req.session && req.session.role

  res.setHeader('X-Request-Id', requestId)
  res.locals.eventType = res.locals.eventType || null
  res.locals.eventDetails = res.locals.eventDetails || {}

  res.on('finish', () => {
    if (req.path === '/metrics') return

    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
    const eventType = res.locals.eventType || (res.statusCode === 404 ? 'not_found' : 'request')
    const route = routePattern(req)
    const log = {
      timestamp: new Date().toISOString(),
      level: levelFor(res.statusCode, eventType),
      event_type: eventType,
      source: 'supportdesk',
      source_ip: sourceIp,
      srcip: sourceIp,
      request_id: requestId,
      method: req.method,
      url: req.originalUrl,
      endpoint: req.path,
      route,
      status_code: res.statusCode,
      duration_ms: Number(durationMs.toFixed(3)),
      user_agent: (req.get('user-agent') || 'unknown').slice(0, 512),
      query: req.originalUrl.includes('?') ? req.originalUrl.split('?')[1].slice(0, 2048) : '',
      message: res.locals.message || `${eventType} ${req.method} ${req.path}`,
      user: userAtStart || 'anonymous'
    }

    if (userIdAtStart) log.user_id = userIdAtStart
    if (roleAtStart) log.role = roleAtStart
    const body = safeBody(req.body)
    if (body) log.body = body
    Object.assign(log, res.locals.eventDetails || {})

    const serialized = JSON.stringify(log)
    process.stdout.write(`${serialized}\n`)
    ensureLogDirectory()
    try {
      fs.appendFileSync(logFile, `${serialized}\n`)
    } catch (_) {
      // Logging to stdout is the fallback required for container collection.
    }

    observeRequest({
      method: req.method,
      route,
      statusCode: res.statusCode,
      durationSeconds: durationMs / 1000,
      eventType
    })
  })

  next()
}

module.exports = logger
