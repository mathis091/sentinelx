function isAuthenticated (req, res, next) {
  if (req.session && req.session.userId) return next()
  res.locals.eventType = 'auth_required'
  res.locals.message = 'Authentication required'
  res.redirect('/login')
}

function isAdmin (req, res, next) {
  if (req.session && req.session.role === 'admin') return next()
  res.locals.eventType = 'access_denied'
  res.locals.message = 'Administrator access denied'
  res.status(403).send('Accès refusé')
}

module.exports = { isAuthenticated, isAdmin }
