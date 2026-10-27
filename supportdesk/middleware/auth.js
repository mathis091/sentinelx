const { tag } = require('./logger')

function isAuthenticated (req, res, next) {
  if (req.session && req.session.userId) return next()
  tag(res, { event_type: 'auth_required' })
  res.redirect('/login')
}

function isAdmin (req, res, next) {
  if (req.session && req.session.role === 'admin') return next()
  tag(res, { event_type: 'access_denied' })
  res.status(403).send('Accès refusé')
}

module.exports = { isAuthenticated, isAdmin }
