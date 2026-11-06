// Realistic traffic generator -- reference for the false-positive rate (CONTRACT §10, §12).
//
// Simulates several users browsing SupportDesk normally: login, list and search
// tickets, view and comment, read the KB, update the profile. Every request is
// LEGITIMATE and must raise NO Wazuh alert. Any alert from this traffic is a
// false positive to investigate.
//
// Node 22, no dependency (native fetch). Target: the local instance only.
//
// Usage: node scripts/traffic/traffic.js [--duration=60] [--users=5] [--rate=5] [--base=http://localhost:3000]

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => a.replace(/^--/, '').split('='))
)
const BASE = args.base || 'http://localhost:3000'
const DURATION = Number(args.duration || 60) * 1000 // seconds -> ms
const USERS = Number(args.users || 5)
const RATE = Number(args.rate || 5) // requests per second, total

// Seeded accounts (supportdesk/database/seed.js), all valid. Admin first so a
// small run still includes the account allowed to open any ticket.
const ACCOUNTS = [
  ['admin@supportdesk.local', 'Admin_123', true],
  ['jdupont@supportdesk.local', 'User_123', false],
  ['mmartin@supportdesk.local', 'User_123', false],
  ['tchamberlain@supportdesk.local', 'User_123', false],
  ['kwhite@supportdesk.local', 'User_123', false]
]
const KB_DOCS = ['vpn-guide.html', 'password-policy.html', 'badge-access-procedure.html']
const SEARCHES = ['VPN', 'printer', 'badge', 'network', 'password']
const STATUSES = ['open', 'in_progress', 'resolved', 'closed']

const rand = (arr) => arr[Math.floor(Math.random() * arr.length)]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const stats = { total: 0, ok: 0, failed: 0 }

// One simulated client keeps its own session cookie and a stable client IP
function makeClient (id) {
  const [email, password, isAdmin] = ACCOUNTS[id % ACCOUNTS.length]
  const ip = `203.0.113.${10 + id}` // RFC 5737, distinct from the attack range
  let cookie = null

  async function call (method, path, body) {
    const headers = { 'X-Forwarded-For': ip, 'User-Agent': 'Mozilla/5.0 (traffic-sim)' }
    if (cookie) headers.cookie = cookie
    if (body) headers['content-type'] = 'application/x-www-form-urlencoded'
    stats.total++
    try {
      const res = await fetch(`${BASE}${path}`, { method, headers, body, redirect: 'manual' })
      const setCookie = res.headers.get('set-cookie')
      if (setCookie) cookie = setCookie.split(';')[0]
      stats.ok++
      return res
    } catch {
      stats.failed++
      return null
    }
  }

  const form = (obj) => new URLSearchParams(obj).toString()

  return {
    async login () {
      await call('POST', '/login', form({ email, password }))
    },
    // Weighted browsing actions, picked at random each tick. Opening an
    // individual ticket is admin-only: a non-owner would set ownership_mismatch
    // and raise rule 100400 (a false positive we must not generate).
    actions: [
      { w: 5, run: () => call('GET', '/tickets') },
      { w: 3, run: () => call('GET', `/tickets?status=${rand(STATUSES)}`) },
      { w: 2, run: () => call('POST', '/tickets/search', form({ search: rand(SEARCHES) })) },
      { w: 2, run: () => call('GET', '/dashboard') },
      { w: 2, run: () => call('GET', `/kb/view?doc=${rand(KB_DOCS)}`) },
      { w: 1, run: () => call('GET', '/kb') },
      { w: 1, run: () => call('POST', '/tickets/1/comment', form({ content: 'Following up, thanks.' })) },
      { w: 1, run: () => call('POST', '/profile', form({ display_name: 'User', theme: rand(['light', 'dark']) })) },
      ...(isAdmin
        ? [{ w: 3, run: () => call('GET', `/tickets/${1 + Math.floor(Math.random() * 10)}`) }]
        : [])
    ],
    act () {
      const pool = this.actions.flatMap((a) => Array(a.w).fill(a))
      return rand(pool).run()
    }
  }
}

async function main () {
  console.log(`Traffic: ${USERS} users, ${RATE} req/s, ${DURATION / 1000}s, target ${BASE}`)
  const clients = Array.from({ length: USERS }, (_, i) => makeClient(i))
  await Promise.all(clients.map((c) => c.login()))

  const interval = 1000 / RATE
  const end = Date.now() + DURATION
  while (Date.now() < end) {
    await rand(clients).act()
    await sleep(interval)
  }
  console.log(`Done. ${stats.total} requests, ${stats.ok} ok, ${stats.failed} failed.`)
  console.log('Expected Wazuh alerts for the 203.0.113.0/24 range: NONE (any is a false positive).')
}

main()
