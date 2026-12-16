# Changelog

## 0.6.29

### Changed

- **The LookServer / LLDB view-tree switch moved out of the build panel into the plugin's page in
  the Plugins manager.** The LLDB drawer head no longer carries it. The setting is the plugin row's
  `treeSource` Config field (volatile, `'helper'` by default, or `'lldb'`), shown as a two-state card
  contributed to the `plugins.bundle.config` slot — rendered on the dsh-xcodebuild bundle page beside
  the enable and uninstall controls. It is saved through the shared settings form
  (`ctx.configForms.get('dsh-xcodebuild')`) and accepted by the Host immediately: the host reads the
  Config on each view-tree, attribute, layout and edit read, so the panel and the model's tool follow
  one setting without a restart. The per-browser `dsh-xcodebuild:treeSource` localStorage choice and
  the `treeSource` request field are gone. `treeSourceOf` now normalizes the Config value (anything
  other than `'lldb'` is LookServer), and the new `Config` schema is pinned in host-mount: the
  default is `'helper'`, `'lldb'` is accepted, any other value is refused.

## 0.6.28

### Added

- **A switch picks which framework reads the view tree, and LookServer is the default.** The LLDB
  drawer head now carries a two-state control — `LookServer` (the in-app helper: it answers over its
  socket, the app keeps running, and the first read only attaches once to load it) and `LLDB` (the
  debugger's own expressions: it attaches and stops the app for the read). The choice is remembered
  in localStorage and sent as `treeSource` on each read request; the host's `treeSourceOf` treats
  anything other than the exact value `'lldb'` as the default, so an older panel that sends nothing
  — and the model's own `xcode_lldb` tool — still uses LookServer. In `LLDB` mode the host skips the
  probe completely: no adoption of a running helper and no injection, both for the tree read and for
  the attributes, layout and edit reads, all of which fall through to their existing LLDB paths.
  When LookServer is chosen but the helper cannot be used, the old fallback to the debugger still
  applies. `test/probe.test.mjs` pins the decision and `test/client-interaction.test.mjs` pins the
  switch and the requests it sends.

## 0.6.27

### Added

- **An `Xcode` button opens the selected project in Xcode.** It sits between `Search` and `Change` and
  appears only while a project is selected, because there is nothing to open before that. The host
  does the opening (`open -a Xcode -- <path>`), so on a remote host it opens there rather than in the
  browser. The path goes through `detectProject` first, so the route refuses anything that is not a
  `.xcworkspace`, a `.xcodeproj` or a Swift package, and it is passed to `open` as its own argument
  after `--`: a directory with a space or Chinese characters in its name (`蜜语-Dev`) needs no quoting,
  and a name that looks like a flag cannot become one. A refusal comes back as a sentence in the
  panel's error line — Xcode not installed, with the `xcode-select` command that fixes a wrong
  selection; a path that has gone; a timeout — not as an exit code. The new logic is in
  `lib/open-xcode.js`, with `test/open-xcode.test.mjs`; the route and the button are covered in
  `host-mount` and `client-interaction`, neither of which launches Xcode.

## 0.6.26

### Fixed

- **The panel runs on React 19, the client runtime DSH 0.3 ships.** The host now provides React 19.3
  to client plugins and no longer supports 18. The panel was exercised against it for the first time
  (the client suite, with React 19.3.1): 21,679 `Encountered two children with the same key`
  warnings, and a rendering that React 19 documents as unsupported when it happens — duplicated or
  omitted rows. Three causes, all in `lib/client.js`:
  - the canvas bar keyed its `边框` checkbox `outline`, the same key as the `图层树` toggle in the
    same array, and the two constraint lists in the layout pane both keyed `list` (and their two
    `none` notes both `none`). They are now `borders`, `list-own`/`list-ref` and `none-own`/`none-ref`;
  - the build log and the LLDB transcript use the host's line number as the row key. A host that
    restarts under a panel which keeps its window starts numbering at 0 again, and the same numbers
    arrived a second time as new rows. A line at or below the number the panel already holds is the
    host repeating itself and is no longer appended.
  After the change the same suite raises none.
- **The read-cost row is drawn for every read, not only one that brought attributes with it.** The
  timing and the "no debugger" mark were stored inside the branch that handles the prefetched
  details, so a read that answered with a tree and nothing else showed neither. `adoptMs` — the time
  to find the helper the app was already running, which is the whole cost of an adopted read — was
  also left out of the total.

### Changed

- `package.json` no longer lists `connection` under `dshHostRuntime.server.optionalServices`: the
  plugin does not inject it any more (0.6.25). `test/client-interaction.test.mjs` runs against React
  19, reads the camera's pan from a transform that a newer jsdom serialises as `translate(0px)`, and
  compares it to half a pixel, which is all that jsdom keeps of a CSS length; the helper-read test
  now opens the LLDB drawer before it presses View Hierarchy, as a user has to.

## 0.6.25

### Fixed

- **The panel works on a host that has no `connection.requestRejection`.** DSH 0.3 admits a request
  itself before any route handler runs, and the service the plugin asked first is gone (the upgrade
  guide `connection-page-peer` lists `requestRejection` among what was removed). Every panel route
  called it unconditionally, so on that host the handler threw a `TypeError` before reading the
  request, and the host answers a throwing handler with an empty `400` — which the panel could only
  show as `HTTP 400`, on Search and on every other call, whatever path was typed. The routes now mount
  behind `webServer` alone, and ask `requestRejection` only when the host still has one, so older
  hosts keep their Host/Origin fence and newer ones rely on their own admission. Measured: the typed
  path `/Users/mac/Project/workSpace/OldProject` finds `Enshi/Enshi.xcworkspace` and detects 70 schemes
  when the handler is reached; the failure was before it. `test/host-mount.test.mjs` now mounts a host
  with no `connection` and one whose `connection` throws when read, and calls the real `projects`
  handler on both.

## 0.6.24

### Added

- **A view-tree read finds the helper the app is already running, without attaching a debugger.**
  The helper lives as long as the app process, and the debugger is only needed to put it there — but
  the host forgot it on every restart, so each new host session attached all over again: measured
  8.5 s on a simulator before the first byte of the tree, 15–23 s on a phone. The port is no longer a
  secret held by whoever injected it: a phone's helper always listens on the same port, and a
  simulator's derives from the app's own identity (`probeKnownPort`), so any later host can ask the
  obvious question and adopt it. Measured on the same simulator app, a read from a fresh host went
  from **8.5 s to 257 ms**, with nothing attached and nothing stopped. A port that is already taken
  is not a failure — the injection falls back to any free port, and the read attaches and injects
  exactly as before.
- **A phone's read asks for every view's attributes and layout in ten requests, not eight hundred.**
  The helper answers one request per connection, and on hardware every connection crosses `iproxy`
  and the cable — so a 400-view tree used to cost up to 800 of them, which is what made a phone's
  read slower than the same read on a simulator. The helper now takes a `details` op with a list of
  addresses and answers all of them in one connection (`@@XCB-ATTR@@ <address>` /
  `@@XCB-LAYOUT@@ <address>` sections, split by `parseDetailSections` and fed to the same parsers as
  the debugger path). A phone asks for 40 views at a time; a simulator keeps the one-request-per-view
  loop, because a loopback connection is free there and batching measured no faster.
- **The helper's build cache is keyed by its source, not by the source's path.** The path does not
  change when the source does, so the first helper a machine ever compiled was reused for the life of
  the cache: an improved helper never reached a phone that already had the old one, and the host
  answered `no such op` for an op it had just written. Editing `lib/probe/xcb-probe.m` now rebuilds.
- **The stats row says what a read cost, and what it waited for.** A read returns
  `timing: {attachMs, adoptMs, helperMs, readMs, exportMs}`, and the panel shows the total with the
  breakdown in its tooltip — `0.3s · 无调试器` when the app answered for itself. Attach time and
  helper time are the difference between a panel that is slow and one that looks slow, and until now
  they were indistinguishable from a screenshot.

### Fixed

- **An install the device could not verify is checked against the bundle on disk, and tried once more
  if the bundle is fine.** The phone answers `ApplicationVerificationFailed` / `0xe8008001` both for a
  bundle that is really mis-signed and for one it received while it was still being written — a second
  build into the same DerivedData, or an indexing build overwriting the product — and the two read the
  same there. Measured on an iPhone X (iOS 16.7.12): a run failed with `Failed to verify code signature
  … 0xe8008001`, while the very same `.app` verified with `codesign --verify --deep --strict` (64 nested
  items, one identity, a profile that lists the device and expires in 2027) and installed on the next
  attempt. On either channel, `ideviceinstaller` or `devicectl`, that failure now runs the same
  `codesign --verify` the device would, and only a bundle that verifies is installed again, after three
  seconds; one that does not has its real signing problem printed instead of an identical second
  failure. Nothing else is retried.
- **A hardware run's temperature-tagged log is kept on disk.** The `[T=…]` tags only lived in the
  panel's ring, which is capped and dies with the host, while the report's `sed` commands pointed at the
  launcher's console — a file that carries no tag and no host clock for build lines — so the slice they
  printed could not show the temperature at all. Every tagged line is now also appended, prefixed with
  the host clock (`HH:MM:SS.mmm`), to `<run>-<start>-thermal.log`, the window report is written to the
  end of it, its `sed` commands point at it, and `run`'s summary carries it as `thermal.log`.
- **A helper is never handed to `devicectl` without the app's name.** `devicectl device info files`
  and `devicectl device copy to` both resolve the app's container from the bundle id they are given,
  and an empty one is a malformed request rather than a missing answer: the command answers `Invalid
  argument (NSPOSIXErrorDomain error 22 (0x16))` — a bare EINVAL with nothing in it to act on — which
  reads as a phone refusing the operation when the real cause is that the plugin does not know which
  app it is reading. Measured on an iPhone 13 Pro Max: an empty `--domain-identifier` gives that EINVAL,
  while a real bundle id gives a different, actionable failure. The pair is now checked before either
  command is built, and the probe reports `no bundle id is known for this app, so the helper has nowhere
  to be put: run the app once, or pass bundleId` instead. The probe is an optimization, so a read is
  never blocked by it — it falls back to the debugger exactly as before.
- **A read that is answered by a helper no longer reports a session it does not have.** The adopted
  path answers `session` as the idle one it is, instead of the last attached session's pid — which on
  a relaunched app was a pid that no longer existed.

## 0.6.23

### Added

- **Every line a run writes now says how hot the phone was when it was written**, and the run ends
  with the windows in which the phone warmed. A run is read after the fact to answer a question like
  "did this fail because the phone was throttling?", and until now the log could not answer it: the
  temperature was a separate script (`scripts/thermal_merge.py`), merged with the log by hand, after
  the fact. The PMU reports its battery temperature over the classic diagnostics channel
  (`pymobiledevice3 diagnostics battery monitor`), which the plugin now reads for the whole run and
  stamps onto every line as `[T=31.79C]` — `[T=31.79C+]` when the phone is charging, because charging
  warms a phone on its own and a log that cannot tell the two apart invites the wrong conclusion. The
  unit is Apple's: 3179 counts is 31.79 °C. At the end of the run the same 5-minute ≥ 0.3 °C window
  analysis the script printed is printed into the log, with a `sed` command per window and counts of
  what fired inside it against how often the same message fired outside — a message that fires equally
  often outside the window was doing its normal work. The samples themselves are kept as a CSV per
  run (`<run>-<start>-battery.csv`), and `run`'s summary carries `thermal: {samples, peakC, lastC,
  charging, windows, csv}`.
- **`npm run sync:profiles` says which installed copy of this plugin is on which version, and copies
  the working tree into the profiles it can.** A profile that pins an old build is indistinguishable
  from a bug from the panel: the web profile here sat on 0.2.1 while this checkout reached 0.6.22, so
  an iOS 16 install failed on an `ideviceinstaller` command line that had been corrected in 0.6.19 —
  `-i`, which 1.2.0 rejects with its usage text, reported as the install's own failure. The script
  reports every DSH profile that depends on the plugin; `--write` replaces a plain profile's copy with
  a tarball packed exactly as `npm publish` packs it, and a generation profile — whose installer
  refuses a non-self-contained tree — is reported with the `plugin_manager install_bundle` call that
  updates it instead.

## 0.6.22

### Added

- **Views are now read out of the running app, not out of a stopped one.** Reading the tree, the
  styles, the attributes, the layout, the per-view pictures and an edit each used to cost a debugger
  stop — the app froze, was asked, and was let go, over and over. Now the app is asked to answer for
  itself: LLDB loads a small helper into it **once** (`dlopen` of `lib/probe/xcb-probe.m`, compiled
  for the app's platform, signed and copied into its data container on a phone), and from then on
  every read is a JSON line over the app's own loopback socket — forwarded to this Mac by `iproxy` on
  hardware. Every op answers in the same text the debugger path prints, so the existing parsers and
  the existing panel are unchanged, and the two paths stay comparable. The stop that loads the helper
  is the only one left, and the app is running again immediately afterwards.
- **The status row says which of the two is in use** — `读视图不停 App` while the app is answering for
  itself, `调试器读取：<reason>` when the read had to go through the debugger — and `op: state`
  carries it as `probe: {active, port, note}`, because "the app is never stopped" and "the app is
  stopped on every click" are indistinguishable from a screenshot.
- `iproxy` is registered as a dependency (`brew install libusbmuxd`, which `libimobiledevice` already
  brings in) and named in the classic channel's combined install command.

### Fixed

- **A device run that cannot reach its phone now says so before the build.** An unpaired phone used
  to fail at the INSTALL — after the whole build, minutes later — and the fix for it is a tap on the
  phone (Trust). Nothing about a device is or was remembered, so the next Run always saw the truth;
  what was missing was any check up front. `run` now asks CoreDevice about the destination once,
  before the first line of compiling, and refuses in about a second when the phone is known to be
  unpaired: naming the phone, saying that CoreDevice was asked again and still says unpaired (which
  is what tells a person their Trust tap did not land), and that nothing was built. A phone that is
  merely away, absent from CoreDevice (an iOS 16 device), or a destination with no id is left to the
  toolchain exactly as before.
- **A host that dies is no longer survived by its debugger.** `dispose` was the only path that
  signalled lldb, so a harness restart, a crash or a SIGTERM ended the process with the session still
  open — leaving an lldb holding the app STOPPED, which is the frozen app this plugin keeps being
  blamed for, with nothing left attached to let it go. The session now SIGTERMs its child from an
  `exit` listener as well (measured: a fixture app left running with an orphaned `lldb` and
  `debugserver` also wedged CoreSimulator, so the next `simctl install` never returned), and the
  polite detach-then-quit path is unchanged.
- **A phone that is plugged in but not paired now says so, instead of passing CoreDevice's raw
  sentence through.** Measured on a cabled iPhone XS Max (iOS 18.7.9) whose pairing record this Mac
  does not have: `devicectl` DISCOVERS the phone (`pairingState: unpaired`) and then every route
  answers `The device must be paired before it can be connected. (com.apple.dt.CoreDeviceError error 2
  (0x02))` — which names no phone, no cause and no remedy. Installing, launching, the Apps list, the
  app log, the rendered views, the window image and the helper's own copy now say which phone it is,
  that CoreDevice can see it and simply has no pairing, and what to do: unlock it, plug it in, tap
  Trust, or pair it again with `xcrun devicectl manage pair --device <udid>`. The destination list
  says `(not paired)` beside such a device before a build is even tried, `paired` travels on the
  destination record (`device-sources.js`), and the failure is only read as this one when the output
  really is a `RemotePairingError` — a bare `error 2` from another domain is not.
- **The first read of a session left the app stopped.** An attach stops the app, and `pauseFor` only
  resumes a process *it* stopped — so the stop the attach left behind stayed, and every read after it
  found the app stopped again. The helper needs the app's own threads to answer at all, so the stop
  the attach left is now ended when the helper is brought up; a stop the user asked for (the panel's
  Interrupt) is still left exactly as it was, and reads go through the debugger there.

## 0.6.21

### Fixed

- **A debugger, a build or a read the model started in ANOTHER workspace no longer takes this
  panel's screen.** The plugin holds one LLDB for every panel in the process, so `op: state` answered
  every panel that a session existed — and the drawer opened itself in all of them, including the
  projects the model was not working in. The host now records which workspace the session was opened
  for (`lldbEnsureAttached`, the one place a session is attached), answers `mine` with it, and the
  drawer only opens itself for its owner. The build reveal is held to the same rule from the client
  side: the step is compared against the workspace it arrived WITH, and a step that names no
  workspace — which is no evidence of belonging here — leaves the panel where the user put it. The
  debugger's handle still says an app is held, so nothing is hidden; only the unasked-for takeover is.

## 0.6.20

### Added

- **A build the model starts brings the panel forward, and every step is named in it.** A run tagged
  `by agent` used to be adopted only if the panel happened to be open, so a build from `xcode_run`
  ran unseen. Now the panel opens itself for a build, test, clean or archive: the official right
  sidebar is asked for this plugin's tab through `sidebarRight.openTab`, and a shell whose column is
  owned by better-sidebar — or that has no sidebar at all — gets the floating panel, because this
  plugin has no verified way to bring one of its better-sidebar tabs forward. One reveal per step:
  a step already revealed is not reopened, so a panel the user closes stays closed.
- **An "AI" strip in the panel** names what the model last asked this plugin to do, in words
  (`正在构建 · Enshi · Debug`, `正在调试 App`), with how long ago it was — including the reads that
  leave no run behind (`xcode_lldb`, `xcode_device_log`, `xcode_log`, `xcode_project`,
  `xcode_destinations`, `xcode_doctor`). The host records each step in `noteAgentStep`, keyed by
  workspace exactly like runs, so a panel only ever shows its own session's steps; the strip says so
  plainly when the model has not called the plugin yet.
- **A switch beside it, `AI 调用时自动打开`**, turns the opening off for anyone who would rather not
  have the sidebar switch under them. On by default, remembered in `localStorage` under
  `dsh-xcodebuild:autoOpen`. Reads never open the panel whatever it says — only a build does, and the
  strip shows them either way.

### Fixed

- **`npm test` and `npm run test:mount` run again after a desktop update.** The client suite loads
  jsdom, React and React DOM out of the desktop's `app.asar`, and it looked for them under
  `Resources/app` — the spelling the Electron main process aliases to the archive. The current build
  runs `npm test` under a Helper binary launched as Node, where that alias does not resolve, so the
  suite died on `Cannot find module …/Resources/app/node_modules/jsdom`. The archive itself, the
  project's own `node_modules`, and `DSH_XCODEBUILD_TEST_MODULES` are tried now, the alias last.
- **The mount suite's expected route list is current again**: it predated the `installPlan` and
  `install` routes, so `npm run test:mount` failed on a fully working host half.

## 0.6.19

### Fixed

- **The iOS 16 install uses whichever `ideviceinstaller` spelling the tool speaks.** `ideviceinstaller`
  1.2.0 — Homebrew's current formula — moved installing from the flag `-i <app>` to the command
  `install <app>`, and it rejects the old flag instead of aliasing it, so a legacy run on a phone
  whose build had just succeeded failed with the tool's own usage text:
  `ideviceinstaller: invalid option -- i`. The shape is now read from the tool's own `--help`
  (`lib/legacy-install.js`) — 1.1.x's `-i, --install ARCHIVE` against 1.2.0's `install PATH` — and if
  a tool ever refuses the line it was handed, the other shape is tried once, because a refused command
  line means nothing was uploaded. Verified against an iPhone 10,3 on iOS 16.7.12 with
  `ideviceinstaller 1.2.0_1`: the old argv exits 2 with the usage, the new one installs to
  `Install: Complete`.
- **Apps waits for the device list instead of refusing.** Pressing Apps while the panel was still
  reading its destinations sent an empty destination, and the popup showed the host's
  `no destination is selected in the panel, so there is no device to list`. The popup now says the
  device list is being refreshed and asks the user to wait, and when the refresh succeeds an Apps
  popup that is still open reads the running apps again, for the destination selected now.

## 0.6.18

### Fixed

- **3D layers stand Lookin's distance apart on a real screen, and the spacing slider works.** The
  distance between levels was scaled by the width of everything the tree holds, and a list is laid
  out unscrolled: on 蜜语-Dev the tree spans 174 642 points, so one level stood about 8 000 points
  from the next — the stack reached far outside the stage, and dragging the slider moved layers that
  were already out of sight. A level is now Lookin's own distance, `(0.1 + spacing × 0.7) × 100`
  points — 25.4 at the default 0.22, 10 to 80 across the slider — whatever the tree holds, as in
  Lookin, whose scene draws one point as 0.01 and spaces levels by that formula.

## 0.6.17

### Changed

- **3D layers stand closer, the way Lookin's do.** Two things made the stack too tall:
  - The spacing started at 0.35; it now starts at Lookin's default `zInterspace`, 0.22 (the
    slider still runs 0–1, through the same `0.1 + spacing × 0.7` formula).
  - Every view was its own level. Lookin gives a view under a folded one its folded ancestor's
    level (`previewZIndex = superItem.previewZIndex`), so a closed branch is one layer, not one per
    overlapping descendant. The canvas now does the same, following the tree's folds: fold a branch
    and its insides flatten onto it, open it and they stand apart again.
- **The default fold matches Lookin's.** Besides the bars and stacked transition views, the smart
  expansion now folds what Lookin's `classesPreferredToCollapse` folds — `UILabel`, `UIButton`,
  `UIImageView`, `UITextField`, `UISwitch`, `UIVisualEffectView` and the other system controls whose
  insides are UIKit's — and hidden views. Their private subviews no longer fill the tree, nor stack
  extra layers in 3D.

## 0.6.16

### Added

- **The canvas draws each control as it looks.** One more expression in the same stop as the tree
  reads every view's resolved background, text colour, font size and weight, alignment, corner
  radius, border, opacity and clipping (`lib/view-style.js`), so the boxes carry the control's look
  even where no window image exists — an iOS 16 device, or 3D. Views that draw something of their
  own (an image, a label's glyphs) then get their own picture, fetched in the background twelve at a
  time, each batch one short stop (about 0.1–0.2 s measured), and never while another action runs.
  Both expressions are header-free, because `@import UIKit` fails on the classic channel.
- **Control pictures are cached for the life of the process.** Keyed by device and pid, so a
  re-attach to the same process keeps them, and a new pid starts empty. A first look matches
  loosely (the same view, by address, class and size) so the canvas fills at once; a press of View
  Hierarchy over a tree already shown is a refresh and matches strictly — an image view by its UIImage
  and tint, a label by its text and text style, anything that draws itself is fetched again.

### Fixed

- **A detached session no longer answers the next read with "the process is idle".** It is attached
  again instead.

- **The canvas no longer scales its picture off the stage.** The world's transform is written for
  a top-left origin, but the element kept the default centre origin. The world is sized to every
  frame the tree holds (780 × 18242 on 蜜语-Dev), so its scale pivoted about (390, 9121) and threw
  the window thousands of points away. In Chrome it measured at y = 5070 on a 400-high stage. The
  amount depended on the stage's size, which is why resizing the drawer or toggling a column made
  the picture disappear. The origin is now `0 0`, and the window sits centred.
- **The canvas fills the workspace, and the tree and inspector float over it, as in Lookin.**
  Showing or hiding 图层树 or 检查器 no longer changes the stage's size. The picture is fitted and
  centred in the part of the stage the columns leave open.
- **The canvas scrolls like a scroll view.** A slide reaches all the content the tree holds,
  including what a list keeps below its fold, and stops at its edge. The top of a tall 2D window
  can be brought into view, and the picture can never be slid away into nothing. The pan is kept in
  the window's own points, as Lookin keeps its stage position in scene units.
- **A stage that changes size re-centres.** Resizing the drawer, or showing or hiding a column,
  puts the view back on the middle of the content, at the zoom it had.
- **The canvas keeps its room on a small screen.** With a tree read, the LLDB drawer keeps at least
  340px (or the whole panel, if the panel is smaller), and the log strip gives way first.

- **The canvas is fitted to the window, not to every frame the tree holds.** Scroll offsets are not
  read, so a long list's content lands where it would be unscrolled. On 蜜语-Dev, a refresh footer
  at y = 18240 and a paged cell at x = 780 made the extent 780 × 18242. Fitting to that drew the
  390 × 844 window at 2.5 %, so the stage looked black. The stage now fits and centres on the
  shown root's frame, and views outside it are still drawn, off the edge.
- **View pictures are right side up.** A `CGBitmapContext`'s origin is bottom-left, and
  `renderInContext:` draws the top-down layer tree into it unchanged. Both the window image under the
  boxes and each view's own picture came back upside down. Both contexts are now flipped. This was
  checked on the device by rendering the window both ways.
- **The image read compiles in every app.** A local named `scale` collided with the symbols images
  export (`Multiple external symbols found for 'scale'`). It is now `xcbImageScale`, and the
  tests reject `scale`, `context` and `space` as local names.

## 0.6.15

### Fixed

- **Opening the LLDB drawer no longer shows the view-tree section.** 0.6.14 hid the tree *column*
  inside the section, but the section itself still opened every time the drawer did: opening the
  drawer quietly restores the last tree read from the host's cache, and a restored tree opened the
  section as if it had just been asked for. The section now starts folded and only an asked-for read
  — View Hierarchy, Take over — opens it; a cached tree waits behind the head's `Tree` toggle, already
  loaded. The tree column inside the section is shown again when the section is, as before 0.6.14.

## 0.6.14

### Changed

- **The LLDB drawer's view-tree column is no longer shown by default.** A read brings up the canvas
  whole — the screen itself, which the column used to cover on its left — and `图层树` in the tree's
  toolbar opens the column when it is wanted, as before. Picking a view on the canvas, the inspector,
  and the fold state are unaffected.

## 0.6.13

### Added

- **添到聊天 says where a reference comes from and what it points at.** Everything the panel puts
  into the chat now opens with the same three lines, so the AI never has to guess what the user means:
  `source` (which read or which run produced it, from which app or project, and when), `refers to`
  (exactly what the reference denotes), and `reach it` / `read around it` (the tool call that gets at
  the same thing, or the rest of it).
- **A view** says it is one live `UIView` instance at that address — not its class, since a screen
  has dozens of `UILabel`s — read by LLDB from which process, on which destination, at what time; and
  where it is in the source: a Swift view's module and type (`Example.StatusLight` → `class
  StatusLight` in `Example`), an app Objective-C class's `@interface`, and for a system view the
  nearest app-defined ancestor, which is where the code that builds it lives. The picked view's chip
  above the LLDB prompt has its own `添到聊天` button.
- **Build log lines.** Right-click a line — or select several — and `添到聊天` hands over those exact
  lines, numbered as the panel numbers them, with the run they belong to (action, run id, scheme,
  configuration, destination, how it ended, project) and the `xcode_log runId=… from=…` call that
  reads the lines around them. A filter that was on is mentioned, since lines between the picks may
  be missing. Long picks keep their head and tail.
- **Build errors.** A run with errors has `添到聊天` beside the count: every error xcodebuild reported,
  each naming its `path:line:column`, with the run they came from.
- **LLDB transcript lines.** The same right-click, with the session they came from — the one the
  drawer shares with `xcode_lldb`, attached to which process and pid, in what state — and what `$v`
  was in those commands.


## 0.6.12

### Fixed

- **The disclosure triangle is drawn, not set in type.** It was a `▸`/`▾` character at 9 points,
  which on this panel renders as a dot: the fold worked, but the row could not say which way the
  subtree had gone. It is a triangle in borders now — `▾`-shaped while open, `▸`-shaped while shut —
  and it **turns 90° as it opens**, so the click is felt as well as seen. The hit area is the full
  height of the row, hovering it lights a small square behind it so it reads as a button, and the
  tooltip says `折叠这 2 个子视图（⌥ 点击整枝）`.
- **A shut row says how much it is holding.** A folded view carries a dim `+2` beside its triangle,
  so "did I just fold this, and is there anything in it" is answered on the row itself instead of by
  unfolding it again.
- The inspector's class groups carry the same drawn caret, for the same reason.
- Each triangle is a `role="button"` with `aria-expanded`, so the state it shows is also the state it
  announces.

## 0.6.11

### Added

- **The view tree folds, the way Lookin's does.** Every row with children carries its disclosure
  triangle — `▾` open, `▸` shut — and the triangle is the only thing on the row that folds: clicking
  the row still picks the view, as in a native outline. `⌥`-click folds a whole branch at once
  (Lookin's `collapseAllChildrenOfItem:`), the arrow keys do what a desktop tree's do (right opens a
  folded branch or steps into it, left folds it or steps out to the parent, up and down walk the
  visible rows), and a view picked on the canvas opens its ancestors first, because a selection
  nobody can see is not a selection — Lookin opens its outline to whatever its preview selected for
  the same reason.
- **And it remembers the shape.** A fold is kept by **address**, which is the only identity that
  survives a re-read, so reading the tree again — after a rebuild, a rotation, a change of screen —
  leaves the branches the user closed closed. Lookin keys its expansion state by the layer's object
  id for exactly this reason.
- **Three expansion modes, in Lookin's own terms.** `智能` (the default, Lookin's `expansionIndex`
  3): what is on screen is open, the chrome is not — a `UINavigationBar` or `UITabBar` keeps its own
  row but folds its subtree, and of the `UITransitionView`s a window stacks on each other only the
  last one, the one holding the content, is open. `展开` is everything, `折叠` leaves only the
  outermost windows. Folding is set aside while a search or a focus is on, so a match deep inside a
  closed branch is still reachable; Lookin saves and restores its expansion around both for the same
  reason.

## 0.6.10

### Fixed

- **The view tree is read on a target whose UIKit module cannot be imported.** `recursiveDescription`
  is a private method no header declares, so with no module loaded the evaluator has no return type
  for the send and refuses the expression:
  `no known method '-recursiveDescription'; cast the message send to the method's return type`. The
  result is now cast to `NSString *`, which is exactly what that message asks for and is inert where
  the method IS known — measured on an iPhone 17 simulator in a session that had imported nothing,
  where the casted send evaluated and parsed 96 records. Without a tree there are no boxes on the
  canvas at all, which is what such a device looked like.
- **And the screen probe beside it names no `CGRect`.** It read `CGRect b = (CGRect)[… bounds]`, which
  is the same trap twice over: a struct may not be a VALUE in an expression on Xcode 26, and a
  declaration whose type the evaluator does not know is dropped on a headerless target — after which
  the name is unresolved and the linker reports a symbol collision instead of the missing type. The
  bounds now come out of `NSValue` as four doubles, and its locals are prefixed (`xcbBounds`,
  `xcbBox`, `xcbScale`) the way this file already had to learn: an unprefixed `names` once answered
  `Multiple internal symbols found for 'names'` against a live app.

## 0.6.9

### Fixed

- **A picture that came from a screen capture says so.** The host answers the window request with a
  note either way — why there is no picture, or why the one there is was cropped out of a capture —
  and the canvas kept that note only when the request FAILED, so a cropped window looked exactly like
  a rendered one. It is now kept whenever the host sends one: the `截图` tooltip reads `这张是<note>`
  rather than the "no screenshot" wording it used to show while a picture was on screen, and the
  status line marks the picture `· 截图（裁剪）`.

## 0.6.8

### Fixed

- **A device whose UIKit module cannot be imported gets its window on the canvas.** The backdrop was
  rendered by an expression that named `CGFloat`, `CGContextRef`, `CGImageRef` and
  `UIImageOrientation`, and on such a target every one of those is an unknown type name. Clang
  *recovers* from an unknown type by dropping the declaration that used it, so `CGFloat scale = 1;`
  vanished and each later use of `scale` became an external symbol lookup — which is how a render
  failure arrived as the unrelated `error: Multiple external symbols found for 'scale'`. The
  expression is now written in a second spelling that names no type a header declares (every local a
  builtin, every C pointer a `void *`, the C functions called as implicit declarations, the bitmap
  flags as the number the two enum names add up to, no fast enumeration), is free of `CGFloat` even
  in the spelling that does name types, and calls its scale `xcbScale` so a dropped declaration can
  never collide with a symbol again. The host tries the typed spelling, falls back to this one, and
  both were measured on a simulator: the typed one renders the window (26 KB PNG, `RENDERED 1
  SKIPPED 0`), and the headerless one rendered its PNGs in a session that had imported no module at
  all.
- **And if neither can run, the screen is captured and cropped to the window.** A capture needs no
  debugger, no expression and no headers — the platform's own screenshot tool and `sips` — so the
  canvas gets a picture even on a target this panel cannot attach to, with the note saying the
  picture is a capture. The panel sends the window's frame with the request (it is in the tree it
  already read) and the host measures the crop against the capture's own pixel width, which is what
  keeps the boxes on top of the right pixels. Measured through the host itself: `from=crop`, a 74 KB
  PNG, and the same geometry `sips -c <h> <w> --cropOffset <top> <left>` was checked against a
  1206×2622 capture to produce exactly 600×1200.
- **A `//` comment may not appear in the emitted expression.** The body is joined into one line
  before it is sent, so a comment inside it would comment out every statement after it — the walk
  would silently stop rendering. The reason for each loop now sits in the JavaScript around the
  template, and a test asserts the emitted text contains no `//` at all.

## 0.6.7

### Fixed

- **A two-finger slide moves the canvas instead of zooming it.** Every `wheel` event changed the
  scale, and a trackpad reports a two-finger slide as a wheel event with no modifier — so the canvas
  zoomed when it was meant to be steered, and the page under it scrolled too. The rule now follows
  what the gesture actually is: a slide moves the camera (⌘/Shift not needed), a **pinch** zooms — a
  pinch arrives as a wheel with `ctrlKey` set, which is how a browser reports it — and ⌘+wheel zooms
  deliberately. A mouse wheel reports lines rather than pixels (`deltaMode` 1), so a notch now moves
  16 px instead of 3 px, which is the difference between a wheel that works and one that appears not
  to. The inspector's image preview follows the same rule, since it is the same gesture.
- **The zoom percentage can be dragged.** It was a label; it is now the control — drag it sideways
  and the zoom follows the pointer multiplicatively (the distance that takes 50 % to 100 % also takes
  100 % to 200 %, so it can be aimed at either end of the range), double-click returns to 100 %, and
  the tooltip says both. A slider would have cost horizontal room the drawer does not have.
- **The release of a drag no longer undoes it.** Writing the value back on `pointerup` used the
  `props` of the last render, so a drag whose moves and release landed in one batch — coalesced
  `pointermove` events, or simply a fast drag — snapped the zoom back to where it started. Every move
  writes the zoom; the release commits nothing.

### Tests

- `test/client-interaction.test.mjs` (605 checks, was 594): a slide leaves both the percentage and the
  scale where they were and moves the camera instead; a pinch zooms without moving it; a line-mode
  notch pans by a line; dragging the percentage changes the zoom in the direction of the drag and
  double-clicking it returns to 100 %.

## 0.6.6

### Fixed

- **The canvas was a black rectangle, and now it is the app with the view frames on it.** Two things
  were wrong. The first is in the debugger: the expression that renders a view's own image had never
  compiled on Xcode 26. `po` evaluates in the target's language with no headers, so `CGFloat` was an
  undeclared identifier and the whole render failed before it started; with the modules imported
  (`@import UIKit; @import QuartzCore;`) it failed again, because LLDB's evaluator refuses every
  CoreGraphics struct held by value — `CGSize size = [layer frame].size`, `CGRect r = CGRectMake(…)`,
  `CGSize s = CGSizeMake(…)`, even reading `.size.width` off a temporary — with
  `error: attempt to use a deleted function`, in `po`, `expression -l objc` and `expression -l objc++`
  alike (measured live on an iPhone 17 simulator, iOS 26). Pointers, scalars, arrays and message
  sends are unaffected. The render now takes its geometry out of `NSValue` into a `double[4]`, draws
  into a `CGBitmapContextCreate` context at a pixel size computed from those doubles, and reads the
  image back with `CGBitmapContextCreateImage` — verified live: 96 views walked, the key window
  rendered 402×874. Every full export until now had fallen back to cropping a screen capture — the
  job's own note said `rendered from a screen capture`, but what it could not say was that the reason
  was a render expression that never compiled.
- **The 2D / 3D canvas draws the window's own picture under the boxes**, the way Lookin's preview
  does: one short stop, one view (`windows firstObject`), rendered at scale 1, fetched by the new
  `op=window` and drawn in the canvas's own coordinates — the tree's root frame — so it zooms, turns
  and pans with the boxes and a focused subtree still lines up with it. It is asked for once per tree
  read, never awaited by the read, and 刷新截图 re-reads it. Nothing about it can fail a read: no
  picture is no backdrop, and the toolbar's tooltip says why.
- **The boxes are visible, and they say what they are.** A 38 %-opacity 1 px border on a near-black
  stage read as an empty panel. Borders are now 75 %, fills are doubled, hovering is bright and any
  box with room on screen carries its class name.
- **An empty canvas explains itself instead of being black.** When no view can be drawn, the stage
  says how many records the tree held, how many the hidden filter dropped and how many had no frame,
  rather than leaving the reader to guess. The status line always reports the view count, the world
  size, the zoom and whether the screenshot is there.
- **A narrow dock no longer squeezes the canvas out.** The tree and the inspector columns now shrink
  before the canvas does (`min-width` 132 / 164 px against the canvas's 150 px), because a dock that
  can hold two of the three columns must not lose the one the row exists for.

### Changed

- **A read can be reused while the screen still looks the same.** A screen capture is shrunk to a
  16×32 grid of average brightness and compared cell by cell with the one taken when the tree was
  read (`lib/screen-print.js`), because looking at the screen does not stop the app while reading the
  tree does: over the threshold the cached tree is handed back without attaching at all, the drawer
  marks how fresh it is, and `fresh: true` — what the panel's own button sends — reads the app again
  regardless. `op=screen` reports the verdict on its own.
- **An iOS 16 and earlier device is told the boundary instead of being told it is missing.**
  CoreDevice knows iOS 17 and later, so against an older phone every `devicectl` route answers
  `com.apple.dt.CoreDeviceError error 1000` — "The specified device was not found" — about a phone
  that is plugged in, paired and answering on the classic channel at that very moment. `devicectl`
  cannot resolve it by NAME either, so no spelling makes it work, and the error sends the reader
  after the wrong problem. Every CoreDevice-only route now names the phone, its iOS version and the
  real boundary instead: the app list, the process list, the container app log, the launch-for-the-
  debugger step, the rendered view images, the window image, and the attach itself
  (`lib/legacy-inspector.js`, `legacyInspectorRefusal`). The verdict is asked once per phone and
  remembered, and a probe that does not answer is deliberately NOT remembered — a phone that is
  briefly unreachable must not be pinned as legacy for the rest of the process.
- **The classic attach is wired, through pymobiledevice3.** An iOS 16 and earlier device is
  attached the way Xcode reaches it: `pymobiledevice3 developer debugserver start-server` forwards a
  local port to the phone's debugserver (it starts `com.apple.debugserver.DVTSecureSocketProxy`, which
  `libimobiledevice` 1.3.0 does not know), and lldb connects to that port with
  `platform select remote-ios --sysroot "<DeviceSupport>/<ProductType> <ver> (<build>)/Symbols"`,
  `process connect connect://127.0.0.1:<port>`, `process attach -p <pid>`. The pid comes from
  `pymobiledevice3 developer dvt proclist`. A missing pymobiledevice3 is named with its install
  command; the forwarder never exits by itself, so it is ready on `Started port forwarding`, kept for
  the next attach to the same phone, and ended with the plugin. A phone that only answers over Wi-Fi
  is found too (`ideviceinfo -n`). Without this phone's symbols in iOS DeviceSupport, lldb reads them
  out of the phone, which can take many minutes; the failure note says so and how to fix it.

### Tests

- `test/view-shots.test.mjs` (39 checks, was 29): the two rules that were learned live are now
  asserted — no `CGSize`/`CGRect`/`CGPoint` is ever named in the expression, no `NSValue` is
  constructed but only read, the context is a bitmap one at a pixel size, and the module imports sit
  immediately after the `po`.
- `test/client-interaction.test.mjs` (594 checks, was 572): the backdrop is fetched by the tree read
  and drawn at the window's own size and URL, 截图 hides it, 刷新截图 reads it again, a re-render does
  not ask twice, and a box with room carries its class name.
- `test/host-mount.test.mjs` (111 checks): `op=window` with nothing attached refuses with a
  note and no image, and never describes a device with no name.
- `test/legacy-inspector.test.mjs` (37 checks, new): the notice names the phone, the udid, the iOS
  version and the boundary, says what does work, and never renders `undefined` for a missing field —
  and, asserted on the error CODE as well as the wording, never contains `CoreDeviceError`, `error
  1000`, `0x3E8` or anything that reads as "the phone is missing". The guard refuses only a named
  device on hardware: a simulator, a target with no kind, a blank id and an unknown device all return
  "go on" — the last of those without probing twice. The attach recipe is pinned too, because it is
  the part that would otherwise be rediscovered: the sysroot carries `/Symbols` (the bare
  DeviceSupport directory makes the platform adopt another device's SDK root), `connect` precedes
  `attach`, and the proxy's port is positional rather than `-l`.

## 0.6.5

### Changed

- **添到聊天 now leaves a chip in the composer, not a paragraph.** The view still goes in whole —
  class, address, the path from the window down, what it shows, its frame, its parent, the app it is
  in — but the composer shows `UILabel 0x10a3f…`, and the description replaces that chip only when
  the message is sent: the draft stays readable and the question stays the user's. The description
  travels in the chip itself (the composer's `insertReference`, with the source this plugin registers
  through `inputTriggers`), which is what keeps it correct through undo, copy and paste without a
  side table. A shell whose composer has no chips still gets the plain text, as before, and a
  composer that refuses the chip falls back to it in the same call.
- **A view row's right-click menu leads with 聚焦.** That is the filter the row's own control
  already toggled — the view and its subtree alone — and on the focused view the same place offers
  退出聚焦. Focusing clears the search, because focus and search are two filters on one list.

### Tests

- `test/client-interaction.test.mjs`: the mock composer now models chips apart from text — a label in
  the draft, `insertReference` refused unless the span is current and at the end, and a send that
  asks the chip's source to serialize it — so the checks assert the chip's label, the serialized
  description, and that the pre-existing draft survives. The right-click menu is checked to lead with
  聚焦, to show that view and its subtree alone, and to offer 退出聚焦 on the focused view.

## 0.6.4

### Fixed

- **Every attach printed a column of `error: Process must be launched.`** A device attach answers in
  about a second and the stop that expressions need arrives 10–25 s later, and in that window the wait
  asked for a stop once every 3 s — seven refusals on one attach, for a nudge that changed nothing,
  because it is `device process attach` itself that sends the app SIGSTOP. `process interrupt` and
  `process status` both require a process LLDB has already *launched*; while the attach is still
  settling they are answered with that refusal and nothing else.
  The wait now asks LLDB what its process is doing before it asks for anything, with
  `script print("xcb-lldb-state=" + str(lldb.debugger.GetSelectedTarget().GetProcess().GetState()))`
  — a `script` command is not a process command, so it is answered whatever the state is, including
  `0` when there is no process at all (verified against a real lldb: no target answers `=0`, a live
  attach answers `=5`, no error either way). An interrupt is sent only when that answer is `running`,
  which is exactly the case it is for: an app that was ALREADY RUNNING when the attach happened is
  not stopped by attaching, and `process interrupt` is the one command LLDB answers while the
  inferior runs. When the state question itself cannot be answered in time — a command queued behind
  a running inferior — the blunt ask is still made, because that is the case where waiting is the
  failure (the 90-second silence measured on 蜜语-Dev).
- The `process status` probes are kept: they are what report `stop reason = signal SIGSTOP` while an
  attach is finishing, which is how a slow attach is told apart from a stuck one. Only the interrupt
  is withheld.
- These probes stay out of the panel's transcript, as before, and so do their answers — including the
  new state answers, which are recognised by their own prefix and never shown.

### Tests

- `test/lldb-session.test.mjs`: a settling attach is scripted the way a device behaves — the stop
  arrives 3.6 s after the attach, the state is `attaching` throughout — and asserts that not one
  interrupt is sent, that no `Process must be launched.` reaches the transcript, that the state was
  asked of LLDB at least twice, and that the `process status` probes still are. Removing the gate
  fails it: three interrupts and no state question.
- The scripted LLDB now answers the state question from a per-test process state, and `sessionWith`
  forwards options meant for the child.

## 0.6.3

### Fixed

- **A read that names a pid and no destination was still treated as a fresh attach.** 0.6.2 answered an
  *unnamed* read from the session that is attached, but it called a request unnamed only when it named
  nothing at all, and the panel does send a pid — the app picked from the Apps list — or a bundle id
  without a destination. `id` is the only field that comes from a destination string, and
  `attachCommands` only ever emits `device select <id>` for it: without one, LLDB attaches on whatever
  device is already selected, which is the one being read. So such a request could not reach a
  different app, and resolving it could only cost the working session. Measured live with a session
  attached, all three shapes the panel sends — address only, pid only, bundle id only — now answer
  from that session in 0 ms; before, each disposed it and failed with `the device  () is not one lldb
  can attach to right now`.
- The same live run shows the bound working and saying so: 93 of 96 views read before the 6-second
  budget ran out, `detailsCapped: true`, the remaining three on demand.

## 0.6.2

### Fixed

- **Every attribute and layout read failed with `the device  () is not one lldb can attach to right
  now. lldb can attach to: chuck的iPhone (…)` — while the tree beside it had just been read from that
  very session.** The inspector's reads carry a view address and nothing else, and the host resolved
  that into a target by falling back to the workspace's runs. With no run to fall back to it built an
  *empty* device target, which matched no live session: `lldbEnsureAttached` therefore disposed the
  working attach and tried to attach to a nameless device. `op=view` was unaffected because the panel
  sends it a destination and a bundle id, which is why the tree worked and both panes under it did
  not. Reproduced through the plugin's own route on a simulator before it was touched: `attributes`
  1515 ms and `constraints` 911 ms, both `ok: false`; `node` fine because it formats what is already
  in hand. A request that names no app at all is now answered by the session that is attached, and
  says `nothing is attached, and this read named no app: press View Hierarchy, or pick one with Apps`
  when there is none. The panel sends the target it knows on every inspector read, so a read with
  nothing attached still attaches to the right app.
- **The panes were empty because the data behind them was fetched per click.** See below: the tree
  read now brings them.
- **Maximised, the drawer changed its margins and nothing else.** `.xcb-lldb` is a 52%-tall strip, and
  `⤢` only overrode that height with `100%` of a parent that is itself a flex column of other
  sections, so the tree, the panes and the console stayed in the same strip with less room around
  them. Maximised it now grows into the panel (`flex: 1 1 auto`), which is what the button says.

### Changed

- **One stop reads the tree, every view's attributes and every view's layout — and a click costs
  nothing.** Lookin's shape, and the measurement is what makes it affordable: an attach costs 4.2 s to
  a simulator (15–23 s to a phone) while one `_ivarDescription` in a process that is already stopped
  costs about 20 ms and one layout report about 10 ms — 80 dumps added 1.6 s, 80 layout reports 0.9 s,
  against a 5.4 s attach. 96 views of the test app come back fully read (`detailsAttributes 96`,
  `detailsLayouts 96`) in 6.0 s of stopped time, as a 2.9 MB payload; the model's own tree read asks
  for none of it and is unchanged. The pass is bounded twice over, because a real app has thousands of
  views and a stopped app is a frozen one: 400 views and 6 s, with `已缓存 N 个视图` in the tree's
  stats and `（部分）` when the bounds stopped it. A view the pass did not reach is read on demand when
  it is opened, and `刷新` re-reads the picked view.
- The layout report is kept per address like the attribute lists, instead of a single slot cleared on
  every selection: clicking back and forth between two views no longer re-reads either of them.
- The host's own attribute cache is no longer thrown away by the export that follows a tree read. It
  clears for the tree that just went out of date, and the lists read in the same stop as the new tree
  are put back — a per-view read of a cached view is now 1 ms (`cached: true`) instead of a stop.

### Tests

- The mount suite's "a directory with no Xcode project reports no candidates" borrowed the plugin's own
  tree for the empty case. That tree holds a checked-out Lookin under `docs/` now, so the check passed
  or failed according to what was on disk beside it; it makes its own empty directory.
- New coverage: the panel asks the tree read for the details, a cached view is painted without asking
  the app anything (the ops are asserted to be *absent*), a view the bounds left out is still read when
  it is opened, and an attribute read with nothing attached says so instead of describing a device with
  no name.

## 0.6.1

### Fixed

- **The drawer told the user to press a button it was hiding.** With nothing mounted, the view tree's
  own empty state says "View Hierarchy attaches to the app this project last ran and reads it" — and
  `View Hierarchy` was rendered only while an app was already mounted, so the instruction pointed at a
  button that was not on screen. Seen on a live panel, the head was `Tree · Apps · History · ⤢ · ✕`
  and the tree stayed empty with no way to ask for it from the drawer. That press is what *attaches*,
  so it is offered whenever the drawer is open; when it finds nothing, the host answers with its own
  note ("nothing to attach to: no process name, bundle id or pid") instead of the panel saying
  nothing at all. `Apps` still appears only while nothing is mounted, and `Lookin` only once a tree
  exists. The empty state now names the buttons that are actually there.

## 0.6.0

### Added

- **The LLDB drawer is a workspace now: a Lookin-shaped hierarchy on the left, an inspector on the
  right.** Everything below is LLDB only — no LookinServer, no second process in the app.
  - **属性**: every attribute the app reports, read in one stop with `_ivarDescription`, grouped by
    the class that declares it. Rows that can be written get an editor chosen from the declared type
    — a switch for `BOOL`, a field for a number, a text field for `NSString`, a colour well for
    `UIColor`, four boxes for a `CGRect` — and an edit reports what the app says afterwards, including
    the "the modification seems to have no effect" case where the app's own code writes it back.
  - **布局**: Auto Layout in one expression — translatesAutoresizingMask, ambiguity, intrinsic size,
    hugging and resistance, the view's own constraints, and the constraints on ancestors that mention
    it. An address in a constraint is a button that selects that view.
  - **预览**: the view's rendered image, solo or with its subtree, with zoom and pan.
  - **The chain** from the window down to the picked view sits above the panes, and every link is a
    jump to that ancestor.
  - **⤢ fills the panel** with the debugger and ⤡ gives it back — the same drawer, not a second
    window, so the console and the prompt keep working either way. The panel's own corner drag
    resizes it first if 520 points is not enough.
  - **A double-click focuses a subtree**: the tree becomes that view and its children, with the
    indentation re-based, and 退出聚焦 returns to the whole hierarchy.

### Changed

- **The hierarchy rows are drawn the way Lookin draws them**: 28 pixels high, 14 pixels of
  indentation per level, a 15-pixel icon per class family, the class name with a subtitle beside it
  (a label's text, a stack view's `axis`/`distribution`/`alignment`, a hidden or partly transparent
  view's flag), and the frame on the right. Hidden and transparent views are drawn italic and dimmed
  rather than looking live.
- **The tree is rendered as a window over its rows** instead of all of them at once, which is what
  makes a hierarchy of thousands scrollable and a keystroke in the filter cheap.
- **The filter moved to the foot of the list it filters**, matches are highlighted, the ancestors kept
  to place them are dimmed, the bar counts the matches, and a search that finds nothing says so.
- **The first read of an attribute list is queued behind the selection it belongs to** instead of
  being refused: the drawer runs one LLDB operation at a time, and the attribute pane used to be left
  blank because its read arrived while the selection's own read was still in flight.

### Fixed

- **A constraint expression that the debugger would not compile.** Against a live app, `for (c in
  own)` is rejected — "may not respond to `countByEnumeratingWithState:objects:count:`" — and
  `[c firstItem]` needs its return type cast. The report is indexed and cast throughout now, and it
  was measured against a running app before shipping.
- **A `CGRect` printed the way the runtime prints it** — `{{0, 0}, {200, 20.33}}` — is read through
  its nesting, so rectangles are editable at all; before, every one of them was refused.
- **An underscored ivar is matched to the property KVC can reach.** A real dump says
  `_numberOfLines`, and the whitelist says `numberOfLines`; the two never matched, so a 327-row
  UILabel dump offered no editor at all.
- **A row nested inside a struct is never editable.** `_intrinsicSizeBaselineInfo`'s own `bounds`
  would have been written as the view's `bounds` — a different thing, silently.

## 0.5.3

### Changed

- **The LLDB drawer shows the tree and the log on one page, tree above.**
  - Each section scrolls on its own. The log keeps its tail-following and its ↓ Latest button.
  - A command's answer no longer switches the view away from the tree.
  - The Tree button folds the tree section away and brings it back, and the log takes the room.
  - A new View Hierarchy read opens the tree again.
  - The drawer now takes a fixed 52 % of the panel instead of sizing to its content, so both sections
    have room.

## 0.5.2

### Added

- **↑/↓ in the LLDB prompt walks the command history.**
  - The history holds every command the drawer sent: typed ones, and the ones a picked view's quick
    buttons sent. A typed `$v` appears already expanded, so a recalled command still names its view.
  - ↑ starts at the newest command. ↓ past the newest puts back what was being typed.
  - Typing leaves the walk.
  - The history keeps the last 100 commands; a command repeated back to back is kept once.

## 0.5.1

### Added

- **A picked view is the command bar's object.**
  - A chip above the prompt names the selected view (class and address). Its × deselects it.
  - One-click commands act on the view: `po`, `frame`, `superview`, `subviews`, `controller`, `tree`
    (`recursiveDescription`), `hide` (toggles hidden and redraws), and `flash` (a red border to show
    where it is).
  - Each button sends an ordinary lldb command, shown in the transcript as typed.
  - In a typed command `$v` stands for the view, e.g. `po [$v alpha]`.
  - A Swift class is addressed through `UIView *`.
- **Clicking the picked row again deselects it.** This closes its details and lets the command bar go,
  without a round trip to the host.

### Fixed

- **Two reads in a row no longer wait out a 15 s timeout.**
  - An interrupt sent before lldb had confirmed the previous `continue` fell into the gap and never
    stopped the app. On the simulator, every second quick command in a row timed out.
  - The session now treats the app as running as soon as it sends `continue`. A read that follows
    waits for lldb's `resuming` before it interrupts.
  - Ten quick commands in a row, live on the simulator: each paused the app for 215–304 ms.

## 0.5.0

### Changed

- **The app keeps running under the debugger, and each read or expression takes the shortest stop
  it can.** Measured with the plugin's own session on the iPhone 17 simulator:

  | | before | now |
  |---|---|---|
  | `po` while the app runs | refused, or the app held until Continue | 220–300 ms pause, then running again |
  | View Hierarchy (96 views) | app frozen from the read until Continue | 220–310 ms pause, then running again |
  | `process status`, `breakpoint list` while running | queued behind `continue` | 0–2 ms, no pause |

- **The interpreter runs asynchronously** (`SetAsync(True)` before anything else). In synchronous
  mode `continue` does not return until the app stops again, so every later command waited behind a
  running app. Asynchronous, `process interrupt` stops it in about 110 ms.
- **`pauseFor(work)` is the one way to read a running app.** It interrupts, runs `work`, and
  continues.
  - The quick View Hierarchy reads the tree and the class/screen facts inside one stop.
  - The full Lookin export holds one stop for its whole render.
  - A drawer command that needs a stopped process (`po`, `p`, `expr`, `call`, `v`, `frame`, `bt`,
    `thread backtrace`, `x`, `memory read`, `register`) uses it too. Anything else is sent as it is.
  - An app that was already stopped (a breakpoint, a manual Interrupt) is read as it is and left
    stopped.
- **Reusing an attached session no longer stops the app.** Only the read that needs a stop takes one.
- **The expression engine is warmed inside the attach's own stop.** The first ObjC expression of a
  session parses the runtime's types: cold, it held the app 873–2404 ms; warm, 6–80 ms.

## 0.4.13

### Fixed

- **The state light no longer contradicts the transcript.**
  - A drawer operation (a command, a read, a mount) answers with the session as it was when that
    operation finished.
  - That answer could land after a poll that had already read a newer state line, and paint the light
    back: green over a `Process N resuming` the transcript was already showing.
  - The panel now keeps an operation's session only when it is at least as new as the one it holds,
    judged by the host's line count.
- **A SIGKILL stop shows red, not green.**
  - Measured on 蜜语-Dev: after the app had been held stopped, the system killed it. lldb printed
    `Process N stopped`, then `stop reason = signal SIGKILL`, then `Target 0: (蜜语-Dev) stopped.`
  - Those lines read as a stop that expressions can run in, so the light turned green.
  - It is now reported as gone, with the reason in the light's hover text. The settled stop line that
    follows does not turn it back, and no expression is sent into the dying process.

## 0.4.12

### Fixed

- **View Hierarchy reuses the session that is already attached, instead of attaching again.**
  - A phone has two names, and they never matched:
    - the session keeps the CoreDevice identifier, the one lldb accepts (`B7485956-…`);
    - every later request arrives with the destination's hardware UDID (`00008110-…`).
  - Compared as plain strings, every read threw a working session away and attached from scratch,
    15–23 s on 蜜语-Dev each time.
  - The two names learned when the attach resolved them now count as the same phone.
- **No more stream of `Process N resuming`.**
  - Mounting, every read and an Apps pick each sent `continue` to "make sure" the app runs, even
    when it already did.
  - On a device lldb answers each one with another `resuming` line, or `Process must be launched.`
    while attaching.
  - `resume()` now continues only a stopped process.

## 0.4.11

### Fixed

- **The LLDB drawer no longer shows the same line two or three times.**
  - The cause: the host answered each poll with `lineCount` as the cursor, and `readLines(from)`
    includes line `from`, so every poll returned the newest line again.
  - As a result, `device select`, `device process attach` and `Process N resuming` appeared once per
    poll until the next line arrived.
  - The cursor is now the session's own `summary().next`, one past the last line. A test fails if
    polling ever repeats a line.

## 0.4.10

### Fixed

- **A device attach that was about to succeed is no longer cut off at 30 s.** Measured on 蜜语-Dev
  (iPhone 13, iOS 26.6.2):
  - `device process attach` returns in 1 s.
  - From then on, `process status` answers `Process N is running.` with
    `thread #1, stop reason = signal SIGSTOP`. The kernel has already paused the app while lldb loads
    its images.
  - The real `Process N stopped` / `Target 0: (蜜语-Dev) stopped.` arrives 15–23 s after the attach.
    `process interrupt` answers `Process must be launched.` the whole time. That is lldb's state, not a
    stale one in the plugin.
- **The state is probed from the first second, every 3 s, instead of from the eighth.**
  - Back to back on the same pid: probing from 8 s timed out at 30 s having heard nothing but
    `Process must be launched.`, while probing from the start stopped at 15–23 s.
  - Without those early answers, the stop was not noticed in time.
- **Seeing a SIGSTOPped thread extends the wait to 90 s.**
  - An attach that is visibly finishing gets time to finish.
  - One that shows no such sign still gives up at 30 s.

## 0.4.9

### Changed

- **View Hierarchy stops the app for as short a time as it can.**
  - The app is now held for exactly two expressions: the tree, and one batched question for the class
    chains and the screen size. It runs again before the Lookin file is built, converted and saved.
  - Before, it stayed stopped through up to 33 more round trips (one per class, three for the
    screen), and then through the file writing.
  - Classes already known from an earlier read are not asked again, so a second read of the same
    screen asks for the screen size alone.
  - If the batched expression is not understood, the read falls back to the per-class questions.
  - Measured against a live app on a simulator (10 classes plus the screen): 0.06–0.20 s batched,
    against 0.38 s one by one. A physical device, where each round trip costs more, gains more.
  - An empty tree also lets the app go at once.
  - The result reports `stoppedMs`, how long the app was held.

## 0.4.8

### Changed

- **Opening the LLDB drawer after a Build & Run mounts the launched app at once.** Before, the attach
  (the slow part, and the part that fails) only happened behind the first View Hierarchy, against a
  pid that could be gone by then.
  - The app is left running.
  - This happens once per launch. A mount that failed says why in the drawer and is not retried in a
    loop.

### Fixed

- **The pid is looked up on the device before every attach**, instead of being trusted from the run
  or the Apps list.
  - Such a pid goes stale as soon as the app restarts. lldb attaching to a pid that is gone answers
    only `Process must be launched.` (measured: 704 asked for while 754 was running).
  - A retry happens only when the device names a different pid, and uses a fresh lldb: the failed
    one is left `exited` and refuses every command.

## 0.4.7

### Added

- **The run log (build output and app log) has the same right-click menu as the LLDB transcript:
  Select All, Copy, Clear.**
  - Clear there is the toolbar's Clear. It drops the lines and moves the baseline, so neither the next
    poll nor a filter brings them back.
  - Both logs now share one menu, a fixed layer at the pointer that flips at the window's edge, so
    they cannot drift apart.

## 0.4.6

### Fixed

- **The LLDB transcript's right-click menu is no longer cut off when the log is short.**
  - It was positioned inside the drawer, and both the transcript (`overflow:auto`) and the panel
    (`overflow:hidden`) clipped it.
  - It is now a fixed layer at the pointer, above everything else.
  - Near the window's edge it opens toward the room there is, like a native menu.

## 0.4.5

### Added

- **Right-click menu on the LLDB transcript: Select All, Copy, Clear.**
  - The browser's own menu cannot take an extra entry, so the panel draws one.
  - Copy takes the selection, or the whole transcript when nothing is selected.
  - Clear empties the transcript in the panel. Its read cursor is not rewound, so what LLDB says next
    still arrives and the cleared lines do not come back.
  - The menu closes on a choice, on a click elsewhere, or on Esc.

## 0.4.4

### Fixed

- **Lookin cannot be pressed while the debugger is attaching** (the blinking yellow light).
  - Both exports read the tree, which needs the app stopped, and an attach in flight is exactly what
    has not delivered that stop yet. Clicking then only queued a second attach behind the first.
  - The button is now disabled while attaching, and while another drawer operation holds the debugger
    (the same rule View Hierarchy follows). Its title says what it is waiting for.
  - It becomes usable again as soon as the light turns green.

## 0.4.3

### Changed

- **The debugger's own state probes no longer print in the LLDB transcript.**
  - While an attach waits for the app to stop, the session asks LLDB on its own (`process interrupt`
    every 3 s, `process status` every 4 s). Each probe and its answer went into the transcript, so a
    failed attach filled it with `error: Process must be launched.` and buried what the user was
    typing.
  - Those probes are now quiet. Their lines still set the session state, and are still read when
    judging whether the attach failed, but the transcript no longer shows them. The user's own
    commands are unaffected.
- **A state light in the drawer head** is where that state shows now:
  - green: stopped, so expressions and View Hierarchy can run;
  - yellow: running;
  - yellow, blinking: attaching;
  - red: the process is gone for the debugger, or the debugger ended;
  - grey: no session.
  - Hovering it says the state in words.

## 0.4.2

### Fixed

- **The LLDB transcript's `↓ Latest` button floats over the lines, like the build log's.**
  - On the log tab the drawer body was the scroller. The transcript therefore grew to its content's
    height and never scrolled itself, so its scroll handler never ran, following was never switched
    off, and the button never appeared. Had it appeared, it sat inside the scrolled content and would
    have scrolled away with the lines.
  - On the log tab the body now holds the transcript to the visible height. The transcript scrolls
    itself, and the button is a sibling of it in a positioned wrapper: the same pill as the build log's
    (blur, fade, `↓ N new`), tucked into the corner.

## 0.4.1

### Changed

- **The LLDB transcript behaves like the build log.**
  - It follows its tail only while the reader is at the bottom. Scrolling up to read leaves the view
    where it is, instead of snapping back to the end on every new line.
  - A `↓ N new` / `↓ Latest` button brings it back and resumes following.
  - Returning to the log tab re-arms following.
  - Lines get the build log's number gutter and colours by kind: the echoed `(lldb)` command, `error:`
    lines, warnings, and process state changes (`Process N stopped / resuming / exited`).

## 0.4.0

### Added

- **Lookin offers a quick and a full export.** `View Hierarchy` now writes the tree alone, which is fast
  and stops the app only to read it. `Lookin` opens a choice:
  - **Quick** opens that file.
  - **Full** renders every view's own images in the background, in batches of 40. The app is stopped
    only while a batch renders, so the phone stays usable between batches. Progress is shown as stage,
    views rendered and percent, and stays in the drawer when the popup is closed. When everything is
    pulled, the file opens in Lookin by itself. `Cancel` stops after the batch in hand, releases the
    app and writes nothing.
- **History of the view trees read.** Exports are kept in `~/Library/Caches/dsh-xcodebuild/lookin/` with
  a metadata file beside each, so `History` can list them (kind, app, time, views, images, size) and
  open or delete each one. Only the newest three are kept, so disk use stays bounded. A delete accepts
  only names this cache writes, so it cannot step outside the directory.

### Changed

- `View Hierarchy` no longer renders images on every read. Rendering was most of a read's time, and
  most reads only want the structure.

## 0.3.29

### Fixed

- **The debugger drawer sits on the bottom edge even when the log above it is empty.** The empty log is
  its own element, `.xcb-empty`, and it had no `flex:1` — it was only as tall as its text, so the drawer
  below it drifted up and the panel's leftover height collected *under* the drawer. The empty state now
  takes the height the log would have taken, so the drawer is pinned to the bottom edge whether or not
  anything has been logged.

## 0.3.28

### Added

- **Closing the debugger drawer releases the debugger.** A session left attached holds the device and
  leaves the app stopped — the state that makes the next attach answer `already being debugged` — and a
  closed panel is not using it, so every way of closing the drawer now goes through one place that
  disposes the session (which detaches before it quits, so the app keeps running) and clears the
  panel's own picture of it. The host's `dispose` is idempotent, so a session this panel never knew
  about — one the model opened — is released as well. `Stop` already did this; closing now does too, so
  "I am done looking" and "I am done running" leave the device in the same state.

## 0.3.27

### Fixed

- **The app-log read no longer freezes the debugger.** Both went through `runLldb`, which takes one
  `busy` lock for the whole drawer: every 15 s the log read held it, and every button in the drawer is
  disabled while it does — up to half a minute when the fallback copies a log file over CoreDevice — so
  presses meant for the debugger were swallowed and the environment felt intermittent. Reading a log
  never touches lldb, so it now has its own lock (`appLogBusy`, which also refuses to start a second
  read) and its own message area: the log panel's error line carries the log's notes, the drawer's
  carries the debugger's. A click meant for `View Hierarchy`, `Interrupt` or `Continue` can no longer
  land while a log read is in flight.

## 0.3.26

### Added

- **The device list says how each phone is connected: `<name> (usb)` or `<name> (wifi)`.** A phone on
  Wi-Fi and a phone on a cable were the same row, and the difference decides what works — the classic
  channel (the live log reader, `ios-deploy`) needs the cable, while attaching and the view tree ride
  CoreDevice either way. `idevice_id -l` is the usbmuxd view of what is plugged in, measured empty with
  the phone on Wi-Fi and listing its udid the moment the cable went in, so it is the answer to "plugged
  in?" and nothing else has to be asked. A device no source could reach keeps its bare name instead of
  being labelled with a guess, and a row that already says how it is connected is left alone.

## 0.3.25

### Added

- **The app's log now arrives over CoreDevice, so a phone with no cable still has logs.** `idevicesyslog`
  speaks the classic USB channel, and a phone paired for Wi-Fi is absent from it (`idevice_id -l` empty
  while `devicectl list devices` reports it available) — reporting that was not a fix. CoreDevice has no
  live log stream and does not need one: the app writes its own log, and `devicectl device copy from`
  takes it out of the app's data container over the same tunnel that attaching uses. Measured on
  蜜语-Dev with no cable: the container listed `log_2026-10-08-10-19-16.683.log` (103 KB) and the copy
  came back with its last 300 lines, classified for the panel's level buttons like any other log. The
  bundle id is taken from the build the panel remembers, and looked up in the installed apps when it is
  not known. The refresh interval is 15 s rather than 5 because one of these reads takes tens of seconds.

## 0.3.24

### Fixed

- **`idevicesyslog`'s complaints were printed as if the app had logged them.** `Device with udid
  <udid> not found!` and `Could not start logger for udid <udid>` appeared in the log panel as app
  output. They are the reader failing to start, not the app talking: the app log needs the classic USB
  channel, and a phone reachable over CoreDevice alone (paired for Wi-Fi, no cable) is not on it —
  measured with `idevice_id -l` empty and `system_profiler SPUSBDataType` showing no iPhone while
  `devicectl list devices` reported the phone as available. That is now one sentence naming the channel
  and the fix, and the panel says it instead of showing lines the app never produced. Attaching and the
  view tree never needed this channel.

## 0.3.23

### Changed

- **The console hugs its bottom, and follows its own tail.** The debugger drawer keeps no bottom
  margin, its log area takes the height that is left and scrolls, and every new line scrolls it to the
  newest one — a terminal that does not follow its tail makes the reader scroll to find out what just
  happened.
- **An attached app's log arrives readable.** The device's line is
  `Sep 30 19:28:57 蜜语-Dev(libxpc.dylib)[751] <Notice>: activating connection: ...`: the process name is
  what the reader filtered BY, the library is a subsystem, and the level is already the line's kind, so
  the panel's colour says it. What is kept is `19:28:57 activating connection: ...`.

### Fixed

- **`Stop` ends the debugger as well as the work.** A session left attached holds the device and leaves
  the app stopped — the state nobody asked for, and the one that makes the next attach answer `already
  being debugged`. `Stop` now disposes the session (which detaches before quitting, so the app runs on)
  and only then stops the run, so it works even when there was no run to stop.

## 0.3.22

### Fixed

- **A refused attach now names WHO is holding the app.** "Another debugger already owns it" is half an
  answer, and the half it withholds is a fact this Mac holds: the plugin now reads `ps` and names the
  owner of the offending debugger — `Xcode is holding an app on this Mac right now (lldb pid 42159)` —
  and says the remedy with that name in it (`stop Xcode's debug session (⌘.), then attach again`).
  Xcode's debugger is a path, not a name, so the parent process is what identifies it
  (`/Applications/Xcode.app/Contents/Developer/usr/bin/lldb` → Xcode). Only this plugin's own tree is
  excluded; nothing belonging to anyone else is ever touched, because the point is to say the name,
  not to take the session.

## 0.3.21

### Fixed

- **A view read refused by the device now says which session is holding the app.** The device's answer
  is `Process <pid> exited with status = -1 (0xffffffff) tried to attach to process already being
  debugged`, and on iOS exactly one debugger can own a process, so this is not something to retry
  around: the other session must let go. Measured while diagnosing a stuck read, `ps -o pid,ppid,command`
  showed `/Applications/Xcode.app/Contents/Developer/usr/bin/lldb` parented by Xcode — Xcode was holding
  蜜语-Dev. The note now names Xcode and the one action that clears it (⌘. leaves the app running, so
  nothing has to be rebuilt or relaunched), instead of reporting an attach that never settled.

## 0.3.20

### Fixed

- **The selected app's log was put in the wrong panel.** It was drawn inside the debugger drawer, as a
  second log view of its own — which split one app's output across two places and hid it from the log
  panel's filtering, searching and following. It now goes into the log panel, which is the panel that
  already speaks this format: its four level buttons ARE a device log's four levels, and the host
  classifies each line with `lib/syslog.js` (`verbose`/`info`/`warning`/`error`, `plain` for anything
  else) exactly as the launch path does. An empty window and a missing reader are also told apart now:
  a failed read says so in the panel instead of looking like a quiet app.

## 0.3.19

### Fixed

- **The app log came back empty while the device had answered.** `tailLog` returns its lines JOINED
  into one capped string, because the tool that reads it prints it; the new app-log route handed that
  string to the panel, which reads lines, so it saw none — a window that had really captured 31 lines
  of 蜜语-Dev showed `nothing said in this window`. The route now splits it back into lines (the cap
  still applied), and the panel accepts a joined block as well as an array, because answering "no
  lines" to a log with content is worse than answering nothing. The window is 6 s by default, which is
  what a quiet app needs to say something.

## 0.3.18

### Added

- **A second press of `View Hierarchy` stops the read.** A view read is a device attach driving a
  debugger and can take half a minute; a read that cannot be called off is a panel that looks hung.
  While it is reading, the button says so and a press ends it: the debugger is released (`dispose`,
  which detaches before it quits, so the app is left running and the device is free for the next try)
  rather than the spinner merely being hidden. The answer already on its way is dropped by an attempt
  counter, so a cancelled read cannot repaint the panel with a tree nobody asked for any more. The
  button is disabled while ANOTHER action runs, but never while its own does — the click that stops it
  has to reach the button.

## 0.3.17

### Added

- **Choosing an app in the `Apps` panel also hooks its log.** The question that follows "which app is
  it?" is "what is it saying?", so the selection now opens the `Log` tab on that app's own log instead
  of leaving it to be asked for separately. The filter is the process name the running-app list already
  gives, so no bundle id has to be resolved first; each read is a bounded window off the device
  (`idevicesyslog -u <udid> -p <name>`), and the panel asks again every few seconds while the log is on
  screen — "live" is the panel reading again, not a reader left running on the phone, which would
  outlive the panel and hold the device open.

## 0.3.16

### Changed

- **The running-app list is a panel of its own, not a row of buttons.** A phone runs a few hundred
  processes and `Apps` returns the app ones, which is still a list to read and choose from: it now
  opens as a centred panel with one row per app — name on the left, pid on the right, the full bundle
  path on hover — the current choice marked, `Close` in its corner and a click on the backdrop
  dismissing it. Picking a row attaches to that app and closes the panel.

## 0.3.15

### Added

- **An `Apps` button lists the apps running on the device, and a pick is what gets attached to.** Which
  app is it? The device knows every process it runs, so that question no longer needs a build: the list
  gives each app process a pid, and the pid travels with the read. It is narrowed to app processes,
  because a phone runs a few hundred system ones and the app would have to be read past to be found —
  measured on 蜜语-Dev: 265 processes, one of them the app.

### Changed

- **A build IS a choice.** The app a successful run produced becomes the attach target by itself — name
  and pid — so `View Hierarchy` reads the app you just built without being told, and a process picked
  from the `Apps` list gives way to it. The target is remembered per workspace, so a reload or a DSH
  restart does not send you back to the list.

## 0.3.14

### Fixed

- **A running app can be read without building it again.** `View Hierarchy` sent only `continue`, so
  the host fell back to the last run for its destination and app bundle; after a restart, or in any
  workspace that had not been built in that session, there was nothing to attach to and the only way
  forward was another build or a relaunch. Attaching needs exactly two things — the device and the app
  bundle, whose file name is the process name — and the panel already knows both. They are now sent
  with the request and remembered per workspace, so `Attach to Process` on the app that is already
  running is the normal path: no build, no relaunch, no stopping the app first (it is stopped by the
  debugger asking, as in 0.3.13).

## 0.3.13

### Fixed

- **The session never asked the app to stop, so attaching to a running app waited forever.** Attaching
  to an app that is already running does not stop it — the debugger has to ask, which is what Xcode
  does. Worse, while the process runs, `process status` is QUEUED behind it and never answered:
  measured on 蜜语-Dev through this very session, both commands completed and then not one line came
  back for 30 s. The stop is now asked for with `process interrupt` (the one command LLDB answers
  while the inferior runs) and re-asked every few seconds until it arrives.
- **A session that goes away detaches before its debugger dies.** Quitting while attached leaves the
  phone believing a debugger still holds the process, and the measured cost is the next attach
  answering `tried to attach to process already being debugged`, after which even
  `devicectl device process launch --terminate-existing` stopped returning and the app could no longer
  be relaunched. That is the "always hangs" this plugin kept being blamed for, and part of it was this
  plugin's own exit path.
- **A state LLDB has already reported is no longer overwritten.** `running` was being replaced by
  `attaching` on the way into the wait, which hid the one state that says the attach WORKED.

## 0.3.12

### Changed

- **A silent attach is waited on for 30 s, not 90.** A refusal never answers at all, so waiting
  longer cannot turn it into a success, and 90 s of nothing is indistinguishable from a wedged
  channel while costing the user a minute and a half per try. `devicectl device process launch` is
  bounded at 30 s too, and says when it was the launch itself that never returned — launching is the
  device's control channel, one step before any debugger, and it was measured running past 84 s with
  no answer while `devicectl device info details` answered in 2 s in the same minute.
- **The silent failure names both real causes and the one test that separates them**, instead of
  asserting one. This note has now claimed an anti-debugging guard and then denied one for the same
  app; an app that refuses debuggers and a device with a wedged debug channel look identical from
  here. It now says to attach the same app from Xcode: if Xcode attaches, the app is turning
  debuggers away; if Xcode cannot either, the device's channel is wedged. On 蜜语-Dev the static
  evidence pointed at the first: `Error: sysctl, take 1|2` and the Cydia and MobileSubstrate paths
  in `Enshi/SDK/UMessage_Sdk_1.5.0a/libUMessage_Sdk_1.5.0a.a`, whose `+[UMessageProtocolData
  isDeviceJailBreak]` does the sysctl P_TRACED check. That reading was wrong as well, and this time
  it was settled by the object file rather than by reasoning: `UMProtocolData.o` references no
  `exit`, `kill`, `abort`, `raise` or `ptrace`, so the check detects and reports a debugger and
  cannot end the process — and a detector that cannot kill the app cannot make an attach hang
  silently. No `ptrace` import and no inline `svc #0x80` exist anywhere in the app either, so this
  build carries no blocking guard at all, and the silent attach is not an app-side refusal. What the
  same measurements DO show is the device's own control channel: `devicectl device process launch`
  ran past 84 s with no answer while `devicectl device info details` answered in 2 s in the same
  minute, and the same launch had returned in about 2 s earlier in the session. A guard is no longer
  offered as the likely cause.

## 0.3.11

### Fixed

- **0.3.9 matched the phone against the app's name, so every device read failed with
  "蜜语-Dev is not a device lldb can attach to".** Its fallback compared lldb's device names with
  the target's `name`, which is the process name, not the phone's. The hardware udid is now bridged
  to lldb's identifier through `devicectl list devices`, which reports both names of each phone
  (`hardwareProperties.udid` and `identifier`); the phone's own name is only a fallback, and the app's
  name is never used for it.

## 0.3.10

### Fixed

- **An attach error that arrived late was never read, so a 3-second answer became a 90-second
  "silence".** `device process attach -p` returns at once and its outcome is printed afterwards,
  asynchronously — after the command's own output slice has closed. The session judged "LLDB said
  nothing" from those slices alone, so it never saw the answer. Measured by hand on 蜜语-Dev with
  the same phone: lldb answered within 3 s — `error: attach failed: no such process` (debugserver
  `E96`). The attach now watches everything LLDB prints from the moment it begins, fails the moment
  an attach error arrives, quotes LLDB's words, and hands back what it printed. A probe's "not yet"
  error does not cut a slow attach short.
- **The anti-debugging-guard diagnosis is gone, because it was wrong.** It was reached from that
  false silence. 蜜语-Dev imports no `ptrace`, is signed `get-task-allow = true` with a Team
  Provisioning profile, and the phone reported Developer Mode enabled, DDI services available,
  paired and tunnel connected. The note now reports what LLDB said; for `no such process` it says
  the refusal comes from the phone's debugserver and offers the relaunch (`mode=launch`, the drawer's
  `Take over`), and real silence is reported as silence, with no cause invented.
- **The failure path threw.** It read `ready.cleared` inside the function that creates `ready`,
  which is a ReferenceError the moment an attach failed. It uses its own `cleared` now.
- **Every failed attach ends its own debugger**, not only a silent one, so no path leaves the app
  stopped or the device held.

## 0.3.9

### Fixed

- **The device was named to lldb in a way lldb does not accept, so every physical-device read hung
  and no tree ever appeared.** A phone has two names: `xcodebuild -showdestinations`, `xcdevice` and
  `devicectl` call it by hardware UDID (`00008110-000078242EBB801E`), while lldb's `device list` and
  `device select` know it only by its CoreDevice identifier (`B7485956-FD06-57E9-ACFD-D6D1E41EF111`).
  Handing lldb the first is the worst kind of failure, because it is silent: lldb does not report an
  unknown device, it selects nothing, and the `process attach` that follows waits forever. Measured
  on the same phone, same session: `device select` on the name lldb knows returned in **4 s**; the
  hardware UDID produced no answer in 90 s, every time.

  Before attaching to a device, the target is now resolved against lldb's own `device list` — by
  identifier, then by name — and used in the form lldb accepts. A device lldb does not have fails
  immediately, naming what lldb *can* attach to, instead of freezing the app and then reporting a
  timeout.

## 0.3.8

### Fixed

- The two commands the cleanup uses are registered in the dependency list (`ps`, `pgrep`, both
  `ships with macOS`), so the doctor keeps telling the truth about what the plugin runs.
- The note now names what was cleared: the sentence about a leftover debugger reaching the user was
  composed but never attached to the failure, so a device that had just been freed looked like an
  unexplained one.

## 0.3.7

### Fixed

- **A debugger this plugin left behind is cleared before a new attach.** A failed attach does not
  always take its processes with it, and the one that is easy to miss is the CoreDevice helper lldb
  causes to launch (`.../CoreDevice.framework/.../bin/device`), which is what owns the channel to the
  phone. Both keep the device busy, so the next attempt dies at the first step —
  `device select <udid>: no answer within 30000 ms` — a message that names no cause, while the cause
  is a process this plugin started minutes earlier. Measured on 蜜语-Dev: an `lldb` 2m57s old and its
  helper 3m17s old, still holding the device, after which nothing could attach.

  Only processes inside this plugin's own process tree are candidates, because Xcode and `devicectl`
  run the same two programs and their sessions are not ours to end (and `pid 1`, the ancestor of
  everything, is refused outright). The note now also says what was ended.

- **The "the run still holds it" half of that message is only said when it is true.** `ios-deploy`
  is checked for, rather than trusted from the run record: a record can outlive the console session
  it describes, and blaming a session that is not there sends the user to stop a run that already
  ended. A device that does not answer the first command is now described as busy or locked.

## 0.3.6

### Changed

- **A read lets the app run again afterwards.** A dump stops the app — it has to, the layers are only
  readable in that state — but a frozen app is a side effect of debugging rather than something
  anyone asked for, and reading the tree is usually the only reason it was stopped. The app is now
  resumed the moment the tree is in hand, and the result carries `continued` saying whether it is
  running again. Best effort on purpose: a debugger that has already gone cannot be told to continue,
  and that must not turn a good tree into a failed read. `continue: false` keeps the app stopped for
  a caller that wants to poke at it, and the drawer's `Interrupt` does the same by hand at any time.

## 0.3.5

### Fixed

- **A read that failed no longer leaves the app frozen.** A dump stops the app so its layers can be
  read — that part is unavoidable, and Xcode's own view debugger does the same — so a read that
  hangs or produces nothing used to leave a phone whose app could not be touched at all, until an
  `lldb` process was killed by hand on the Mac. The failure path now releases it: interrupt first
  (the expression can be hung, because a real app's tree is slow and a device connection can stall),
  then a clean detach if the debugger still answers, and `dispose` otherwise, which ends the child
  and takes the stop with it. The note says the app is running again.

  A read that SUCCEEDS still leaves the app stopped on purpose, because that is the state the
  drawer's `Interrupt`, `Continue` and command box exist for — `Continue` is what lets it go.

## 0.3.4

### Fixed

- **The plugin now picks its debugger instead of trusting `xcrun`.** It ran `xcrun lldb` and nothing
  else, and `xcrun` follows `xcode-select`: with the Command Line Tools selected, the lldb it finds
  has no iOS device support at all — it starts, cannot do the one thing it was asked for, and exits,
  which reads as `lldb exited (status dead)` while the good debugger inside Xcode.app sits untouched
  on the same disk. Candidates are now listed — Xcode's own lldb first, `xcrun lldb` after it, the
  Command Line Tools' lldb last and labelled *simulators only* — and each is TRIED
  (`lldb --version`, short timeout) so that present and working are not confused. The first that
  answers is used; the ones that failed are kept so a failure can name what was tried. With only the
  Command Line Tools installed, a device read says so instead of pretending.

## 0.3.3

### Fixed

- **A dead lldb session was reused, which locked the whole LLDB route.** After a failed attach the
  session object stays behind in state `dead`, and `lldbEnsureAttached` accepted it: `attach`
  answered `ok: true, reused: true` while its own summary said `lldb exited (status dead)`, and every
  operation after that answered *"the lldb session is dead"* until the plugin was restarted. A dead
  or exited session is now disposed and replaced instead of reused.
- **A debugger that attached and then went silent was left holding the device.** That is what makes
  the next attempt hang in exactly the same way. Measured on 蜜语-Dev: two stuck `lldb` processes
  (one of them an orphan over an hour old, whose parent had died), after which every attach stayed
  silent for 90 s — while the build itself was perfectly debuggable (`get-task-allow = true`, a
  Debug build). A silent failure now ends its own child before reporting, and the note says the
  device has been released and a retry will work, instead of leaving the user to guess.

  This also corrects a wrong diagnosis: the anti-debugging-guard explanation was reached for an app
  that has no such guard. The guard case is still recognised (see 0.3.2) — it is just not the first
  thing to assume when a build is debuggable and a previous debugger never let go.

## 0.3.2

### Fixed

- **A debugger that cannot attach is no longer offered a takeover that cannot work.** An app that
  refuses debuggers — `ptrace(PT_DENY_ATTACH)`, or a check of its own — cannot be attached to, and
  `mode=launch` cannot help either, because the guard turns away the debugger that launches it just
  as firmly. The failure note used to say exactly that and then suggest taking the app over in the
  same breath, with a **Take over** button beside it, which sends the user into the same refusal
  again. Measured on 蜜语-Dev: 90 s of attaching and not one line back.

  The two failures now have separate diagnoses, in `lib/attach-failure.js` where they are tested:
  the console-session case keeps both remedies (*stop the run*, *take the app over*), and the
  refusal case drops takeover entirely and points at the routes that need no debugger — a build
  without the guard, or reading the tree from inside the app (LookinServer, or a debug-only hook
  that logs `recursiveDescription`). The drawer offers no **Take over** button for a refusal, and
  the app, not the plugin, is named as the reason.

## 0.3.1

### Fixed

- **A workspace stopped restoring the device you chose.** Two separate causes, both of which
  replaced an explicit choice with a guess, and both now have tests — the host's `preferred` branch
  had none at all, which is how the first one survived.

  1. `pickDefaultDestination` refused to honour a remembered destination whose record said
     `available: false`. A **shut-down simulator** is exactly that, and Xcode starts one on demand —
     so the panel forgot the simulator the moment it was shut down and fell back to the
     recommendation. Reachability is now asked of the source rather than of the choice: an
     unavailable simulator is still a destination, an unreachable phone still falls through.
  2. The panel stores the last destination LIST as well, so a return visit can paint before
     `-showdestinations` answers. That cache carries the recommendation of the day, and painting
     from it overwrote `state.destination` with that guess — which then travelled to the host as
     `preferred`. On every return visit the host was therefore told to prefer the guess over the
     workspace's own choice. The remembered choice now wins whenever it is still in the cached
     list; only a choice that is gone falls through to the recommendation, as before.

## 0.3.0

### Added

- **A detail pane in the drawer: Lookin's view of one node, without Lookin.** Clicking a view in the
  tree asks the host about that one view and opens a pane beside it — the control's own `Solo` image
  and its `Group` image, its frame and bounds, its background colour as a swatch, its layer class and
  its inheritance chain. `xcode_lldb` gained a `node` op for it: the images come out of the last
  read's renders held in memory (bounded at 12 MB) and are handed over as data URLs, one view per
  click, because the tree is text and a screenful of renders is not. The rows are built by the host
  (`lib/view-details.js`), which is where `recursiveDescription`'s object descriptions — a colour
  printed either as components or as a dynamic colour's *name*, a layer as another object — are
  parsed, so they are covered by tests rather than by eye.
- **The Lookin action appears only where Lookin.app does.** `/Applications/Lookin.app` and
  `~/Applications/Lookin.app` are checked directly, with `mdfind -name Lookin.app` as the fallback
  for an install somewhere unusual, and the answer travels with every read and every state poll.
  With the app the drawer offers `Lookin`; without it the same slot offers `Reveal` — the `.lookin`
  file in Finder — because a button that says Lookin and quietly opens Finder is a lie. The file is
  written either way: it is a useful artifact on its own, and a machine without Lookin is exactly
  where opening it elsewhere starts.

- **The view tree the debugger reads is now a `.lookin` file Lookin.app opens.** `xcode_lldb`'s
  `view-hierarchy` writes `/tmp/dsh-xcodebuild/lookin-<when>.lookin` as it reads, returns its path,
  and a new `lookin` action opens it; the drawer grows a `Lookin` button that appears once there is a
  tree to open. This is for the app that only a debugger can reach — no `LookinServer` in it, or none
  that can be added — which now gets Lookin's tree view instead of a text dump. Ten files are kept.

  The format was not guessed at, and three separate checks were needed before Lookin's classes would
  decode the file — each of which a well-formed-looking file passes while showing an empty tree:

  1. **Keys.** `LookinHierarchyInfo` and `LookinAppInfo` archive under the numeric keys `"1"`..`"8"`
     rather than their property names; every other class uses its property names. Written the wrong
     way round, the file decodes to the right class and `serverVersion` with a null payload.
  2. **Value types.** `alpha`, `screenWidth`, `screenHeight` and `screenScale` are read with
     `decodeDoubleForKey:`, so an integer-valued double must be a plist `<real>`.
     NSKeyedUnarchiver's answer to `<integer>1</integer>` is "value for key (alpha) is not a 64-bit
     float", and it then abandons the entire object: the node keeps its structure and loses every
     field.
  3. **Frame space.** Frames are the superview-relative numbers LLDB prints, not window coordinates:
     LookinServer stores `layer.frame` and converts to the window only to sanity-check it, and a real
     capture holds a view at `x = 66528` — a scroll view's content coordinate, impossible as a window
     coordinate in a 390-wide window.

  What was checked and found right: `frame`/`bounds` are the **string** `{{12, 55}, {366, 747}}`
  (which is what the real UIKit writes for `encodeCGRect:forKey:` and what the client writes too),
  numbers and booleans stay inline, `oid` is an inline integer, strings and arrays live in the
  archive's object table, and `plutil` keeps `CF$UID` references as UID objects.

  The method is the part worth keeping: load Lookin.app's own `LookinShared.framework` and decode the
  file with the classes that will read it. Its classes now decode the whole tree — every node, its
  class chain, frame, alpha, hidden flag and label text — with no unarchiver error. `layerObject` is
  still left nil, because a text dump names the view's class and says nothing about its layer.

  **The views' own images.** Each node carries the two images Lookin shows, and both are rendered
  *inside* the app, because one screen capture can produce neither: `solo` is the control alone,
  with its sublayers hidden while its layer is drawn — exactly what
  `CALayer+LookinServer.m -lks_soloScreenshotWithLowQuality:` does — and `group` is the control with
  its subtree. A crop of a screenshot was the first attempt and it is the wrong shape of thing: a
  region of a flat image is never the control alone, and for anything scrolled off screen it is not
  even a faithful view of the control.

  Measured on a real tree: the window's solo image is 8.7 KB of mostly transparency against a 66 KB
  group image of the whole screen, and for a `UIStackView` the solo render covers 0.0% of its pixels
  against the group's 92.0%. Across the 33-node tree, 12 of 31 nodes have solo and group that
  differ — the containers — while self-drawing leaves (a status light, a text view) are identical,
  which is what both should be.

  Two dead ends are worth recording, because both looked like they worked:

  1. Naming each file after the view's address needed `(uintptr_t)(__bridge void *)view` through the
     C variadic `snprintf`, and a variadic call from an LLDB expression reads the wrong register:
     all 32 renders were written to `solo-93ccf4258ac9d1ca.png`, one constant garbage address,
     overwriting each other. Files are now named by walk index and the report carries each view's
     `description`, which is how the host matches one to its node.
  2. The expression must reach the debugger as ONE line behind `po` — a multi-line statement
     expression is refused as `'({' is not a valid command` — and every call whose return type LLDB
     says it does not know needs a cast (`UIGraphicsGetCurrentContext`, `-stringValue`,
     `-firstObject`), because one of those failures cascades into "expected identifier" errors
     further down.

  The screen-capture path is still there, and still checked: on a simulator it is `xcrun simctl io
  screenshot`, on hardware `idevicescreenshot`, cropped per view with `sips`. It is now only the
  fallback, for a device with no `devicectl` or a render the app refused. The crop offsets were checked the only way
  that settles it: cropping a view's computed rectangle and comparing it against the same region
  taken out of the capture pixel by pixel — 0 of 115668 pixels differ, while a centre crop of the
  same size differs in 115610. Frames are relative and a capture is absolute, so this is also what
  proves the walk that turns one into the other.

  Either way the images land in the same three shapes the real files use, and each was measured
  rather than assumed: PNG bytes as plist `<data>`; the two `oid -> image` dictionaries as
  `NS.keys`/`NS.objects` **plist arrays** with the oids as bare numbers in the object table
  (NSKeyedUnarchiver reads them back as NSNumber, and refuses an NSArray *object* there — "value for
  key (NS.objects) is not an array"); and one entry per node in each dictionary, since solo and group
  are now genuinely different images.

  Bounded on purpose: the archive writes a buffer referenced from the item, its sibling field and
  both dictionaries exactly once; the fallback's crops below 8 points are skipped and resampled to at
  most 480 pixels, covering at most 200 nodes. A 33-node tree with 31 rendered views makes a 1.0 MB
  file. A capture that fails — a locked device, a missing tool — leaves the tree intact and reports
  itself beside the file.


## 0.2.3

### Fixed

- **An attach that gets nothing back is now named for what it is.** A device attach that is merely
  slow says something eventually; an app that refuses a debugger — `ptrace(PT_DENY_ATTACH)`, or a
  check of its own — says nothing at all, ever. Measured on an iPhone 13 in the same minute: a
  known-good app attached in 8.5 s and answered `po`, while the app in question produced not one line
  in 46 s. The note now says so, and points at the two routes that can still work (a build without
  the guard, or reading the hierarchy without a debugger, as Lookin does), instead of leaving the
  user to guess whether the plugin or the app is at fault.
- **A non-ASCII app name is found in the process list.** devicectl reports the path
  percent-encoded — an app called 蜜语-Dev arrives as
  `.../%E8%9C%9C%E8%AF%AD-Dev.app/%E8%9C%9C%E8%AF%AD-Dev` — so matching the name as the panel prints
  it against the URL as it arrives found nothing, and a running app was reported as not running.
  Names and paths are decoded before they are matched or quoted back.
- **The device attach cap is 90 s** instead of 120 s. The slowest successful attach measured here was
  40.7 s, so 90 s still covers a cold device while a refusal is reported in a minute and a half.

## 0.2.2

### Fixed

- **The debugger finds the app before attaching to it, instead of waiting for it.**
  `device process attach -n <name>` does not mean "attach to the process with this name" — it means
  "wait for a process with this name to appear", and it holds LLDB's command interpreter while it
  waits. Measured on an iPhone 13: a View Hierarchy press for an app that was not running left the
  transcript at `device process attach -n 蜜语-Dev` with no answer at all, not even to the
  `process status` probe sent eight seconds later, because the probe was queued behind it. The
  drawer never filled in, and the session could not be interrupted out of it either. The pid is now
  resolved first from what is actually running — `devicectl device info processes` on hardware,
  `simctl spawn launchctl list` on a simulator — and the attach is by pid, so an app that is not
  running becomes one sentence naming what is missing, in 0.3 s instead of never. A pid taken from a
  run that has since restarted is retried once after re-resolving.
- **Build & Run boots a simulator that is not booted.** `simctl install` on a Shutdown device fails
  with "Unable to lookup in current state: Shutdown", and Xcode boots it for you; `simctl
  bootstatus -b` now runs first, about ten seconds cold and nothing when the device is already up.

## 0.2.1

### Added

- **`Continue`**, in the drawer and as `xcode_lldb action=continue`. Reading a view tree stops the
  app and leaves it stopped, so without this the only way to let it go again was to detach — which
  also ends the session. It appears exactly when the app is being held stopped, which is the state
  a dump leaves behind, and `Interrupt` appears in its place while it runs.

## 0.2.0

### Added

- **A debugger drawer, and the app's view hierarchy as text.** `⌘L` — or the `LLDB` button in the
  panel's status row — opens a strip along the bottom of the panel that is hidden the rest of the
  time. Its `View Hierarchy` button attaches LLDB to the app this workspace last ran, stops it, and
  draws the key window's view tree: class, address, frame, text, hidden flag, and a stack view's
  `axis`/`distribution`/`alignment`, filterable by class or text. A box at the bottom takes any raw
  LLDB command, and the transcript is the same session the model uses.
- **`xcode_lldb`**, a seventh tool: `view-hierarchy`, `command`, `attach`, `interrupt`, `detach`,
  `status`. The session persists between calls — a device attach measured 6-25 s while every question
  after it is immediate — and one session is kept per plugin instance, because two debuggers on one
  app fight over it. A session the model starts opens the drawer, transcript and all.
- **The prompt section and the `xcode-build-loop` skill route to it**, so "why does this screen look
  wrong" reaches the view tree without the user naming a tool.

### Fixed

- **A thread's `stop reason = …` line no longer counts as the process being stopped.** LLDB prints
  one while it still reports `Process N is running`, so trusting it made the session claim it could
  run expressions when every one of them was refused with "the process must be stopped because the
  expression might require allocating memory". Only `Process N stopped` and a settled
  `Target 0: (name) stopped.` mean stopped now. (Measured attaching a second debugger to an app a
  Build & Run session was holding.)
- **An LLDB expression error is noticed wherever it is indented.** LLDB aligns the `error:` line
  under the caret it draws, so matching only column 0 made a compile failure look like an expression
  that evaluated to nothing — which is how an empty view hierarchy was reported for a command that
  never ran.
- **A sentinel from another command no longer appears in a command's output.** The `process status`
  probes sent while an attach settles print their senders later, in the middle of whatever command
  comes next; the first `po` after an attach came back with a foreign `<<<xcb-lldb:4>>>` line ahead
  of its real answer.
- **`mode=launch` starts the app running rather than suspended.** A process stopped before its first
  line has no windows and no Objective-C runtime: with `devicectl --start-stopped` the dump came back
  `error: use of undeclared identifier 'UIApplication'`. The app is now started for real, given time
  to build its UI, and stopped by the attach itself.

## 0.1.3

### Fixed

- **A plugged-in phone is no longer lost when `xcodebuild -showdestinations` omits it.** Measured on
  an iPhone 13 (iOS 26.6.2) under Xcode 26.0.1: the device disappeared from `-showdestinations` while
  `xcrun xcdevice list` still reported it available, `devicectl` still reported its tunnel connected,
  and `xcodebuild -destination id=<udid>` still built — so the panel offered a simulator for a phone
  on the desk. Destination discovery now merges four channels (`-showdestinations`, `xcdevice`,
  `devicectl`, the classic USB channel) by device id, records which sources saw each device, and only
  ever raises reachability: a channel that cannot see a device has no vote.

### Changed

- **The classic channel is no longer filtered to iOS 16 and earlier when listing devices.** That
  version gate belongs to the install path (`needsLegacyChannel` decides the channel per run), not to
  discovery, where it hid any modern device that only lockdown could still see.
- **Reachability leads the destination order**, ahead of "every device before every simulator": paired
  phones that are not connected sort to the end and show as `(not connected)` in the panel, and the
  `recommended` default is never an unreachable device.

## 0.1.2

### Added

- **The model knows when to use the tools.** A short system-prompt section
  (`ctx.systemPrompt.section`) routes Xcode work to the `xcode_*` tools instead of
  raw `xcodebuild`/`simctl`/`devicectl` in the shell, and names the tool for each
  situation. The full procedure is a runtime skill, `xcode-build-loop`
  (`ctx.skills.register`), which the model loads only when an Xcode task comes up.
  Both are optional services, so a profile without them still mounts the tools.
- **The panel follows runs the model starts.** `xcode_run` tags its run with the
  calling session's working directory, so the panel on that project adopts it: the
  log restarts and streams, scheme / configuration / destination follow what is
  building, and the status row says `by agent`. Stop works on it as on any run.

### Fixed

- **An app that dies after launch fails the run** instead of settling green
  (`lib/app-death.js`); the panel shows `app died` with the reason.

## 0.1.1

The first tagged release. `0.1.0` went out with the listing but was never tagged, so
everything below has been on `main` since then and a `github:` install has been picking
it up already — this release marks a point and names what is in it.

### Added

- **The panel docks into the shell's own right sidebar**, for a shell without
  `dsh-better-sidebar` — via `ctx.sidebarRightTabs.register`, the same registry the
  shell's **Files** tab uses. The panel is a tab type there, offered in that sidebar's
  **Guide** and in its add-tab menu, with the chip and the close button drawn by the
  shell. Because each of the two sidebars arrives whenever it arrives, `syncSeats()`
  reads both and gives a seat back when it has to, so the arrival order cannot leave the
  panel docked in two places, or in none.
- **One mark in every seat.** The plugin is recognised by the same four-blade drawing as
  the header control, the icon `dsh-better-sidebar` draws in its tab strip, the shell's
  Guide capsule, the shell's tab chip, and the floating panel's head row. Each drawing
  declares its own gradient, because several seats are on screen at once and `url(#…)`
  would otherwise resolve to whichever identical definition the document happens to hold
  first. `test/client-interaction.test.mjs` compares the drawn path across the seats, so
  "the same mark" is a test result rather than a claim.
- **`xcode_device_log` on an iOS 16 device.** CoreDevice covers iOS 17 and later; a
  device older than that is absent from it, so `xcrun devicectl device copy from` does
  not exist there. Pass `bundleId` and the app's **own** per-launch log
  (`Documents/PPCrashLog/log_<timestamp>.log`) is read out of its sandbox — the file that
  survives a crash and is readable while the device is locked — and `mode: "syslog"`
  gives the live `idevicesyslog` window instead.
- **`xcbeautify`, when it is installed** — the raw output when it is not. The plugin
  ships no formatter and requires none: the build works either way, and only the reading
  of it changes.
- **Filtering and searching, kept apart.** A filter changes which lines exist as far as
  the panel is concerned, and can reach lines the browser no longer holds by asking the
  host. A search changes nothing: it marks the hits inside the lines already on screen.
  `⌘F` opens the bar, `Esc` clears it, `↑`/`↓` walk the filters used before, and a
  `Problems` shortcut joins the severity toggles.
- **Session-file cleanup.** The per-launch console files, the paths they are redirected
  to, and the classic channel's leftovers all accumulate in the temporary directory and
  are cleaned by whoever wrote them — which is nobody. The plugin now prunes its own.
- **Locked-device detection.** A launch onto a locked screen fails without saying why, so
  both channels are asked the question that explains it — is a passcode being demanded
  right now? — and `xcode_doctor` reports the answer.

### Changed

- **The header control is an emblem, not the word `XcBuild`.** A drawn X rather than a
  typed one, so the weight does not follow whatever font the shell has: four tapered
  blades with the crossing left slightly open. A word beside a status dot reads as
  clutter in a row of icon controls, and a small thin X reads as *close*, so the drawing
  is oversized for its tile on purpose. The name survives in the tooltip and the
  accessible label; the run's status rides the corner of the tile.

### Fixed

- **The panel never invents a workspace.** `workspaceFor` answered with `process.cwd()`
  when it had nothing, which made an absent project look like a valid one; it now answers
  nothing, and the panel asks instead of guessing.
- **The session is named from either seat**, the header seat naming it whenever the dock
  cannot — previously the panel could show one session's title while another session's
  log streamed underneath it.

### Tests

3,405 checks — 3,328 across 17 unit suites, plus 77 in the mount suite — up from 2,876
(2,804 + 72) at 0.1.0, with eight suites added. Every suite is a plain `node` script run
by `npm test`; the mount suite is `npm run test:mount`.
