const express = require('express')
const db = require('../database/db')
const { isAuthenticated, isAdmin } = require('../middleware/auth')
const { tag } = require('../middleware/logger')

const router = express.Router()

function hostOf (url) {
  try { return new URL(url).hostname || undefined } catch (_) { return undefined }
}

router.get('/', isAuthenticated, isAdmin, (req, res) => {
  tag(res, { event_type: 'admin_access' })
  const user = { id: req.session.userId, username: req.session.username, role: req.session.role, display_name: req.session.display_name, theme: req.session.theme }
  const users = db.prepare('SELECT id, username, email, role FROM users').all()
  res.render('admin', { user, users, result: null, fetchUrl: '' })
})

router.post('/fetch', isAuthenticated, isAdmin, async (req, res) => {
  const { url } = req.body
  const targetUrl = url === undefined ? undefined : String(url).slice(0, 2048)
  tag(res, { event_type: 'admin_fetch', target_url: targetUrl, target_host: hostOf(targetUrl) })
  const user = { id: req.session.userId, username: req.session.username, role: req.session.role, display_name: req.session.display_name, theme: req.session.theme }
  const users = db.prepare('SELECT id, username, email, role FROM users').all()
  try {
    const response = await fetch(url)
    const body = await response.text()
    res.render('admin', { user, users, result: body, fetchUrl: url })
  } catch (err) {
    res.render('admin', { user, users, result: `Erreur : ${err.message}`, fetchUrl: url })
  }
})

module.exports = router
