// Jest reporter: appends one entry per `npm test` run to docs/tests/test-runs.md
// (date/time UTC, totals, duration, names of failed tests)
const fs = require('fs')
const path = require('path')

const RUN_LOG = path.join(__dirname, '../../docs/tests/test-runs.md')
const HEADER = '# Functional test runs\n\nAppended automatically by `supportdesk/tests/run-log-reporter.js` on each `npm test`.\n'

class RunLogReporter {
  onRunComplete (contexts, results) {
    const date = new Date().toISOString().replace('T', ' ').slice(0, 19)
    const seconds = ((Date.now() - results.startTime) / 1000).toFixed(1)
    const status = results.numFailedTests === 0 && results.numRuntimeErrorTestSuites === 0 ? 'PASS' : 'FAIL'
    const failed = results.testResults
      .flatMap((file) => file.testResults)
      .filter((test) => test.status === 'failed')
      .map((test) => `- Failed: ${test.fullName}`)

    let entry = `\n## ${date} UTC\n` +
      `- Result: ${status} -- ${results.numPassedTests}/${results.numTotalTests} passed, ` +
      `${results.numFailedTests} failed (${seconds} s)\n`
    if (failed.length) entry += failed.join('\n') + '\n'

    if (!fs.existsSync(RUN_LOG)) fs.writeFileSync(RUN_LOG, HEADER)
    fs.appendFileSync(RUN_LOG, entry)
  }
}

module.exports = RunLogReporter
