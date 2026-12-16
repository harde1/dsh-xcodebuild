// Smoke test for the host half: mounts the plugin against a fake Cordis context
// and asserts what it actually contributed.
//
// This exists because the plugin only becomes visible after a profile restart,
// which is a slow and opaque way to discover a typo in a tool name, a malformed
// `defineTool` spec, or a route registered on the wrong path. Mounting here
// turns "restart and hope" into a check that runs in under a second.
//
// It requires `@deepseek-ai/dsh-tools` to be resolvable (the runtime aliases it
// for a mounted row; `npm run smoke` links the deployment's copy temporarily).
//
// Run: node test/host-mount.test.mjs

import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The log formatter is switched off for this suite, on purpose.
//
// This test drives REAL processes through the plugin to check the host plumbing — a
// `/start` that must answer before the build does, routes that must detach — and piping a
// real `xcodebuild` into a second process from inside a test harness gets the whole
// process tree killed by the environment once every check has already passed (72/72, then
// SIGKILL; without the pipeline it exits 0). The pipeline itself is not unchecked: it has
// its own suite, `test/beautify.test.mjs`, which runs the real `xcbeautify`.
process.env.DSH_XCODEBUILD_NO_BEAUTIFY = '1'


/** This plugin's own directory — a tree that deliberately holds no Xcode project. */
const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// The host half imports `@deepseek-ai/dsh-tools`, which the running harness
// aliases for a mounted row rather than installing into the plugin. Outside that
// runtime it has to resolve some other way, so this suite links the deployment's
// own copy — never a second install, which would be a different module instance
// than the host's and would make the result meaningless.
let plugin
try {
  plugin = await import('../lib/index.js')
} catch (error) {
  if (String(error?.message ?? '').includes('@deepseek-ai/dsh-tools')) {
    console.error(
      'cannot resolve @deepseek-ai/dsh-tools.\n'
      + 'Link the deployment\'s copy (do not install one):\n\n'
      + '  mkdir -p node_modules/@deepseek-ai\n'
      + '  ln -sfn "/Applications/DSH Desktop.app/Contents/Resources/app/node_modules/@deepseek-ai/dsh-tools" \\\n'
      + '    node_modules/@deepseek-ai/dsh-tools\n',
    )
    process.exit(1)
  }
  throw error
}

const { apply, inject, name } = plugin

let failures = 0
let checks = 0

function check(condition, label, detail) {
  checks += 1
  if (!condition) {
    failures += 1
    console.error(`FAIL ${label}${detail === undefined ? '' : `\n  ${detail}`}`)
  }
}

function equal(actual, expected, label) {
  check(
    JSON.stringify(actual) === JSON.stringify(expected),
    label,
    `actual:   ${JSON.stringify(actual)}\nexpected: ${JSON.stringify(expected)}`,
  )
}

// --- a fake context that records every contribution -----------------------

const registeredTools = []
const registeredRoutes = []
const effectLabels = []
const promptSections = []
const registeredSkills = []
const warnings = []
const infos = []

/**
 * Live sessions the fake `sessions` service answers for.
 *
 * `header.cwd` is optional on a real session, so the store below includes one
 * that has none: an absent directory is a normal outcome, not an error.
 */
const SESSIONS = {
  'session-known': { header: { cwd: '/Users/example/KnownProject' } },
  'session-no-cwd': { header: {} },
}

function makeCtx() {
  return {
    logger: { info: (line) => infos.push(line), warn: (line) => warnings.push(line) },
    get(name) {
      if (name !== 'sessions') return undefined
      return { get: (id) => SESSIONS[id] }
    },
    tools: {
      register(definition) {
        registeredTools.push(definition)
        return () => {}
      },
    },
    effect(callback, label) {
      effectLabels.push(label)
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject(services, callback) {
      const fakeEffect = (cb, label) => {
        effectLabels.push(label)
        const dispose = cb()
        return typeof dispose === 'function' ? dispose : () => {}
      }
      if (services[0] === 'systemPrompt') {
        callback({ effect: fakeEffect, systemPrompt: { section(section) { promptSections.push(section); return () => {} } } })
        return
      }
      if (services[0] === 'skills') {
        callback({ effect: fakeEffect, skills: { register(skill) { registeredSkills.push(skill); return () => {} } } })
        return
      }
      equal(services, ['webServer'], 'routes are mounted behind webServer alone: the host admits requests itself')
      callback({
        effect: (cb, label) => {
          effectLabels.push(label)
          const dispose = cb()
          return typeof dispose === 'function' ? dispose : () => {}
        },
        webServer: {
          register(route) {
            registeredRoutes.push(route)
            return () => {}
          },
        },
        // Reject nothing: this test exercises the wiring, not the fence. The
        // fence itself is the composition's, and is covered by its own owner.
        connection: { requestRejection: () => undefined },
      })
    },
  }
}

// --- the view-tree reader is the plugin's own Config ---------------------------
// The switch lives on the plugin's page in the Plugins manager, which renders a settings form
// from this schema. `treeSource` is volatile so the form can save a new value without restarting
// the plugin, and the default is LookServer (the in-app helper).
{
  check(typeof plugin.Config === 'function', 'the plugin exports a Config schema for its manager page')
  const defaults = plugin.Config({})
  check(typeof defaults.treeSource?.get === 'function', 'treeSource is volatile: it can change in place without a restart')
  equal(defaults.treeSource.get(), 'helper', 'and it defaults to LookServer (the in-app helper)')
  equal(plugin.Config({ treeSource: 'lldb' }).treeSource.get(), 'lldb', 'lldb is accepted by the schema')
  let rejected = false
  try { plugin.Config({ treeSource: 'nope' }) } catch { rejected = true }
  check(rejected, 'anything but the two names is refused by the schema')
}


apply(makeCtx())

// --- model guidance ---------------------------------------------------------
check(promptSections.length === 1 && promptSections[0].name === 'dsh-xcodebuild', 'one prompt section is registered')
check(Number.isFinite(promptSections[0]?.order), 'the prompt section has a finite order')
check(/xcode_run/.test(promptSections[0]?.text ?? '') && /xcode-build-loop/.test(promptSections[0]?.text ?? ''), 'the prompt section routes to the tools and names the skill')
check(registeredSkills.length === 1 && registeredSkills[0].name === 'xcode-build-loop', 'the xcode-build-loop skill is registered')
check(/^[a-z][a-z0-9-]*$/.test(registeredSkills[0]?.name ?? ''), 'the skill name is kebab-case')
check((registeredSkills[0]?.description ?? '').length > 0 && (registeredSkills[0]?.content ?? '').length > 0, 'the skill has a description and a body')

// --- plugin identity ------------------------------------------------------

equal(name, 'xcodebuild', 'plugin name matches the cordis.patch.yml row id')
equal(inject, ['tools'], 'plugin requires the tools service')

// The profile keeps the host half in memory from boot, so a stale process is
// indistinguishable from a broken fix unless the mounted revision is recorded.
check(
  infos.some((line) => /^dsh-xcodebuild: host half mounted \(source written .+\)$/.test(line)),
  'mount records which revision of the host half is loaded',
  infos.join(' | '),
)

// --- tools ----------------------------------------------------------------

const EXPECTED_TOOLS = ['xcode_project', 'xcode_doctor', 'xcode_destinations', 'xcode_run', 'xcode_log', 'xcode_device_log', 'xcode_lldb']
equal(registeredTools.map((tool) => tool.name), EXPECTED_TOOLS, 'every tool is registered')

// `xcode_doctor` asks the machine, not the caller: it has nothing to be told, so
// an empty property map is correct there and only there.
const NO_ARGUMENT_TOOLS = new Set(['xcode_doctor'])

for (const tool of registeredTools) {
  check(typeof tool.description === 'string' && tool.description.length > 40, `${tool.name} has a real description`)
  check(typeof tool.execute === 'function', `${tool.name} has an execute function`)
  // defineTool compiles the author-facing property map into a JSON-Schema object
  // root. If the spec form were wrong, this is where it would surface.
  check(tool.parameters?.type === 'object', `${tool.name} compiled to an object-rooted parameter schema`)
  if (NO_ARGUMENT_TOOLS.has(tool.name)) {
    equal(Object.keys(tool.parameters?.properties ?? {}), [],
      `${tool.name} takes no arguments on purpose, and declares none`)
  } else {
    check(
      tool.parameters?.properties !== undefined && Object.keys(tool.parameters.properties).length > 0,
      `${tool.name} declares parameters`,
    )
  }
  check(tool.output?.schema !== undefined, `${tool.name} declares an output schema`)
  check(typeof tool.output?.render === 'function', `${tool.name} has a renderer`)
}

// Parameter specs are author-facing: `required: true` sits on the property and
// is compiled into a `required` array. A regression here silently makes every
// argument optional to the model.
const projectTool = registeredTools.find((tool) => tool.name === 'xcode_project')
equal(projectTool.parameters.required, ['path'], 'xcode_project compiles `required: true` into a required array')

const runTool = registeredTools.find((tool) => tool.name === 'xcode_run')
check(runTool.parameters.properties.action.enum !== undefined, 'xcode_run keeps its action enum')
equal(runTool.parameters.required, ['path'], 'xcode_run requires only path')

// The tree the debugger reads is also a file Lookin.app opens, and the model only learns
// that from the schema it is handed — so both the action and the sentence describing it are
// asserted, not just the code path behind them.
const lldbTool = registeredTools.find((tool) => tool.name === 'xcode_lldb')
check(lldbTool.parameters.properties.action.enum.includes('lookin'), 'xcode_lldb offers the Lookin action')
check(/Lookin/.test(lldbTool.description), 'and its description says a .lookin file is written with the tree')

// --- routes ---------------------------------------------------------------

const EXPECTED_ROUTES = ['state', 'detect', 'projects', 'openXcode', 'destinations', 'doctor', 'installPlan', 'install', 'start', 'poll', 'search', 'lldb', 'stop']
equal(
  registeredRoutes.map((route) => route.path.replace('/_dsh/dsh-xcodebuild/', '')),
  EXPECTED_ROUTES,
  'the panel transport mounts one route per method',
)
check(registeredRoutes.every((route) => route.kind === 'exact' && typeof route.handler === 'function'), 'every route is an exact-path handler')

check(effectLabels.includes('dsh-xcodebuild: panel routes'), 'panel routes are registered inside a disposal scope')
check(effectLabels.includes('dsh-xcodebuild: run cleanup'), 'runs are killed on unload')

// --- route behaviour ------------------------------------------------------

/** A request stand-in: an async iterable of body chunks plus method/headers. */
function fakeRequest({ method = 'POST', body = '' } = {}) {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      if (body !== '') yield Buffer.from(body, 'utf8')
    },
    resume() {},
  }
}

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) { this.headers[key] = value },
    end(chunk) { if (chunk !== undefined) this.body = String(chunk) },
  }
}

const stateRoute = registeredRoutes.find((route) => route.path.endsWith('/state'))
const startRoute = registeredRoutes.find((route) => route.path.endsWith('/start'))
const lldbRoute = registeredRoutes.find((route) => route.path.endsWith('/lldb'))

// Nothing has been dumped in this process, so the panel is told to read a tree first rather
// than being handed a file left over from an earlier session.
{
  const res = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'lookin', open: false }) }), res)
  const answer = JSON.parse(res.body)
  equal(answer.ok, false, 'op=lookin before any dump is refused')
  // The panel decides between "open it in Lookin" and "show it in Finder" from this, so it has to
  // be answered even on the refusal path — and answered as a boolean, not left to be inferred.
  equal(typeof answer.lookinAvailable, 'boolean', 'and it says whether Lookin.app is installed')

  // The detail pane's question: one view, by address, cheap enough to ask per click. Before a read
  // there is no view to describe, and it has to say that rather than answer about another session.
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'node', address: '0x105b17fe0' }) }), res)
  const node = JSON.parse(res.body)
  equal(node.ok, false, 'op=node for a view no read has seen is refused')
  equal(node.address, '0x105b17fe0', 'and names the view it could not describe')
  equal(Array.isArray(node.rows) && node.rows.length, 0, 'with no rows invented for it')
  equal(node.image.solo ?? '', '', 'and no image')
  check(/View Hierarchy/.test(String(answer.note)), 'and the refusal names the action that writes the file', res.body)

  // The canvas's backdrop: the window's own image, asked for by name and answered the same way
  // whether or not there is anything to read. Nothing is attached here, so it refuses — with a
  // note the canvas can show as "no picture", never with a device that has no name.
  const shot = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'window' }) }), shot)
  const window = JSON.parse(shot.body)
  equal(window.ok, false, 'op=window with nothing attached is refused')
  equal(window.image, '', 'with no image')
  check(String(window.note).length > 0, 'and a note the canvas can show instead of a picture', window.note)
  equal(/the device  \(/.test(String(window.note)), false, 'and never a device with no name')

  // The screenshot reuse: with no tree read yet there is nothing to reuse, and asking about it must
  // neither capture nor touch the debugger — it just says so.
  const screen = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'screen', destination: 'platform=iOS Simulator,id=NONE' }) }), screen)
  const looked = JSON.parse(screen.body)
  equal(looked.verdict, 'none', 'op=screen before any read has nothing to compare against')
  // Whose debugger is it? The plugin holds ONE lldb for every panel in the process, so the session
  // has to say which workspace opened it — that is what stops a view read or a build the model ran
  // in another project from opening this panel's drawer by itself. A session nobody attached for
  // belongs to no workspace, and every panel is told so.
  const stateOf = async (sessionId) => {
    const answer = fakeResponse()
    await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId, op: 'state', from: 0 }) }), answer)
    return JSON.parse(answer.body)
  }
  const idle = await stateOf('lookin-none')
  equal(idle.active, false, 'no debugger is attached yet')
  equal(idle.mine, false, 'so no panel is told the session is its own')

  const warm = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'interrupt' }) }), warm)
  const held = await stateOf('lookin-none')
  equal(held.active, true, 'an interpreter a panel asked for exists')
  equal(held.mine, false, 'but one that was never attached for a workspace is no panel\'s')
  equal(held.workspace, '', 'and the host names no owner for it')

  const done = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'dispose' }) }), done)
  equal((await stateOf('lookin-none')).active, false, 'disposing ends it')

  const quiet = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'view', cacheOnly: true, destination: 'platform=iOS Simulator,id=NONE' }) }), quiet)
  const restored = JSON.parse(quiet.body)
  equal(restored.ok, false, 'a cache-only look with nothing cached does not read')
  equal(restored.verdict, 'none', 'and says there was nothing to reuse')
  check(lldbTool.parameters.properties.fresh?.type === 'boolean', 'the model\u2019s tool can ask for a fresh tree')
}

// An unnamed read with nothing attached is answered as "nothing to read from", not as a device
// lookup. Every inspector read carries an address and nothing else, and resolving that against the
// workspace's runs used to produce an EMPTY device target: the panel then showed
// `the device  () is not one lldb can attach to right now` on every attribute and layout read, while
// the tree beside it had just come from a live session (measured live on 0.6.0).
//
// The same answer is owed to a read carrying only a pid: a pid names a process, not a device, so
// resolving it would drop the session the user is looking at to look for a device that was never
// named.
{
  const res = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'attributes', address: '0x105b17fe0' }) }), res)
  const answer = JSON.parse(res.body)
  equal(answer.ok, false, 'an attribute read with nothing attached is refused')
  check(String(answer.note).length > 0, 'and it says something', answer.note)
  equal(/the device  \(\)/.test(String(answer.note)), false, 'but never describes a device with no name at all')

  // A pid without a destination is the same case: it cannot name a device, so with nothing attached
  // it is this answer and not a device list.
  const pidOnly = fakeResponse()
  await lldbRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId: 'lookin-none', op: 'attributes', address: '0x105b17fe0', pid: 20399 }) }), pidOnly)
  const pidAnswer = JSON.parse(pidOnly.body)
  equal(pidAnswer.ok, false, 'a read naming a pid but no device is refused while nothing is attached')
  equal(/the device  \(\)/.test(String(pidAnswer.note)), false, 'and does not describe a device with no name either')
}

// Method guard.
{
  const res = fakeResponse()
  await stateRoute.handler(fakeRequest({ method: 'GET' }), res)
  equal(res.statusCode, 405, 'a non-POST request is refused with 405')
  equal(res.headers.allow, 'POST', 'the refusal names the allowed method')
}

// Body validation.
{
  const res = fakeResponse()
  await stateRoute.handler(fakeRequest({ body: '{not json' }), res)
  equal(res.statusCode, 400, 'a malformed JSON body is refused with 400')
}

// Happy path: `state` answers with the run inventory the panel boots from.
{
  const res = fakeResponse()
  await stateRoute.handler(fakeRequest({ body: '' }), res)
  equal(res.statusCode, 200, 'state answers 200')
  const payload = JSON.parse(res.body)
  check(Array.isArray(payload.runs), 'state returns a runs array')
  check(/^\d{4}-\d{2}-\d{2}T/.test(String(payload.revision)),
    'state reports the mounted revision, so a stale process is visible',
    String(payload.revision))
  check(payload.activeRunId === null, 'no run is active before anything is started')
}

// Whose workspace is this? The session header knows, and nothing else may guess.
//
// The host used to fall back to `process.cwd()`, which is the harness's own
// launch directory: the panel then searched `.../dsh-desktop/launch-root` and
// reported "No .xcworkspace or .xcodeproj under launch-root" — an error about a
// directory the user never picked. An empty answer is the honest one.
{
  const read = async (body) => {
    const res = fakeResponse()
    await stateRoute.handler(fakeRequest({ body }), res)
    return JSON.parse(res.body)
  }

  const unnamed = await read('')
  equal(unnamed.workspace, '', 'no session named: the workspace is empty')
  check(unnamed.workspace !== process.cwd(),
    'and never the harness process directory, which is what launch-root was',
    String(unnamed.workspace))

  equal((await read(JSON.stringify({ sessionId: 'session-unknown' }))).workspace, '',
    'an unknown session is empty too, rather than falling back to a directory')
  equal((await read(JSON.stringify({ sessionId: 'session-no-cwd' }))).workspace, '',
    'a session whose header carries no cwd is empty rather than incorrect')
  equal((await read(JSON.stringify({ sessionId: 'session-known' }))).workspace,
    '/Users/example/KnownProject',
    'a named session answers with the directory the user opened')
}

const projectsRoute = registeredRoutes.find((route) => route.path.endsWith('/projects'))

// The picker's data source. A directory holding no Xcode project is an empty
// answer, not a failure: the panel has to be able to say "nothing here" without
// dressing it up as an error.
//
// The directory is made here rather than borrowed from the plugin's own tree: that tree
// held no Xcode project when this test was written, and it holds one now (a checked-out
// Lookin under `docs/`, ignored by git and not the plugin's business) — so the check
// passed or failed according to what happened to be on disk beside it.
{
  const empty = mkdtempSync(join(tmpdir(), 'dsh-xcodebuild-noproject-'))
  const res = fakeResponse()
  await projectsRoute.handler(fakeRequest({ body: JSON.stringify({ path: empty }) }), res)
  equal(res.statusCode, 200, 'projects answers 200 for a directory with no Xcode project')
  const payload = JSON.parse(res.body)
  equal(payload.candidates, [], 'and reports no candidates')
  equal(payload.root, empty, 'and names the directory it searched')
  rmSync(empty, { recursive: true, force: true })
}

// A path that does not exist IS a failure.
{
  const res = fakeResponse()
  await projectsRoute.handler(fakeRequest({ body: JSON.stringify({ path: '/definitely/not/here' }) }), res)
  equal(res.statusCode, 500, 'projects refuses a directory that does not exist')
  check(typeof JSON.parse(res.body).message === 'string', 'and says why')
}

// A failing handler is reported as 500 with a message, never as an unhandled throw.
{
  const res = fakeResponse()
  await startRoute.handler(fakeRequest({ body: JSON.stringify({ path: '/definitely/not/here' }) }), res)
  equal(res.statusCode, 500, 'a failing action is answered with 500')
  check(typeof JSON.parse(res.body).message === 'string', 'the 500 carries a message for the panel')
}

// `/destinations` is where the default is now decided — the panel no longer
// decides it independently, so the field has to be there and has to be honoured.
//
// The project cannot be listed, but `legacyDevices` still reports attached iOS 16
// hardware, so what comes back is machine-dependent: assert the shape and the
// contract, never a fixture.
const destinationsRoute = registeredRoutes.find((route) => route.path.endsWith('/destinations'))
check(destinationsRoute !== undefined, 'the destinations route is registered')
if (destinationsRoute !== undefined) {
  const res = fakeResponse()
  await destinationsRoute.handler(fakeRequest({
    body: JSON.stringify({
      path: join(tmpdir(), 'dsh-xcodebuild-detach', 'Nope.xcodeproj'),
      scheme: 'Nope',
      preferred: 'platform=iOS Simulator,id=NOT-CONNECTED',
    }),
  }), res)
  const payload = JSON.parse(res.body)
  equal(res.statusCode, 200, 'destinations answers for a project that cannot be listed')
  check(Array.isArray(payload.destinations), 'destinations returns a list')
  check(typeof payload.recommended === 'string',
    'destinations returns a recommended default, so the panel and the tool cannot disagree')
  check(payload.recommended !== 'platform=iOS Simulator,id=NOT-CONNECTED',
    'a remembered destination that is not connected is never recommended')
  check(payload.recommended === ''
    || payload.destinations.some((entry) => entry.destination === payload.recommended),
  'the recommendation is always one of the destinations on offer', payload.recommended)
}

// The panel's `/start` must answer at once, and the run must already be active and
// already tagged with its workspace when it does.
//
// Awaiting the run inside that route held one HTTP request open for the whole build,
// and — because the workspace tag was applied only after that await — `/state` could
// not report an active run while the build was happening. The panel therefore never
// polled, and a successful Build & Run showed neither an install nor a launch: those
// lines were written into a log the client had already stopped reading.
//
// The project path deliberately does not exist. `detectProject` accepts a `.xcodeproj`
// suffix without touching the disk, so `/start` does everything it normally does bar
// finding a project, and the background xcodebuild fails quickly against a real
// directory — which is the window this asserts in.
if (!existsSync('/usr/bin/xcrun')) {
  console.log('skipping the /start detachment check: no xcodebuild on this machine')
} else {
  const res = fakeResponse()
  const before = Date.now()
  await startRoute.handler(fakeRequest({
    body: JSON.stringify({
      path: join(tmpdir(), 'dsh-xcodebuild-detach', 'Nope.xcodeproj'),
      action: 'run',
      scheme: 'Nope',
      configuration: 'Debug',
      destination: 'generic/platform=iOS',
    }),
  }), res)
  const elapsed = Date.now() - before
  equal(res.statusCode, 200, 'start accepts a run and answers 200')
  const started = JSON.parse(res.body)
  check(typeof started.runId === 'string' && started.runId !== '', 'start names the run it created')
  check(elapsed < 1000, 'start answers without waiting for the build to finish', `${elapsed}ms`)

  const afterRes = fakeResponse()
  await stateRoute.handler(fakeRequest({ body: '' }), afterRes)
  const inventory = JSON.parse(afterRes.body)
  equal(inventory.activeRunId, started.runId,
    'the run is active — and already tagged — the moment start answers, so the panel can poll it')
}

// --- what the model asked this plugin to do -------------------------------

// The panel's AI strip is fed from the host, not guessed from a run: a step exists from the
// moment the model calls a tool, which is what lets the panel open on a build before its first
// line arrives, and what makes a read visible too.
{
  const stepFor = async (sessionId) => {
    const res = fakeResponse()
    await stateRoute.handler(fakeRequest({ body: JSON.stringify({ sessionId }) }), res)
    return JSON.parse(res.body).agentStep
  }
  const agentExec = { agent: { session: { header: { cwd: '/Users/example/KnownProject' } } } }

  // A read that names no device, run as the model would: the step is recorded whether or not
  // the call itself can answer, because the panel is told what was ASKED, not what worked.
  const logTool = registeredTools.find((tool) => tool.name === 'xcode_log')
  await logTool.execute({ runId: 'xr-nothing', grep: 'error:' }, agentExec).catch(() => {})
  const read = await stepFor('session-known')
  equal(read?.tool, 'xcode_log', 'the step names the tool the model called')
  equal(read?.kind, 'read', 'a read is recorded as a read, so it never opens the panel by itself')
  equal(read?.runId, 'xr-nothing', 'and carries the run it was about')
  check(String(read?.detail).includes('grep error:'), 'with the fields that identify the step', read?.detail)
  equal(read?.workspace, '/Users/example/KnownProject', 'tagged with the calling session workspace')

  // The strip belongs to one session's project: another workspace is not shown this step, and a
  // panel that cannot name a session is not either.
  equal(await stepFor('lookin-no-step'), null, 'another workspace sees no step')
  equal(await stepFor('session-no-cwd'), null, 'and neither does a session with no directory')

  // A new call replaces the step, newest first: the strip is what the model is doing now.
  const doctorTool = registeredTools.find((tool) => tool.name === 'xcode_doctor')
  await doctorTool.execute({}, agentExec)
  const newest = await stepFor('session-known')
  equal(newest?.tool, 'xcode_doctor', 'the newest call is the step on screen')
  check(Number.isFinite(newest.at) && newest.at >= read.at, 'with the time it happened', `${newest.at} vs ${read.at}`)
}

// --- opening a project in Xcode ---------------------------------------------
//
// The route is what the panel's Xcode button calls. It must refuse anything that is not an Xcode
// project BEFORE it spawns `open`, so these cases only use paths that never reach an app: a
// directory with no project in it, and a path that is not there. A real project is not opened here
// because that would launch Xcode on the machine running the suite.
{
  const openRoute = registeredRoutes.find((route) => route.path.endsWith('/openXcode'))
  check(openRoute !== undefined, 'openXcode is a mounted route')
  const empty = mkdtempSync(join(tmpdir(), 'dsh-xcodebuild-noxcode-'))
  const none = fakeResponse()
  await openRoute.handler(fakeRequest({ body: JSON.stringify({ path: empty }) }), none)
  equal(none.statusCode, 500, 'a directory with no project is refused, not opened')
  check(/no \.xcworkspace, \.xcodeproj, or Package\.swift/.test(JSON.parse(none.body).message ?? ''), 'and the refusal names what was looked for', none.body)
  rmSync(empty, { recursive: true, force: true })

  const missing = fakeResponse()
  await openRoute.handler(fakeRequest({ body: JSON.stringify({ path: '/definitely/not/here' }) }), missing)
  equal(missing.statusCode, 500, 'a path that does not exist is refused')
  check(/does not exist/.test(JSON.parse(missing.body).message ?? ''), 'and says it does not exist', missing.body)

  const nothing = fakeResponse()
  await openRoute.handler(fakeRequest({ body: JSON.stringify({}) }), nothing)
  equal(nothing.statusCode, 500, 'a request with no path is refused')
}

// --- a host that has dropped `connection.requestRejection` ------------------
//
// DSH 0.3 admits a request itself, before any handler runs, and the service the plugin used
// to ask is gone. The handler used to call it unconditionally, so on that host every panel
// call threw inside the handler and the host answered the throw with an empty 400 — the
// panel's `HTTP 400` on Search, whatever path was typed. Two shapes of "gone" are mounted
// here: no `connection` at all, and one that throws when it is read.
for (const shape of ['absent', 'throws']) {
  const routes = []
  const base = makeCtx()
  apply({
    ...base,
    inject(services, callback) {
      if (services[0] !== 'webServer') return base.inject(services, callback)
      const webCtx = {
        effect: (cb) => { const dispose = cb(); return typeof dispose === 'function' ? dispose : () => {} },
        webServer: { register(route) { routes.push(route); return () => {} } },
      }
      if (shape === 'throws') Object.defineProperty(webCtx, 'connection', { get() { throw new Error('connection is not available') } })
      callback(webCtx)
    },
  })
  const route = routes.find((entry) => entry.path.endsWith('/projects'))
  check(route !== undefined, `${shape}: the projects route is still registered`)
  const empty = mkdtempSync(join(tmpdir(), 'dsh-xcodebuild-nofence-'))
  const res = fakeResponse()
  await route.handler(fakeRequest({ body: JSON.stringify({ path: empty }) }), res)
  equal(res.statusCode, 200, `${shape}: a panel call is answered, not refused with 400`)
  equal(JSON.parse(res.body).root, empty, `${shape}: and it answers for the path it was given`)
  rmSync(empty, { recursive: true, force: true })
}

console.log(`${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.error(`${failures} FAILED`)
  process.exit(1)
}
console.log('host mount OK')
