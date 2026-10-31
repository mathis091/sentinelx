// Runs before each test file: in-memory database and throwaway log file,
// so the tests never touch supportdesk.db or /var/log/supportdesk
const os = require('os')
const path = require('path')

process.env.DB_PATH = ':memory:'
process.env.LOG_FILE = path.join(os.tmpdir(), `supportdesk-test-${process.pid}.log`)
process.env.SESSION_SECRET = 'test-secret'
