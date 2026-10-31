const request = require('supertest')

// Collects the JSON log lines written to stdout (and keeps them off the console)
function captureLogs () {
  const lines = []
  jest.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (line.startsWith('{')) lines.push(JSON.parse(line))
    }
    return true
  })
  return lines
}

// Agent keeping the session cookie of the given account
async function loginAs (app, email, password) {
  const agent = request.agent(app)
  await agent.post('/login').type('form').send({ email, password })
  return agent
}

// Seeded accounts (database/seed.js)
const ADMIN = ['admin@supportdesk.local', 'Admin_123'] // id 1
const JDUPONT = ['jdupont@supportdesk.local', 'User_123'] // id 2, owns ticket 1
const MMARTIN = ['mmartin@supportdesk.local', 'User_123'] // id 3

module.exports = { captureLogs, loginAs, ADMIN, JDUPONT, MMARTIN }
