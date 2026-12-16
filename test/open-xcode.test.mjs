// Opening a project in Xcode: the command, and what a refusal is turned into.
//
// The two things that can go wrong are both quiet: a path with a space or a Chinese name that a
// shell would split, and a refusal that reaches the user as a bare exit code. This pins the argv
// (the path is its own argument, after `--`) and the sentences, from `open`'s own words.
//
// Run: node test/open-xcode.test.mjs
import { XCODE_APP, openXcodeArgv, openXcodeFailure } from '../lib/open-xcode.js'
import { spawnSync } from 'node:child_process'

let checks = 0
let failures = 0
function check(condition, label, detail) {
  checks += 1
  if (!condition) {
    failures += 1
    console.error(`FAIL ${label}${detail === undefined ? '' : `\n  ${detail}`}`)
  }
}
function equal(actual, expected, label) {
  check(JSON.stringify(actual) === JSON.stringify(expected), label, `actual:   ${JSON.stringify(actual)}\nexpected: ${JSON.stringify(expected)}`)
}

console.log('\n== the command ==')
equal(XCODE_APP, 'Xcode', 'the application is asked for by name, so the selected Xcode is the one used')
equal(openXcodeArgv('/Users/mac/Project/Enshi/Enshi.xcworkspace'),
  ['open', '-a', 'Xcode', '--', '/Users/mac/Project/Enshi/Enshi.xcworkspace'],
  'a workspace is opened by `open -a Xcode -- <path>`')
const awkward = '/Users/mac/My Project/蜜语 Dev/-weird.xcodeproj'
const argv = openXcodeArgv(awkward)
equal(argv.length, 5, 'a path with spaces and Chinese characters is still one argument')
equal(argv[argv.length - 1], awkward, 'and it arrives untouched')
equal(argv[argv.length - 2], '--', 'after `--`, so a name that looks like a flag cannot become one')

console.log('\n== what a refusal says ==')
equal(openXcodeFailure({ exitCode: 0, stdout: '', stderr: '' }, '/p'), null, 'a successful open has no failure')
check(/not installed/.test(openXcodeFailure({ exitCode: 1, stdout: '', stderr: "Unable to find application named 'Xcode'" }, '/p') ?? ''),
  'a missing Xcode says it is not installed')
check(/xcode-select/.test(openXcodeFailure({ exitCode: 1, stdout: '', stderr: "Unable to find application named 'Xcode'" }, '/p') ?? ''),
  'and names the command that fixes a wrong selection')
equal(openXcodeFailure({ exitCode: 1, stdout: '', stderr: 'The file /gone/A.xcworkspace does not exist.' }, '/gone/A.xcworkspace'),
  '/gone/A.xcworkspace no longer exists', 'a path that vanished says so')
equal(openXcodeFailure({ exitCode: -1, stdout: '', stderr: '', timedOut: true }, '/p'), 'Xcode did not answer in time', 'a timeout is not an exit code')
equal(openXcodeFailure({ exitCode: 3, stdout: '', stderr: '\nsomething odd\nmore' }, '/p'), 'something odd', 'an unknown refusal is its first line, not the whole dump')
equal(openXcodeFailure({ exitCode: 3, stdout: '', stderr: '' }, '/p'), 'open exited 3', 'and with nothing said, the exit code is all there is')

console.log('\n== against the real `open` on this machine ==')
// The real thing, with no Xcode launched: a path that does not exist is refused before any app starts.
const real = spawnSync(argv[0], ['-a', 'Xcode', '--', '/definitely/not/here/A.xcodeproj'], { encoding: 'utf8' })
check(real.status !== 0, 'open refuses a path that does not exist', `exit ${String(real.status)}`)
const text = openXcodeFailure({ exitCode: real.status ?? -1, stdout: real.stdout ?? '', stderr: real.stderr ?? '' }, '/definitely/not/here/A.xcodeproj')
check(text !== null && text !== '' && !/^open exited/.test(text), 'and the refusal is turned into a sentence', `said: ${real.stderr.trim()} -> ${String(text)}`)

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.error(`${failures} FAILED`)
  process.exit(1)
}
console.log('open-xcode OK')
