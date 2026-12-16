# XcBuild

An Xcode build and development loop for [DeepSeek Harness](https://github.com/deepseek-ai): build,
test, clean, archive and run an iOS/macOS project, with a live build log you can filter — driven
either by the agent through six tools, or by hand from a panel inside the conversation.

Inspired by the SweetPad VS Code extension. The package and composition row keep the id
`dsh-xcodebuild`; **XcBuild** is the name shown in the UI.

## What it adds

**Seven model-facing tools**

| Tool | Purpose |
| --- | --- |
| `xcode_doctor` | What this machine has and what it lacks, with the install command for each gap, plus the Xcode in use. Run this first when a device will not install or launch. |
| `xcode_project` | Detect a `.xcworkspace` / `.xcodeproj` / `Package.swift`; list schemes, configurations, targets, and any SweetPad defaults in `.vscode/settings.json`. |
| `xcode_destinations` | Every channel that can name a device, merged: `-showdestinations` (simulators, My Mac, the hardware Xcode manages) + `xcdevice` (Xcode's own device layer) + `devicectl` (CoreDevice) + the classic USB channel. Each entry carries a ready-to-use destination string, whether it is reachable, and which sources saw it; `recommended` is never an unreachable device. |
| `xcode_run` | `build` / `test` / `clean` / `archive` / `run`. Streams the full log into a background run and returns the collected compiler errors. `run` installs with `simctl` on a simulator, `devicectl` on a device CoreDevice knows, `ideviceinstaller` + `ios-deploy` on iOS 16 and earlier, and does neither for macOS. |
| `xcode_log` | The run's log: buffered tail, incremental slice by line number, or a regex-filtered view. Safe to call mid-build. |
| `xcode_lldb` | Debug the app this workspace last ran. `view-hierarchy` attaches LLDB to it, stops it, returns the key window's view tree (class, frame, text, hidden, stack-view attributes) **and writes the same tree, with a screenshot cropped per view, as a `.lookin` file Lookin.app opens**; `lookin` opens that file; `command` runs any raw LLDB command (`po`, `bt`, `breakpoint set`, `expression`) in the same session; `attach` / `interrupt` / `detach` / `status` manage that session. On an **iOS 16 or earlier device**, which CoreDevice cannot reach, LLDB attaches through a debugserver port forwarded by **pymobiledevice3** (`pipx install pymobiledevice3`); the canvas draws each control's colours, text and pictures, fetched in the background and cached per process. |
| `xcode_device_log` | The log of a simulator (`simctl spawn`, snapshot or a bounded live window) or of **physical hardware**. On iOS 16 and earlier, pass `bundleId` and the app's **own** per-launch log (`Documents/PPCrashLog/log_<timestamp>.log`) is read out of its sandbox — the file that survives a crash, readable while the device is locked; `mode: "syslog"` gives the live `idevicesyslog` window instead. |

**Model guidance, so the tools are used without being named**

- A short **system-prompt section** (`dsh-xcodebuild`, via `ctx.systemPrompt.section`) is present on
  every step. It tells the model to use the `xcode_*` tools instead of shelling out to `xcodebuild`,
  and which tool answers which situation (build errors, a crash after launch, a missing tool).
- A **runtime skill**, `xcode-build-loop` (via `ctx.skills.register`), holds the full procedure: pick
  project → scheme → destination, run, read errors, fix, rerun, and read the device log. The model
  loads it on demand, so the long text costs nothing until an Xcode task comes up.

Both are optional services (`ctx.inject`), so a profile without them still mounts the tools.

**The panel follows the model, and comes forward for a build.** `xcode_run` tags its run with the
calling session's working directory, so the panel open on that project picks it up within a few
seconds of idle polling: it clears the old log, streams the new one, matches scheme / configuration /
destination to what is actually building, and marks the run `by agent`. Stop works on it like on any
other run.

A build, run, test or archive started by the model also **opens the panel**: the official right
sidebar is asked for this plugin's tab with `sidebarRight.openTab`, and a shell whose column is owned
by better-sidebar — or that has no sidebar at all — gets the floating panel instead, because a step
nobody can see is the one thing this is for. Reads (`xcode_lldb`, `xcode_device_log`, `xcode_log`, and
the rest) never take the screen that way; they are recorded in the panel's **AI strip** instead, which
names the step in the panel's own words (`正在构建 · Enshi · Debug`) with how long ago it was. The
switch beside it, `AI 调用时自动打开`, turns the opening off and is remembered in `localStorage` under
`dsh-xcodebuild:autoOpen` (on by default). The host records each step in `agentSteps`
(`noteAgentStep`), keyed by workspace like the runs, and the panel is shown only its own session's.

**A panel**, in three seats, taking whichever sidebar the shell has:

- **Docked in `dsh-better-sidebar`**, when that plugin is installed — via
  `ctx.betterSidebar.registerTab`, so it appears as a tab in its workbench (right sidebar or bottom
  panel) with a title chip and a close button supplied by the host. The tab is added from
  better-sidebar's own list; there is deliberately **no permanent header button**, because a second
  fixed entry beside the session title would only be clutter once a sidebar can host it.
- **Docked in the shell's own right sidebar**, when better-sidebar is *not* installed — via
  `ctx.sidebarRightTabs.register`, the same tab registry the shell's **Files** tab uses. The panel
  becomes a tab type there, listed in that sidebar's **Guide** (a capsule carrying the title and
  description) and in its add-tab menu; the shell draws the chip and the close button. Same rule: no
  header button, because the sidebar offers the tab itself.
- **Floating** — the fallback for a shell with neither sidebar: the same panel in `shell.overlay`,
  with its own head row and close button, and a header button to open it — that button is the only way
  in when there is no sidebar to add the tab from, so it survives for exactly that case and renders
  nothing otherwise.

**One mark wherever it is docked.** The plugin is recognised by the same four-blade drawing in
every seat: the header button's emblem, the icon better-sidebar draws in its tab strip, the shell's
Guide capsule, the shell's tab chip, and the floating panel's head row. The seats disagree about how
a size is handed over — better-sidebar calls `icon(size)`, the shell's Guide renders `entry.icon` as
a component and passes `{size, className}` — so one component (`Mark`) is the drawing and a one-line
adapter answers the first shape. Each drawing declares its own gradient, because several seats are on
screen at once and `url(#…)` would otherwise resolve to whichever identical definition the document
happens to hold first. `test/client-interaction.test.mjs` compares the drawn path across the seats,
so "the same mark" is a test result rather than a claim.

The two sidebars are alternatives rather than layers: better-sidebar wins when it is there, and the
official right sidebar is the fallback. Because each service arrives whenever it arrives,
`syncSeats()` reads both and gives back a seat it has to, so the arrival order cannot leave the panel
in two places or in none.

Both are reached through `ctx.inject([…], …)` and deliberately **not** through `dsh.client.inject`.
That list is a hard dependency: naming `dsh-better-sidebar` (or the right sidebar's package) there
would stop this plugin's client half from loading for anyone who does not have it, which is the
opposite of having a fallback. All three seats are covered by `test/client-interaction.test.mjs`.

Whichever seat it lands in, the panel gives you: a project picker (below), scheme / destination / configuration selectors with a
`⟳` beside the destination list that re-reads it on demand, Build / Run / Test / Clean / Archive / Stop,
a colour-coded streaming log, and a filter bar.

**A debugger, in a drawer along the bottom.** `⌘L`, or the `LLDB` button in the status row, opens a
strip that is hidden the rest of the time. `View Hierarchy` answers the question a screenshot cannot:
it attaches LLDB to the app this project last ran, stops it, and draws the key window's view tree —
class, address, frame, text, hidden flag, and a stack view's `axis`/`distribution`/`alignment`, which
is usually why a screen looks wrong. The stop is the old way of doing it: the app loads a small helper
the first time it is read (see **Reading an app without stopping it**), and from then on it answers
for itself while it keeps running. A filter narrows it by class, text or address without asking the
host again — the rows that match are highlighted, the ancestors that place them are dimmed, and the
bar says how many matched. The tree folds like Lookin's: a triangle on every row that has children
(`⌥`-click for a whole branch), the arrow keys to walk and fold it, the fold kept by address so a
re-read leaves it as it was, and three modes — smart content-open default, everything open, or only
the outer windows — with a view picked on the canvas opening its own way into view. And a box at the
bottom takes any LLDB command. `添到聊天` — on a view's right-click menu, on the picked view's chip,
on any line of the build log or the LLDB transcript, and beside a build's error count — puts it into
the chat as a reference that says where it came from (`source`), what exactly it points at
(`refers to`), and which tool call reaches it or reads around it, so the model knows precisely what
is meant. The drawer is the *same*
session the model uses, so a session the model starts opens it — transcript and all — and the user
can take the prompt over from there. `⤢` gives the drawer the whole panel (and `⤡` gives it back;
the panel itself is resizable by its corner), and a double-click on a row focuses that view's
subtree.

**The canvas shows the app, with the view frames on it.** Between the tree and the inspector sits
Lookin's preview, built the same way — from LLDB alone. It is the window's own picture, rendered
inside the app while it is stopped (one view, scale 1, one short stop) and drawn in the canvas's own
coordinates, so it zooms, turns and pans with the boxes; `2D` shows the frames flat, `3D` pulls them
apart by overlap depth and a drag turns the stack, `隐藏视图` draws the hidden ones dashed, and a
box carries its class name when it is big enough on screen to hold one. **A slide moves the camera
and never the scale** — a trackpad reports a two-finger slide as a wheel event with no modifier,
which is why every scroll used to change the zoom — while a pinch (or ⌘+wheel) zooms and the
percentage beside `适配` is itself a control: drag it sideways, double-click it for 100 %. Clicking a box picks that
view, a double-click focuses it, a right-click opens the row's menu — and `截图` turns the picture
off for a pure frame drawing, `刷新截图` reads it again. Rendering the app's own layer is also what
fixes what used to be invisible here: **no CoreGraphics struct may be a value in an LLDB expression
on Xcode 26** (`error: attempt to use a deleted function` for `CGSize size = [layer frame].size` and
for `CGRectMake`, in every language mode), so the geometry travels as four doubles out of `NSValue`
and the context is a bitmap context — which is what made the per-view images real rather than always
falling back to a cropped screenshot. Where even that cannot run — a device whose UIKit module the
installed Xcode has no SDK for, so no `CGFloat` and no `CGContextRef` can be named — the window is a
**screen capture cropped to its frame** instead, taken with the platform's own tool and `sips`, which
needs no debugger at all; the note beside the picture says so.

**An inspector beside the tree, built on LLDB alone.** Picking a view opens three panes and no
Lookin server anywhere. They are drawn from **one read**: the stop that reads the tree also reads
every view's attributes and layout, and a click afterwards costs nothing — no second attach, no
second stop, no round trip at all. Attaching is the expensive half (4 s to a simulator, 15–23 s to a
phone), while one `_ivarDescription` on a process that is already stopped costs about 20 ms and one
layout report about 10 ms, so reading them per click paid the expensive half over and over. 96 views
of a test app come back as 2.9 MB of detail in 6 s, once. The pass is bounded (400 views, 6 s) and
says how many it reached — `已缓存 N 个视图` in the tree's stats, with `（部分）` when it stopped
early — so a view the bounds left out is still read on demand when it is opened, and `刷新` re-reads
the picked view even when it is cached:

- **属性** — everything the app says about the object, grouped by the class that declares it, read
  with `_ivarDescription`. `⌘L`-style rows that can be written get an editor chosen from the
  declared type: a switch for a `BOOL`, a field for a number, a text field for a string, a colour well
  for a `UIColor`, four boxes for a `CGRect`. The edit goes to the app as `setValue:forKey:` and the
  pane then shows **what the app reports**, so a value its own layout code writes back says so
  instead of pretending to have changed.
- **布局** — Auto Layout in one expression: whether the autoresizing mask is still translating,
  whether the engine calls the layout ambiguous, the intrinsic size, hugging and resistance, this
  view's own constraints, and the ones living on its ancestors that mention it. An address inside a
  constraint's text is a button that selects that view.
- **预览** — the rendered image of the view, solo or with its subtree, with zoom and pan.

Above the panes, the chain from the window down to the picked view, each link a jump.

**A tree Lookin can open.** [Lookin](https://lookin.work) is the better window onto a hierarchy, and
the `Lookin` button in the drawer opens the tree there — but Lookin normally needs its own server
inside the app. Lookin being installed is checked rather than assumed: with it the drawer offers
`Lookin`, and without it the same slot offers `Reveal` — the file in Finder — because a button
labelled "Lookin" that quietly opened Finder would be a lie. This does not: every read writes what it just read as
`/tmp/dsh-xcodebuild/lookin-<when>.lookin`, which Lookin.app opens directly. That is what makes an
app reachable *only* by the debugger — no `LookinServer`, a release binary, a device you can attach
to and nothing more — browsable in the same tree view, with each node's class chain, frame, alpha
and hidden flag — the frames are the same superview-relative numbers the panel prints, which is the
space Lookin's own files use. The class chain is asked of the runtime, one expression per distinct
class, which is why the first read of a session takes a moment longer than the ones after it. Ten
files are kept.

**A row is a question.** Clicking a view in the tree opens a detail pane beside it: the view's own
image — `Solo` for the control alone, `Group` for it with its subtree — then the numbers behind it,
its frame and bounds, its background colour as a swatch, its layer class and the chain of classes it
inherits from. That is Lookin's window onto a hierarchy, in the drawer, without Lookin installed.

The pane is fetched per click rather than shipped with the tree, because the tree is text and the
images are not: one view's two renders at a time, parsed by the host, so a colour that comes out the
wrong shade is a failing test instead of a screenshot someone has to squint at.

**The images are the views' own.** Each node carries the two images Lookin shows, and both are
rendered *inside* the app, because a screenshot cannot produce either: `solo` is the control alone
(its sublayers are hidden while its layer is drawn, the way `LookinServer` does it) and `group` is
the control with its subtree. Cropping one screen capture, which is what this used to do, gives a
region of a flat image — never the control alone, and for anything scrolled off screen not even a
faithful view of it.

The renders come out through the app's own sandbox: a simulator's data container is a directory on
this machine, so the PNGs are read straight out of it, while a physical device is fetched with
`xcrun devicectl device copy from`. Views are rendered at up to 1024 pixels on their long edge and
views too large for a drawing context are skipped. When the render cannot happen at all — an iOS 16
or earlier device has no `devicectl` — the export falls back to cropping one screen capture, and the
note beside the file says so.

Measured on an iPhone 13 (iOS 26.6.2) under Xcode 26.0.1, because these are the facts the
implementation is shaped around:

- **A device attach is asynchronous and slow.** `device process attach -p <pid>` returns at once, and
  the process stops 6-25 s later with the stop arriving as a message. The plugin waits for
  `Process N stopped` and nudges with `process status`; it does **not** treat a thread's
  `stop reason = …` line as the process being stopped — LLDB prints one while it still reports the
  process as running, and trusting it made every expression fail.
- **In that window, nothing but `script` may be asked.** `process status` and `process interrupt`
  both need a process LLDB has already *launched*, so while the attach is settling they answer
  `error: Process must be launched.` and nothing more; asking for a stop once every 3 s printed seven
  of them on one attach, for a nudge that changed nothing, since the attach itself is what sends the
  app SIGSTOP. The wait therefore reads the process state first —
  `script print("xcb-lldb-state=" + str(lldb.debugger.GetSelectedTarget().GetProcess().GetState()))`,
  which is answered whatever the state is, including `0` with no process at all — and interrupts only
  a process LLDB reports as `running`: an app that was already running when the attach happened is the
  one case where attaching does not stop it.
- **A process must have run before it can be inspected.** Launching under the debugger
  (`mode=launch`) starts the app for real and attaches after it has had time to build its UI.
  With `devicectl --start-stopped` instead, the dump returned
  `error: use of undeclared identifier 'UIApplication'` — no windows, no Objective-C runtime.
- **The dump is one expression**: `po [[[[UIApplication sharedApplication] windows] firstObject]
  recursiveDescription]`. `windows` is deprecated but still answers on iOS 26, and its first element
  is the key window. Each view line's depth is the number of `|` before its `<`, so the tree is
  rebuilt from indentation rather than trusted from a pretty-printer.

## Choosing a project

Naming a directory is not enough to name a project. A real iOS checkout offers several, and almost
all of the extra candidates are noise:

```
Gemoy.xcworkspace                     ← the one you want
Gemoy.xcodeproj                       ← the target list that workspace already wraps
Gemoy.xcodeproj/project.xcworkspace   ← inside the bundle above
PodCache/MLeaksFinder/*.xcodeproj     ← a cached pod
OtherProject/YNLive/YNLive.xcworkspace ← a genuinely different project
```

So the path field **searches** rather than asserts, and the search result decides:

- one hit — adopted outright, no question asked;
- several — a picker listing each by name and relative path, so the choice is informed rather than a
  guess made for you;
- none — said plainly, as an empty answer rather than an error.

A chosen project keeps two buttons beside the path: **Xcode** opens it in Xcode (`open -a Xcode`, run
by the host, so on a remote host it opens there; a refusal is shown in the panel's error line), and
**Change** brings the picker back. Two rules remove the noise:
a search never descends *into* a `.xcodeproj` / `.xcworkspace` (they are bundles, not containers of
other projects), and a `.xcodeproj` sharing a basename with a `.xcworkspace` beside it is dropped as
the workspace's own target list. `Pods`, `PodCache`, `Carthage`, `build`, `DerivedData`, `node_modules`
and dot-directories are skipped, the walk is depth-limited, and it is capped so a huge tree cannot
stall the panel.

## Filtering, and searching

**Filtering and searching are different questions, and the panel keeps them apart.** A filter changes
which lines exist as far as the panel is concerned — they disappear, and it can reach lines the
browser no longer holds by asking the host. A search changes nothing: it marks the hits inside the
lines already on screen and takes you to them.

### Filtering — which lines

Two axes, combined:

- **Text** — committed **on blur**, not on every keystroke. Typing a filter is one intent and running
  it is another; a per-keystroke filter would re-query the host and repaint the list on every
  character, churning the log under the caret while the pattern is still half-written. Press Enter or
  click anywhere else to apply (the field outlines in amber while uncommitted). `Esc` clears. `↑`/`↓`
  walk the filters used before, without committing one.
- **Severity** — the four levels a system log has, in its own words: `verbose`, `info`, `warning`,
  `error` (see the table below for how the app's `LogLevel` is written to the device). A build log has
  more kinds of line than that, so the build-only ones join the level they belong to: the compiler's
  `note`s are part of a diagnostic and sit with the warnings, the progress chatter (`CompileSwift`,
  `Ld`, …) is the lowest level there is, and sections, test results and "BUILD SUCCEEDED" are
  information. How a line is *drawn* does not change — a note is still grey, a finished build is
  still green. The toggles apply immediately, joined by a `Problems` shortcut for "the diagnostics
  only" (which keeps notes with their warnings). The levels are drawn from one table in
  `lib/client.js`, and the suite walks the buttons and proves that between them they reach every kind
  the classifier can produce — a kind with no button would be a line nothing could ever show again
  once it was off.

Text filtering runs **on the host**, not in the browser. The panel keeps a rendering window of the
log; the host retains the last 20 000 lines per run. A filter that only searched the browser window
would silently miss the beginning of a large build — exactly the case where you reach for a filter.
The `.*` button switches the pattern to a regular expression; an invalid one falls back to the local
substring match instead of erroring on every poll.

### Searching — where in those lines

**`⌘F`** (or `Ctrl`+`F`) opens the search bar at the top of the log. It is hidden the rest of the
time: a whole row of the panel is a lot to spend on a job that usually takes a second, and the
binding is the one a browser's own find has already taught everyone. While it is open the caret is
in the box — a second `⌘F` selects what is there, so typing replaces it. **An empty bar closes
itself when focus leaves it** — clicking away, or `Esc` — because an empty search box is a row of
the panel with nothing in it. The judgement is made on blur and never on the keystroke: deleting a
character to retype it is not the user saying they are done, and a bar that vanished mid-edit would
be a bar you could not type in. Focus moving to the same box in another seat of the panel (docked
and floating can both be mounted over one store) is not "leaving" either. The bar searches **what is on screen**, live, and hides nothing:

- The **count is live** — `3 / 17` — because "is this string in this build at all" is the question
  you are asking while typing, and making you press Enter to find it out would be the filter's
  behaviour applied to the wrong question.
- Every occurrence is **highlighted**, and the line you are currently on is highlighted differently,
  so the number in the count and the mark on screen always agree.
- **`↑` / `↓`** (and `Enter` / `Shift`+`Enter`) walk the hits and **wrap around** the ends; they are
  greyed out when nothing matches, and the count says `no hits` rather than `0 / 0`.
- Moving to a hit **scrolls it to the middle of the view** and stops the view following the tail —
  the `↓ Latest` button appears, which is how you get back to watching the build. Typing alone never
  moves the log; only asking to go somewhere does.
- The needle is **literal text, case-insensitive**, never a pattern: a build log is full of `[`, `(`
  and `*`, and `(` has to find a bracket rather than be compiled. `Esc` clears.
- Hits **past the render window are still reachable**: the window (last 2 500 lines by default)
  follows the current hit, so pressing `↓` cannot walk into lines that are no longer in the DOM.

### ↑/↓ walk what each box was given before

Both boxes keep their own history — the filter's and the search's are separate, because a filter and
a search are different questions — and `↑`/`↓` walk it the way a shell does: `↑` is back in time and
`↓` is forward, at the oldest entry it stays rather than wrapping, and `↓` past the newest puts back
the half-written text that was in the box when the walk started. **Only finished inputs are
remembered**: a filter when it is committed (Enter or clicking away), a search when it is finished
with (Enter, or `Esc`). So `↑` never offers a prefix of what is being typed, and typing again ends
the walk — which is what makes `↓` mean "my draft" again.

**Reading an app without stopping it.** Every read used to be a debugger stop: the app was frozen,
asked, and let go — 4 s of attaching on a simulator and 15–23 s on a phone, and a frozen app in
between that loses animation frames and the very state being looked at. So the app is asked to answer
for itself instead. LLDB is used **once**, to `dlopen` a helper out of the plugin's own cache and
start it (`lib/probe/xcb-probe.m`, compiled here for the app's platform and, on a phone, signed with
a development identity and copied into the app's data container). That helper listens on the app's
own loopback — `iproxy` forwards it to this Mac for a phone — and every read afterwards is a line of
JSON over a socket: the tree, the styles, the screen size and class chains, an `_ivarDescription`, a
layout report, the per-view pictures, and an edit, which the app applies and reports back. UIKit is
only touched on the main thread, a read that cannot be answered is an error rather than a wait, and
the host always applies a deadline, because a debugger-stopped app would freeze the main-queue hop.

The helper costs one short stop to load and nothing after it. Everything it does is what the debugger
path already did, in the same text, parsed by the same parsers — so the two are comparable, and the
debugger is still there for everything the helper cannot do: an app that is already stopped (a
breakpoint, a manual interrupt), a target with no SDK to build for, no signing identity, no `iproxy`,
or a version of the helper this plugin does not know. Any of those falls back to the old path and says
why; the status row says which of the two is in use — `读视图不停 App` when the app is answering for
itself, and `调试器读取：<reason>` when it is not. The helper is deliberately small: it makes no
decisions, it never touches Lookin's protocol or its server, and it is loaded only into an app this
plugin is already debugging.

**Choosing the reader.** The page for this plugin in the Plugins manager — the one that enables and
removes it — carries a two-state setting: `LookServer` (the in-app helper, the default) and `LLDB`
(the debugger's own expressions). It is the plugin row's `treeSource` Config field (`'helper'` /
`'lldb'`, volatile), saved through the settings form, so the panel, the model's tool and every other
read of the tree (attributes, layout and edits included) follow the same choice, and a change takes
effect on the next read without a restart. `LookServer` is what the paragraphs above describe — the
helper answers over the socket and the app is not stopped for the read, though the first read still
attaches once to load it. `LLDB` skips the helper entirely: the tree, attributes, layout and edits are
all read and written through the debugger, which stops the app for each read.
Measured against a test app on an iPhone 17 Pro simulator: the injection
itself is ~250 ms, the first read of a session 12 s (attaching the debugger, building the helper,
reading the tree and every view's attributes and layout once, and writing the Lookin file), and every
read after it ~230 ms — with the app never stopped, which its own ticking label proves between reads.
A read no longer has to be the first one of a host process to be fast: the port a helper listens on is
derived from the app rather than remembered (`probeKnownPort`), so a host that never injected anything
finds the helper that is already there. Measured on the same simulator, a read from a fresh host went
from 8.5 s (attach included) to 257 ms, with no debugger involved — and every read reports where its
milliseconds went as `timing: {adoptMs, attachMs, helperMs, readMs, exportMs}`, which the stats row
shows beside the tree.

On hardware the cable is what costs: the helper answers one request per connection, and every
connection on a phone crosses `iproxy` and USB, so a 400-view tree used to take up to 800 of them for
its attributes and layout alone. A phone now asks for forty views per request (`details`, split by
`parseDetailSections`), which is ten connections for that same tree; a simulator keeps one request per
view, because a loopback connection costs nothing there. The helper's build cache is keyed by the
source's content, so an edited helper is rebuilt and re-injected instead of the old one being reused
for the life of the cache. All of that is measured on a simulator, where the whole path is exercised. On a phone the helper itself is
built and signed here (arm64, `Apple Development`), but the parts only a phone can exercise — copying
it into the app's data container, reaching it through `iproxy`, and a signature that phone accepts —
have not been run against hardware yet, so a failure there names the signature rather than guessing.

## What it needs on the machine

Run the `xcode_doctor` tool — or open the panel, which says the same thing in a warning row — to see
which of these are present, with the version of Xcode in use. Missing entries are reported with the
command that installs them; a tool that is absent is never left to surface later as
`spawn … ENOENT` or as a device-not-found that blames the phone. The classic channel's three formulae
are the only optional gap the doctor offers an install command for: a missing `xcbeautify` changes how
the log reads and nothing else, so it is reported without being turned into advice to install the
device toolchain.

| Tool | Provided by | Needed for |
| --- | --- | --- |
| `xcodebuild`, `xcrun`, `xcode-select`, `plutil` | Xcode and macOS | everything |
| `idevice_id`, `ideviceinfo`, `idevicesyslog` | `brew install libimobiledevice` | seeing, identifying, and reading the log of an iOS 16 or earlier device |
| `ideviceinstaller` | `brew install ideviceinstaller` | **installing** onto such a device |
| `ios-deploy` | `brew install ios-deploy` | **launching** on such a device |
| `iproxy` | `brew install libusbmuxd` (already pulled in by `libimobiledevice`) | reaching the **helper inside the app** on a phone, so reads need no debugger stop |

**A phone CoreDevice can see but has no pairing with** is checked before a `run` starts building:
nothing about a device is remembered, so tapping Trust and pressing Run again works with no refresh,
re-selection or restart, and a phone that is still unpaired is refused in about a second instead of
after the whole build — naming the phone, and saying that CoreDevice was asked again and still says
unpaired (which is how a Trust tap that did not land is told apart from one that did). It is also a
failure of its own wherever it arrives unannounced, and not the `says nothing` kind: the device is
offered, and then every command answers
`The device must be paired before it can be connected. (com.apple.dt.CoreDeviceError error 2 (0x02))`.
That sentence names no phone, no cause and no remedy, so no route passes it through — the destination
list says `(not paired)` beside the device, and anything that fails against it says which phone it is
and to unlock it, tap Trust, or pair it again with `xcrun devicectl manage pair --device <udid>`.
| `xcbeautify` | `brew install xcbeautify` | turning build output into one line per task, with warnings and errors marked. Optional, and used automatically when it is installed |

**These are three separate formulae, and that is the trap.** `brew install libimobiledevice`
provides neither `ideviceinstaller` nor `ios-deploy`, so following the obvious instruction leaves
both install and launch broken:

```sh
brew install libimobiledevice ideviceinstaller ios-deploy libusbmuxd
```

The device tools are optional in a strict sense — simulators, macOS, and every device Xcode manages
through CoreDevice (iOS 17 and later) need none of them. They are not optional if you plug in an
iPhone X, because `devicectl` cannot see it at all: it is not merely refused there, it is absent from
`xcrun devicectl list devices`, which is why such a device used to fail as one that does not exist.

`test/dependencies.test.mjs` scrapes every command `lib/index.js` can run out of its own source and
fails if one is not registered, so this table cannot silently fall behind the code.

## Installation

```sh
dsh plugin --profile web add /path/to/this/directory
```

Then restart the profile.

### A `link:` install needs the host package linked too — or DSH lands in Safe Mode

`lib/index.js` imports `defineTool` from `@deepseek-ai/dsh-tools` as a runtime **value**. Host
packages are deliberately not dependencies: a plugin installed normally resolves them by walking up
the directory tree into `profiles/node_modules`, where the deployment puts them.

A development install from a directory is recorded as `link:`, which puts the plugin's real path
somewhere outside the profile tree — so that walk never reaches `profiles/node_modules`, the import
fails, the plugin tree fails to load, and **DSH treats a failed plugin load as fatal: it recovers into
Safe Mode with every third-party plugin disabled.** The tell is in
`~/Library/Logs/DSH Desktop/harness.log`:

```
plugin recovery detection: dsh-xcodebuild
[desktop] safe mode: third-party web profile bundles are blocked
```

The loader's own message is misleading — it reports the outermost specifier, because its retry path
swallows the real error:

```
Cannot find package 'dsh-xcodebuild'        ← not the actual problem
Cannot find package '@deepseek-ai/dsh-tools' imported from .../lib/index.js   ← the actual problem
```

So after any `rm -rf node_modules`, run:

```sh
npm run link-host
```

`node_modules/` is gitignored, so a fresh clone needs this once. To avoid the fragile link entirely,
install the plugin as a real package instead — pack it and add the tarball, so it lands under the
profile where host packages resolve on their own:

```sh
npm pack
dsh plugin --profile web add file:/absolute/path/to/dsh-xcodebuild-0.1.1.tgz
```

### Keeping a profile on the version you are working on

A profile can be a *generation* install (the symlink points into
`profiles/.generations/live/<pkg>+<version>+<hash>`) or a plain one (a real directory). The plugin
manager owns the first kind and refuses to promote a tree that is not self-contained, so
`npm run sync:profiles` only writes the second kind; use `plugin_manager install_bundle
dsh-xcodebuild@<version>` for the first. Run it before blaming a behaviour on this checkout — a
profile sitting on an old version has its own code, and its failures read as if the working tree
were at fault.

## Notable behaviour

**Destinations come from four sources, not one.** `xcodebuild -showdestinations` describes what
Xcode's own layer currently manages, and on a bench where that layer and CoreDevice disagree it stops
listing a phone that is plugged in, unlocked and buildable — measured on an iPhone 13 running iOS
26.6.2 under Xcode 26.0.1, where the phone vanished from `-showdestinations` while `xcrun xcdevice
list` still reported it `available: true`, `devicectl` still reported its tunnel `connected`, and
`xcodebuild -destination 'platform=iOS,id=<udid>'` still built. On the listing alone the panel offered
a simulator for a phone sitting on the desk.

So every channel is read and merged by device id — `xcdevice`, `devicectl`, and `idevice_id` on the
classic channel — mapped into the same record shape, with the sources that saw each device recorded on
it. Reachability only ever goes *up* in the merge: a channel that cannot see a device has no vote,
because a lost tunnel is not evidence that the phone is gone. A device nothing can reach stays in the
list, marked and sorted last, and it can never become the default.

The classic channel is the one that keeps answering when both of Xcode's own layers are wedged, which
is why it is read last and without a version filter: `needsLegacyChannel` decides which *install*
channel a run takes, and that decision is made per run from the same version — filtering the *list* by
version is what previously hid a modern phone on a bench where this was the only channel still seeing
it.


- **Derived data is Xcode's own**, so builds stay warm for Xcode.app as well. Pass
  `derivedDataPath` to redirect it.
- **The built `.app` is located via `-showBuildSettings`**, not by constructing a path: with the
  default derived data the product directory contains a per-project hash.
- **Log lines are classified in-process** (see `lib/classify.js`): the panel colours errors, warnings
  and tasks, and the severity filter groups them, so the kind has to be attached to each line as it
  arrives.
- **`xcbeautify` is used automatically when the machine has it**, and is invisible when it does not.
  Nothing is configured: `xcodebuild`'s output is piped through it, and the panel prints the pipeline
  it is running. Three details make that safe rather than clever:
  - Only the **flags that version lists in `--help`** are passed, and the resulting argv is then run
    once on a trivial line before any build relies on it. A formatter that rejects its argv exits at
    once and leaves the build writing into a pipe nobody drains; whatever that does to the build, it
    is not something a log formatter is allowed to cause. When the probe fails, the formatter is
    simply not used.
  - `NSUnbufferedIO=YES` is set on the formatter. Measured on xcbeautify 2.28.0: with stdout on a pipe
    rather than a terminal its own output is **block buffered**, so the panel would receive the whole
    build log at the moment the build ended — no progress, and no errors while they still mattered.
    With it, lines arrive as the build produces them (measured at 0.8s / 1.5s / 2.2s against a producer
    printing every 0.7s, versus one 6000-byte burst at the end).
  - `--preserve-unbeautified` is included, because xcbeautify silently **drops** the task lines it does
    not recognize (`CompileSwift`, `Ld`) without it, and `--disable-colored-output` keeps escape
    sequences out of a panel that does its own colouring.
  Set `DSH_XCODEBUILD_NO_BEAUTIFY=1` to leave it off on a machine that has it. If the formatter dies
  mid-build the run keeps going with raw output and says so on its own line.
- Archives land in `~/Library/Developer/Xcode/Archives/` so Xcode's Organizer lists them.
- **A workspace is asked twice for its configurations.** `xcodebuild -list -json -workspace X.xcworkspace`
  answers with `{ workspace: { name, schemes } }` and reports **no configurations at all** — the
  configurations belong to the `.xcodeproj` inside. Asking only the workspace therefore makes every
  project look like it has nothing but `Debug` and `Release`; a project that also builds `Test-Release`
  silently loses it from the picker. `listSchemes` follows up with the wrapped `.xcodeproj` (named
  after the workspace, or the only one in the directory) and merges the two answers. The merge is a
  pure function in `lib/listing.js`, pinned against real captured output by `test/list-schemes.test.mjs`.
- **`run` picks its install tool from the destination**, not from a default.
  `platform=iOS Simulator,…` installs with `xcrun simctl`, `platform=macOS,…` with neither (the
  built `.app` is already the runnable artifact), and `platform=iOS,…` splits further by asking the
  device its own version. `simctl` cannot see hardware at all and answers `Invalid device: <udid>` —
  which is how `run` used to report failure *after* a successful device build.
- **Two device channels, split by iOS version rather than by the shape of the id.** `devicectl` is
  CoreDevice, and CoreDevice begins at iOS 17: an iPhone X on iOS 16 is not merely refused there, it
  is absent from `devicectl list devices`, so an install against it failed as a device that does not
  exist. The same generation is still reachable over the classic lockdown protocol, so the device's
  own `ProductVersion` decides (`< 17` → libimobiledevice). The threshold governs the destination
  list too, because `-showdestinations` omits exactly the devices CoreDevice does not manage;
  `showDestinations` appends what xcodebuild left out, so hardware that is not yet prepared for
  development can still be chosen at all.
- **Both channels launch as an attached session, and the modern one was wrong about that.** A one-shot
  `devicectl device process launch` returns in a second and leaves the panel with nothing to read: the
  app's own logging only exists while something is connected to it. `--console` is the modern equivalent
  of the classic attached session — it connects the app's standard streams and waits for it to exit — and
  measured on the iPhone 12 it put **128 KB** of the app's own `[I]`/`[D]`/`[V]` lines into the panel in
  the first twelve seconds, live, in the same format the classic channel only ever had in a file. A signal
  sent to that session is forwarded to the app, and which one ends it was measured rather than assumed:
  devicectl **ignores SIGINT** (it survived it, and so did the app), while **SIGTERM** terminates the app
  — devicectl reported `App terminated due to signal 15` — and then ends devicectl itself. ios-deploy's
  handler treats SIGTERM like SIGINT and SIGKILLs its own group, so one signal now means the same thing on
  both channels: Stop sends SIGTERM, escalates to SIGKILL after five seconds if the session has not ended
  by itself — a hung devicectl would otherwise be a run that can never leave `running` — and
  `settleAttachedRun` settles both channels the same way, with the run `running` for as long as the app is.
- **The modern container reader is a different tool, and it is 55 times faster.** iOS 17 and later reach
  the app's data container with `devicectl device copy from --domain-type appDataContainer
  --domain-identifier <bundleId>`, which needs no debug session and no developer disk image: measured,
  the whole log directory — four files, 348 KB — arrived in **0.9 seconds**, against 50 seconds for the
  2.4 MB the classic `ios-deploy --download` moved. That is what makes it a fallback rather than a last
  resort, and it is armed only by continued console silence: devicectl's own launch line arrives whether
  or not the app ever writes, so the *app's* own line — the one carrying its pid — is the proof that the
  console is carrying its logging, and a reader that starts anyway would put every line in the panel
  twice. Both channels read the same file with the same helpers in `lib/legacy-applog.js`, because it is
  the same app writing it.
- **A helper is never handed to `devicectl` without the app's name.** `devicectl device info files` and
  `devicectl device copy to` both resolve the app's container from the bundle id they are given, and an
  empty one is a malformed request rather than a missing answer: the command answers `Invalid argument
  (NSPOSIXErrorDomain error 22 (0x16))` — a bare EINVAL with nothing in it to act on — which reads as a
  phone refusing the operation when the real cause is that the plugin does not know which app it is
  reading. So the pair is checked before either command is built, and the note names the cause and what
  to do: `no bundle id is known for this app, so the helper has nowhere to be put: run the app once, or
  pass bundleId`. The probe is an optimization, so this never blocks a read — it falls back to the
  debugger exactly as before, with a sentence that can be acted on.
- **Every look at the device list shows the cache and then refreshes it.** A test bench plugs and
  swaps hardware all day, so the list has to be re-read on every look or it goes stale invisibly — and
  `xcodebuild -showdestinations` takes seconds, so waiting for it before drawing anything is what made
  the control feel dead. Both happen instead, in that order: the cached list is painted immediately with
  its age on screen (`cached 2m5s ago · refreshing…`, in the stale colour), and the command runs
  regardless and replaces it. A look at the list *is* a refresh — the panel, adopting a project, changing
  the scheme, opening the dropdown and the `⟳` button each re-read it, and the only thing skipped is a
  second read while the first is still running. A read that lands while the dropdown is open is held and
  applied when it shuts, because rebuilding an open `<select>`'s options can close the list the user is
  choosing from. The cache is keyed by scheme, because destinations follow the scheme — a
  scheme that only builds for simulators must not be shown another scheme's hardware. The selection is
  re-validated against the live list, so a phone unplugged since the cache was written disappears from
  the list and the selection moves to the host's recommendation instead of pointing at nothing.
- **The list is ordered, and re-ordered on every refresh.** xcodebuild's own order is neither grouped nor
  stable for a bench: `platform:macOS` is printed first, and the iOS 16 devices this plugin discovers
  itself are appended after everything — so a phone plugged in a moment ago appeared last, below a dozen
  simulators, exactly when it was the thing being looked for. `sortDestinations` imposes a total,
  deterministic order — connected hardware, then simulators, then a Mac; concrete entries before generic
  placeholders; names read the way a person reads them (`iPhone 9` before `iPhone 12`, numbers before
  letters so `iPhone 16` precedes `iPhone X`); newest OS first; and the host's own order as the final
  tiebreak, so two records that agree on everything never swap under the pointer. Being total is what
  makes a newly connected device take its place in the list rather than appearing at the end.
- **The legacy install and launch are two different tools on purpose.**
  `ideviceinstaller -u <udid> install <app>` installs. That spelling is read off the tool's own
  `--help` rather than assumed: 1.2.0 — what Homebrew carries — moved installing from the flag
  `-i <app>` to the command `install <app>` and rejects the old flag outright, with its own usage
  text as the answer, so a build that was fine reported a failed install (`lib/legacy-install.js`).
  Launching uses
  `ios-deploy --noinstall --noninteractive`, because ios-deploy's own install path fails against this
  generation of AMDevice with `0xe8000067` while its lldb-driven launch works — `--noinstall` is the
  entire point of the pairing. Neither tool reports its outcome in words, so neither is read for one;
  the launch witness below is what decides.
  Both tools are brewed rather than shipped by Xcode, so they are resolved from the Homebrew prefixes
  instead of assumed to be on the PATH the harness was launched with.
- **A launch is a launch only when something says the app is running.** What decides is the app's own
  new log file: an iOS 16 app writes `Documents/PPCrashLog/log_<timestamp>.log` as its process starts, so
  a name that was not in the container before the launch is a device fact, not a claim. Nothing
  ios-deploy prints can be read instead — the `success` line comes from `str(startup_error)` the moment
  `Launch()` returns, i.e. before the process is known to be alive, and the message that would contradict
  it is never printed at all, because Python block-buffers stdout when it is a pipe and `os._exit`
  discards the buffer (`python3 -c "print('x'); import os; os._exit(1)" | cat` captures zero bytes). The
  old `exitCode !== 0 && !/^success$/m.test(stdout)` test let that line veto a real failure and reported
  every legacy run as launched, with `artifact.pid === null` and nothing on the device. A `run` whose
  install or launch fails reports `failed`, with the reason in `note` and `errors`, even though
  `xcodebuild` itself exited `0`. `lib/legacy-launch.js` holds the wording of that failure, and
  `lib/legacy-applog.js` the witness it is built on.
- **`--justlaunch` is not passed, because it interrupts the app it just launched.** It implies `--debug`
  (ios-deploy.m:3688-3692) and then makes the attached path unreachable (:3400-3401): lldb `run`s the app,
  `safequit` detaches, the CLI returns — and on a real iPhone X the app comes up and is closed again as
  that happens, which is the "launches, then instantly goes away" symptom. An attached session is what
  keeps it up, so the launch is spawned **detached, in the background, with its console redirected to a
  file**, and the run stays `running` for as long as the session is attached. The flag is
  `--noninteractive` (`-I`) rather than `--debug`: it needs no stdin — a detached child has none — and
  `autoexit_command` reports the app's own fate as machine-readable markers (`PROCESS_EXITED`,
  `PROCESS_CRASHED`, `PROCESS_STOPPED`, `PROCESS_DETACHED`, `PROCESS_NOT_STARTED`) with a stack trace
  under the bad ones, which the panel colours as errors. `-O/--output` is still not passed: measured on
  the iPhone X with `-I -O <file> -E <file>`, both files stayed at **0 bytes** while the app's own log
  grew, because the app's output reaches the console through lldb rather than through the process's
  stdout — the console file this plugin redirects is the real capture, and the app's own log below is the
  live one. Stop ends
  it by signalling the child's process group, which is also why the child is detached: ios-deploy answers
  SIGTERM/SIGINT/SIGHUP by SIGKILLing its own group (:1460-1464), so a child sharing this host's group
  would take the host down with it. `-O/--output` is still not passed — that file is opened only by
  `autoexit` (lldb.py:103-106, ios-deploy.m:1143-1156) and would be an inert flag pretending to capture a
  console — the plugin redirects the child's own stdout and stderr instead.
- **An app that dies on the phone is a verdict about the run, not a line in its log.** This was a real
  bug and the ugliest kind: a launch that crashed settled **green**. The settlement asked one question —
  *did the app ever come up?* — and a crash answers that with a yes, so a crash and the user quitting the
  app were the same input, and the run kept a note claiming the app was up while the phone held no such
  process. `lib/app-death.js` is the reader that replaced it: the console's own evidence decides, both
  channels at once — ios-deploy's markers (whole-line only, because "PROCESS_CRASHED because of reasons"
  is an app telling its own story), the runtime's last words (`*** Terminating app due to uncaught
  exception`, `Fatal error:`, `Swift runtime failure:`, `libc++abi: terminating`, a C assertion, dyld
  refusing to bind), and a debugger stopped on `EXC_…`/`signal SIG…` but **never** on a breakpoint.
  A death outranks a quieter line that follows it, because ios-deploy reports whichever it saw last and
  prints the stack trace *under* the marker. Two rules keep it honest: **presence decides, silence never
  does** (a console that says nothing about the end yields no verdict — an unplugged phone is not a
  crash), and `PROCESS_STOPPED` counts as a death because ios-deploy only prints it for a stop **with a
  reason**, which is what keeps an app the system merely suspended out of the set. The panel shows it the
  moment the console says it — the run keeps streaming, since ending it there would cut off the trace —
  with a red dot, `app died` where the status row said `running`, and the reason set apart in red. A
  *clean* exit stays a success and says the app exited, and Stop outranks every marker that follows it:
  the app died because the panel ended the session, and blaming the app for our own signal would be the
  same lie in the other direction. `test/app-death.test.mjs` pins the reader, and
  `test/client-interaction.test.mjs` pins what the panel does with it, in both directions.
- **The console is pulled into the panel by a separate reader.** `lib/log-tap.js` reads the file the
  launch writes to, every 300ms, and pushes complete lines into the run log the panel already streams:
  a fragment at the end of the file is carried rather than printed, a multi-byte character split across
  two reads is decoded with a streaming decoder, and a file that shrank (`>` instead of `>>`, a rotated
  log, a reused path) is read again from the start. The file stays on disk after the session, and the
  reader cannot block the launch or lose output the way a closed pipe would. Reading a file that a
  long-lived child owns is the whole reason this exists: nothing awaits that child.
- **The panel's live reader is the device's own log relay, not the app's log file.** The obvious source
  is the file the app appends to in its container, and it is the wrong one to read on a timer: measured on
  the iPhone X, `ios-deploy --download` of `Documents/PPCrashLog` took **50 seconds** for 2.4 MB, of which
  the current launch's log was **2 MB after ten minutes** of running. Nothing about that reader can be
  made fast — it moves the whole file to learn one new line, and the file only grows. `idevicesyslog
  -p <app>` instead streams lines as the app writes them: six seconds of that same app produced **289
  lines**. `lib/syslog.js` turns the stream back into text (`idevicesyslog` escapes every byte outside
  ASCII in the `cat -v` notation, so `\M-p\M^_\M^_\M-)` is 🟩 and `\M-e\M^F\M^E` is 内), and that
  decoder was checked against an independent implementation over **288 captured lines with zero
  disagreements**. Severity the device declared itself is the only thing painted as a diagnostic, and the
  app's system log has exactly **four levels**, read back the way the app writes them:

  | the app's level | written as `OSLogType` | on the relay | the panel |
  | --- | --- | --- | --- |
  | `verbose` (its `.verbose`/`.debug`) | `.debug` | `<Debug>:` or `[V]`/`[D]` | `verbose` |
  | `info` | `.info` | `<Info>:` or `[I]` | `info` |
  | `warning` | `.default` | `<Notice>:` or `[W]` | `warning` |
  | `error` | `.fault` | `<Fault>:`/`<Error>:` or `[E]` | `error` |

  `.default` is the one that has to be spelled out: the device calls it `<Notice>`, which reads like an
  ordinary line and is in fact the app's **warning** — the mapping is `osLogType(_:)`'s, and the token to
  level table in `lib/syslog.js` was read off libimobiledevice's own source rather than guessed (its
  os_trace path prints the header's raw level: `0` Notice, `0x01` Info, `0x02` Debug, `0x10` Error,
  `0x11` Fault). The app also marks every line with its own level itself, and that spelling is read too,
  because it is the only one the modern console carries: measured on the iPhone 12, a launch line reads
  `… Demo-Dev[29303:4901955] 🟦 [I] 11:41:19.145 PPTaskQueue[38] cpu:7 内存:40`. A line that declares no
  level at all leaves the question open for the text classifier, rather than being called `verbose` on no
  evidence. The feed is spawned with `-x`, so a phone that goes away ends the reader instead of leaving a
  process that looks alive and delivers nothing, and it is reconnected a few times before anything else
  takes over — but a stream that never delivered a line is not retried three times, because that is a
  relay refusing the device rather than a dropped cable: measured, `idevicesyslog` connects and exits
  immediately on an iPhone 12 running iOS 26.6.2, the same version split that routes that device to
  `devicectl` instead.
- **The container-file reader is the fallback, and only one of the two ever runs.** They carry the same
  lines in different formats, so running both would double every line in the panel. When the live stream
  cannot be had — an older toolchain, a relay that refuses, a phone that keeps disconnecting — the pump
  starts instead (`startAppLogPump`, with the marker-based diff in `newLinesSince`): it downloads
  `Documents/PPCrashLog` and streams what the newest log gained, no longer pausing ten seconds on top of a
  fetch that already takes tens of seconds, and retrying every five seconds rather than every second when
  the fetch fails, so a disconnected phone cannot turn it into a spin loop. The diff cannot count lines or
  track an offset, because each look is a fresh download of a file whose tail window slides; the last line
  already pushed is the marker, and a marker that has scrolled away is reported as "cannot tell" instead of
  reprinting a tail as if it were new.
- **The console file is still read, and lldb's buffering is defeated by the environment, not by a flag.**
  `lib/log-tap.js` reads the file the launch redirects its console to, every 300ms, and pushes complete
  lines into the same run log: a fragment at the end of the file is carried rather than printed, a
  multi-byte character split across two reads is decoded with a streaming decoder, and a file that shrank
  (`>` instead of `>>`, a rotated log, a reused path) is read again from the start. That reader is why the
  launch does not have to be awaited, and the file stays on disk after the session. What it cannot fix is
  lldb's own buffering: its output goes through an embedded Python that block-buffers when stdout is a
  file, and measured, the console file sat at a **half-written line for six minutes** while the app logged.
  A pty would line-buffer it, but the sandbox refuses `openpty` (which is what `script` needs), so the
  child gets `PYTHONUNBUFFERED=1` — verified to turn "nothing until exit" into "a line per print" — which
  is what makes the lifecycle markers (`PROCESS_CRASHED` and friends) arrive while they are news.
- **The lock is asked of the device, and only `true` stops a run.** Both channels answer the same
  question — is a passcode being demanded right now — with their own tool. On iOS 16 and earlier that is
  `ideviceinfo -k PasswordProtected`; on iOS 17 and later, where the destination is a CoreDevice
  identifier that libimobiledevice cannot resolve, it is `xcrun devicectl device info lockState`, read
  from the `--json-output` file because devicectl documents that file as the only interface meant for a
  program. Both are device facts: no developer image, no pairing session, nothing that has to be up. The
  classic key is not legacy-only either — measured, an `00008110-...` device answers it over the network
  (`-n`), so `devicePasscodeRequired` retries with `-n` when the plain lookup says "not found". A `true`
  stops the run before the launch, with the field it read named in the message; `false` launches, and so
  does an answer that could not be read, because a question that went unanswered is not evidence of a
  lock. `PasswordProtected=false` is *not* "the screen is on": this iPhone X reports `false` while its
  screen is locked, since no passcode is set, so the key answers "is a passcode being demanded" rather
  than "is the display lit". `lib/lock-state.js` holds both parsers and that rule.
- **Every launch tidies up after the last one.** Three kinds of file pile up in the temporary
  directories and none of them is removed by whoever wrote it: a console file per attached launch
  (`<tmp>/dsh-xcodebuild/xr1-<epoch>-ios-deploy.log`, which grows for as long as the app logs and whose
  name repeats because run ids restart at `xr1`), a `<tmp>/<UUID>/` per launch from ios-deploy — its
  prep-cmds path is a hard-coded `#define PREP_CMDS_PATH @"/tmp/%@"` (`src/ios-deploy/ios-deploy.m:29`),
  so that litter lands in `/tmp` whichever process starts it — and an app-log download directory that
  survives only if the host is killed mid-read. So a launch prunes first, from `lib/session-files.js`:
  the newest five console files stay (age then overrides keeping, at three days), and a leftover
  directory goes only once it has not been touched for **an hour** — a session being started writes its
  files within seconds, so silence that long is proof it is gone. Deletion is also attribution, never
  just age: a console file must carry a launch stamp, and an ios-deploy directory must name *this*
  device in its `fruitstrap_<udid>.py`/`fruitstrap-lldb-prep-cmds-<udid>` files. A file someone put in
  the plugin's own directory on purpose, another device's session, and macOS's own temporary
  directories are all left alone. Measured on the real `/tmp`: a three-hour-old directory for this
  device was deleted while the same-age one for another device, a ten-minute-old one, and the running
  session's own directory all stayed.
- **`idevicescreenshot` is not a lock oracle, and using it was a mistake worth recording.** It reports
  `Could not connect to screenshotr!` on a locked iPhone X, which makes it look like one — but screenshotr
  needs the developer disk image mounted, and mounting that image is exactly what ios-deploy's own launch
  does. The probe therefore failed for a reason the launch would have fixed, and it refused launches that
  would have worked.
- **The app's own log is the second positive witness on the classic channel.** Alongside the pid probe,
  the launch samples `Documents/PPCrashLog/` before and after and reports a file that was not there
  before. It is the strongest evidence available because it does not depend on the toolchain answering
  anything, and it obeys the same rule as the pid: presence decides, silence never does — the file is
  written as the process starts, so it can lag the detach. `artifact.appLog` names it when it appeared.
- **A physical device's log is not a simulator's, and an iOS 16 device has a third route.** There is no
  `simctl spawn` on hardware, and `idevicesyslog` keeps no history to query — it only relays the syslog
  live. On an iOS 17 and later device `xcode_device_log` therefore returns a bounded live window and
  says so, rather than implying a snapshot the device never had.
- **The app's own log is the one that survives, so on iOS 16 and earlier that is what is read.**
  CoreDevice cannot reach that generation at all, so `xcrun devicectl device copy from` — the route the
  modern channel uses to move files — does not exist there. The app does keep its own log, one file per
  launch, at `Documents/PPCrashLog/log_<timestamp>.log` in its container, and `xcode_device_log` reads
  the newest one when it is given `bundleId` (which is what selects the container). Two device facts
  decide the implementation, both measured on the iPhone X **while it was locked**: `ios-deploy --list`
  is a silent no-op on this toolchain — exit `0`, zero bytes, even for a path that does not exist — so
  the directory is downloaded whole (`--download=Documents/PPCrashLog --to <dir> --non-recursively`,
  3.4s for 420 KB) and enumerated on the host; and the download does not preserve the device mtime, so
  the file NAME, which the app stamps with its own launch instant, is the ordering key. Because a launch
  that failed leaves its evidence in the file rather than in the tool's output, this is the log that
  answers "it says it launched, so where is the app" — and it can be read while the device is locked,
  which is exactly when a launch cannot be attempted at all. `lib/legacy-applog.js` holds the pure half.
- **The panel's default path is the session's workspace**, read from `ctx.sessions.get(id).header.cwd`.
  The host's own `process.cwd()` is the harness directory and has nothing to do with the project the
  user opened, so the client sends its `sessionId` with every request. The path field is seeded once
  the answer arrives, and never overwrites what has been typed.
- **Naming that session is a two-seat job, and neither seat invents one.** The dock tab's `scope`
  carries the session and is authoritative, but a tab opened without a scope carries nothing — and
  session adoption used to be gated on the header seat also *displaying* the panel, a gate that closes
  permanently once better-sidebar owns it. The panel was then left with no session, the host was asked
  to guess, and it answered with its own launch directory: the visible result was a search of
  `…/dsh-desktop/launch-root` and "No .xcworkspace or .xcodeproj under launch-root". Now the header
  seat — mounted in every shell, and the one seat that always knows which session it was rendered for
  — names the session whenever the dock cannot, while an unscoped tab never clears what the other seat
  established. On the host side `workspaceFor` returns `''` when no session can be resolved rather
  than the process directory, so the worst case is an empty path field the user can fill, not a wrong
  directory the panel searches on their behalf.
- **Parked above the tail, the panel offers the way back in one click.** A semi-transparent button
  floats at the bottom right of the log whenever following is off, saying how many lines have arrived
  since the reader stopped — which is the difference between knowing it is worth clicking and
  guessing. One click puts the newest output on screen and re-arms following, which is what dragging a
  scrollbar to the end was doing by hand. It is anchored to a wrapper rather than to the scrolling
  element, because a button inside the scroller would scroll away with the content it exists to
  escape.
- **The log follows the tail until the reader leaves the bottom.** Returning to the bottom — and
  letting go there — re-arms it, so the panel keeps showing the newest line. The tolerance is 2px on
  purpose: with slack, parking a line or two above the end while reading would silently re-arm and
  yank the view away.
- **`Clear` empties the output, and the filter has its own clear.** They cannot be the same button:
  while a filter is active the rows come from the host searching the *whole* run, so clearing only the
  local buffer would let the next search pull every discarded line straight back. `Clear` therefore
  also sends a line-number baseline (`since`), and Esc clears the filter.
- **Reading the log is not the UI's job.** Polling starts in `apply()`, not from a component's
  effect. Tying it to a surface made the log's freshness depend on which slot happened to be
  mounted, so a build could be running with nothing advancing the view. Every surface can now come
  and go without the log stalling, and a component that renders nothing (the retired header entry)
  no longer adopts a session out from under the surface the user is watching.
- **A connected device is the default destination, and a remembered one outranks both.** The
  order is: what this project used last time, then connectable hardware, then a simulator, then
  macOS. Hardware leads because a plugged-in phone is the thing being tested on; the previous
  policy preferred a simulator, so the panel offered one with a device attached. The preference is
  validated against the live `-showdestinations` output, so hardware that has since been unplugged
  falls through instead of being offered stale. The host owns this order and the panel adopts the
  `recommended` it is given, so the panel and the `xcode_destinations` tool cannot disagree.
- **A workspace remembers its project, scheme, configuration and destination.** Switching away and
  back used to reset the panel, so the same four choices were re-made every time. The memory lives
  in `localStorage` keyed by workspace root — the only store that survives both a page reload and a
  DSH restart — and a browser that refuses storage loses the convenience, never the panel. A
  remembered project is adopted outright only when it is an exact match among the candidates; with
  several unseen projects the user still chooses, because guessing there would silently build the
  wrong one. A remembered scheme or configuration the project no longer offers is skipped rather
  than carried over.
- **Opening the panel searches the workspace by itself.** It used to land on a path with nothing
  behind it, so the project only appeared after clicking into the field and back out, or pressing
  search — a step the user had to remember every single time. The workspace is already known, so
  searching it is not a decision to hand over. It runs once per workspace, never on every repaint:
  the flag that gates it is what keeps a filter keystroke from starting another walk of the
  directory.
- **A workspace seen before paints from the store instead of walking the directory.** What is cached
  is the project's own description — its location, schemes and configurations — which changes only
  when the project is edited. The host is still asked in the background afterwards, so a project
  edited on disk corrects itself, and if the stored location has gone stale the panel falls back to a
  real search rather than showing an error where the project used to be. Destinations are
  deliberately **not** cached: hardware comes and goes, and a remembered device list would hide a
  phone plugged in since.
- **The panel names the revision of the host half it reached.** The profile mounts the host half
  once at boot and keeps it in memory, so an edit on disk is invisible until DSH restarts — and a
  stale process is indistinguishable from a broken fix from inside the UI. The harness log records
  warnings and errors only, so an `info` line would never be seen; `/state` therefore carries the
  source mtime and the panel renders it as a dim `rev <instant>`. Three separate reports in one
  sitting were all the same stale process, each diagnosed by hand-comparing timestamps.
- **`/start` answers at once; the run carries on detached.** That route used to `await` the whole
  run, which held a single HTTP request open for the entire build and — because the workspace tag was
  applied only *after* that await — left `/state` unable to report an active run while the build was
  happening. The panel therefore never polled, and a successful `Build & Run` showed neither an
  install nor a launch: those lines were written into a log the client had already stopped reading.
  The run is now tagged when it is created and returned immediately, with `run.done` settling when the
  work has. For the same reason the status stays `running` through install and launch — a poller stops
  at the first non-running status, so publishing `succeeded` before the product was on the destination
  is what hid the second half of the action.
- **A poll still in flight is not overlapped by the next tick.** `logNext` advances only once a
  response lands, so a `/poll` slower than the 500ms interval used to let the following tick ask for
  the same range and append it again: the same line twice, duplicate React keys, and a log growing
  twice as fast. The guard is per instance deliberately — each window that owns a log owns its `poll`.
- **`Build & Run` is labelled for what it does.** The action is a build followed by an install and a
  launch; a button reading only "Run" hid the expensive half, which is also the half that fills the log.
- **The install step reports itself.** `run` tees `devicectl`/`simctl` output into the log as it
  arrives, so a device install shows `Acquired tunnel connection…` and `App installed: bundleID: …`
  rather than a command line followed by silence. Collecting that output instead made a slow install
  look like a hang, and left the real reason visible only on failure.
- **`run` refuses Xcode's generic placeholder.** `Any iOS Device` names no hardware; passed on to
  `devicectl` it fails as a device-not-found, which points at the wrong thing. It is reported as the
  placeholder it is, and the fix is to pick the connected device.
- **Every line of a hardware run says how hot the phone was.** The question a log is read to answer is
  often "did this fail because the phone was throttling?", and the log could not answer it: temperature
  was a separate script merged with the log afterwards. The PMU reports its battery temperature over the
  classic diagnostics channel, so the plugin reads it for the whole run and stamps each line —
  `[T=31.79C]`, `[T=31.79C+]` while charging — and prints the 5-minute ≥ 0.3 °C windows at the end, each
  with a `sed` command for its slice and a count of what fired inside it against how often the same
  message fired outside it. Two constraints shaped it: the tag is applied **after** classification,
  because `classify` anchors on `^\s*note:` and `^(=== |--- |\$ )` and a prefix there would demote every
  note and section to a plain line; and a run that cannot read a temperature says why once and carries
  on, because a measurement that was never taken is information about the run, not a reason for it to
  fail. A simulator has no battery and is told so; a phone with no `pymobiledevice3` gets that tool's
  install line. The samples are also written per run as a CSV, which is what the window analysis reads. The
  tagged lines themselves are appended to `<run>-<start>-thermal.log` with the host clock in front, and
  that file — not the launcher's untagged console — is what the window report's `sed` commands slice.
- **Each workspace's panel is its own.** State is kept per session rather than shared, so opening a
  panel in one project never shows another's scheme, build or log; and a run records the workspace that
  started it, so the panel only ever lists — or silently adopts — its own. A run started by a *tool*
  carries no workspace and is claimed by none: the panel is for the builds the user starts.

## Layout

```
lib/ring.js       fixed-capacity per-run log buffer (O(1) push; see the test for why)
lib/classify.js   one kind per log line — drives colour, filtering and the error summary
lib/beautify.js   `xcbeautify`'s flags, the escape sequences to strip, and the pipeline line shown
lib/projects.js   which Xcode project a directory holds, and which ones it offers
lib/parse-destinations.js  `-showdestinations` parsing, destination kind, and the order the list is shown in
lib/listing.js    folding `-list -json` answers (a workspace needs two) into one listing
lib/legacy-launch.js  whether an iOS 16 launch actually happened — pure, so the `success` trap stays pinned
lib/legacy-applog.js  which `log_<timestamp>.log` is the newest launch, and where the AFC download lands it
lib/lock-state.js     whether the device is asking for its passcode, per channel
lib/open-xcode.js     the `open -a Xcode` argv, and what a refusal from `open` is turned into
lib/syslog.js         the live feed: the device log relay's argv, its escaping, and its severity
lib/modern-launch.js  the CoreDevice launch: the console-attached argv, and how a launch is witnessed
lib/session-files.js  which files a previous launch left behind, and when they may be deleted
lib/log-tap.js        the separate reader that pulls a live launch's console into the panel
lib/index.js      host: run registry, the six tools, the panel's JSON routes
lib/client.js     browser: header toggle, dock tab, overlay fallback
test/             plain-node suites (no test framework) run by `npm test`
```

## Tests

```sh
npm test           # ring buffer, classifier, destinations, project search, listing, client, device channel
npm run test:mount # mounts the host half against a fake context (needs one link, see below)
npm run test:live  # real build against a real project (slow; needs Xcode)
npm run test:probe-live # the helper inside an app, against a real app on a BOOTED simulator
npm run sync:profiles   # which installed copy of this plugin is on which version
```

`npm run sync:profiles` exists because a profile that pins an old version looks exactly like a bug:
the panel is current, the code it runs is not. It reports every DSH profile that depends on this
plugin, then `--write` copies the working tree into the plain profiles — and `--force` does so even
when the version matches, which is the case a working tree that is ahead of the release it still
calls itself leaves behind. A profile built from
generations (see [Installation](#installation)) refuses a non-self-contained tree, so it is reported
and left alone — its update is `plugin_manager install_bundle dsh-xcodebuild@<version>`. Neither a
restart nor a reload happens by itself: a running host keeps the copy it loaded.

- `test/ring-buffer.test.mjs` imports the shipped `lib/ring.js` (not a copy) and cross-checks it
  against a reference implementation over 300 randomised trials, then measures the eviction path the
  buffer exists to replace.
- `test/classify.test.mjs` pins the classification rules against real xcodebuild output — including
  the `file:line:col: note:` form that a line-start anchor never matches.
- `test/beautify.test.mjs` runs the **real** `xcbeautify` where it is installed: that it accepts exactly
  the flags passed to it, that its output still classifies as errors, warnings and tasks, that
  `--preserve-unbeautified` keeps the task lines it would otherwise drop, that a line is delivered
  while the build is still running rather than in one burst at the end, and that a formatter which
  dies mid-build leaves the run reporting the build's own exit code.
- `test/destinations.test.mjs` parses captured `-showdestinations` output for a 24-scheme
  CocoaPods workspace. Two bugs are pinned here: a value can contain a comma
  (`variant:Designed for [iPad,iPhone]`), so fields must be split on commas that begin another
  `key:` rather than on every comma; and `platform:macOS` is printed FIRST, so a "first entry wins"
  default silently targets My Mac for an iOS app.
- `test/find-projects.test.mjs` builds a synthetic checkout holding exactly the noise a real one
  does — a wrapped `.xcodeproj`, a workspace inside a bundle, `Pods`, `PodCache`, a dot-directory, a
  project past the depth limit — and pins which of them a search may offer.
- `test/client-interaction.test.mjs` mounts the browser half in jsdom and drives it, in all three
  seats: as a better-sidebar tab (asserting the contributed descriptor and that the header button opens
  the tab and mirrors it), as a tab of the shell's own right sidebar (asserting the registered type —
  id, kind, band, title, Guide capsule — that the body renders the docked panel, that the tab names its
  session, and that the header button goes away), and as the overlay fallback (open, close, reopen, and
  commit a filter on blur). The two sidebars are also mounted together in both arrival orders, proving
  the fallback seat is given back when the dock turns out to be in charge.
  It also walks the picker: two candidates are offered, clicking one adopts it, and Change brings the
  choice back. The device list is driven the same way, with a transport that answers late on purpose:
  the cached list and its age are on screen while `-showdestinations` is still running, the command is
  issued anyway, and the live list then replaces the cache — including a selection that no longer exists. This one earns its keep twice over — it caught the store draining its subscriber list
  on the first emit, which left every later click deaf.
- `test/destinations.test.mjs` pins the order the device list is shown in — hardware before simulators
  before a Mac, concrete before generic, natural name order, newest OS first, and the host's order as the
  final tiebreak — and then runs the same sort over the real 100+ entry fixture, asserting that every
  device precedes every simulator and that the list opens on concrete hardware.
- `test/dependencies.test.mjs` scrapes every externally-run command out of `lib/index.js` and fails if one is not in `DEPENDENCIES` with a purpose and an install command — the table above cannot silently fall behind the code. `test/device-channel.test.mjs` pins the CoreDevice boundary at iOS 17 — the real iPhone X
  (`16.7.12`, iPhone10,3) that exposed it included — and the rule that an unreadable version is never
  routed to the legacy channel, because a wrong guess that way shells out to a toolchain that may not
  be installed at all.
- `test/app-death.test.mjs` is the reader that tells a dead app from a finished one: ios-deploy's
  markers as whole lines, the ObjC/Swift/libc++abi crash banners, a debugger stopped on `EXC_BAD_ACCESS`
  (**and not** on `stop reason = breakpoint 1.1`, which would fail every run that hits a breakpoint), a
  crash that a later `PROCESS_EXITED` may not downgrade, and the two silences that must stay silent: an
  app logging *about* crashes, and a console that never mentions the app's end at all.
- `test/legacy-launch.test.mjs` feeds the launch verdict the exact tail a real iPhone X produced —
  `success`, then `safequit`, then nothing, exit `1` — and asserts it is a failure now that it means a
  session which ended before the app wrote its launch log. Its other half guards the opposite mistake: a
  silent `--get_pid` must never fail a run, because that probe reports nothing for a running SpringBoard
  either. The session's lifecycle markers (`PROCESS_CRASHED` and friends) are pinned as errors, so a crash
  cannot read as ordinary prose in the panel.
- `test/legacy-applog.test.mjs` pins the app-log route against the device it was measured on: the real
  `Documents/PPCrashLog` listing (three launch logs plus `watchdog_stall.log`, which must not be
  mistaken for one), the newest-by-name rule across an hour boundary, the exact `ios-deploy --download`
  argv, the local path that download produces under `--to`, the byte ceiling, and the marker diff the
  pump uses — including a repeated line, which must match its last occurrence so nothing already pushed
  comes back.
- `test/host-mount.test.mjs` mounts the plugin and asserts what it contributed: six tools with
  correctly compiled schemas, nine routes, and the route guards (405 / 400 / 200 / 500).
- `test/lock-state.test.mjs` pins both lock oracles against real output: the classic `false` the iPhone X
  printed **while its screen was locked** (which is why `false` never becomes "the device is unlocked"),
  the `00008110-...` device that answers the same key over the network, and the `passcodeRequired` JSON
  `devicectl` writes. The refusals are checked per channel too, so the classic one keeps its `43s` cost and
  the modern one does not borrow it.
- `test/modern-launch.test.mjs` pins the modern channel against the iPhone 12's real output: the
  `--console` argv, the container-copy argv with its domain pair, the app's own line recognized by name
  and pid (and a name like `App+Pro` staying literal instead of becoming a quantifier), the two
  witnesses and why the app's own line is the stronger one, and that a failed launch is not witnessed.
- `test/syslog.test.mjs` pins the live feed's decoding against lines captured byte-for-byte from the
  iPhone X: the emoji and the Chinese, the caret form that carries no dash (`\M^_` against `\M-p`, whose
  confusion silently eats three of a character's four bytes), a lone high byte reading as the replacement
  character rather than being dropped, an unrecognised escape surviving verbatim, the process name coming
  from the bundle, and `<Error>`/`<Fault>` being the only severity that paints a line red.
- `test/session-files.test.mjs` pins the cleanup policy as decisions about names and times: the launch
  stamp inside a console file's name beating its mtime, the keep-five rule, age overriding keeping, the
  one-hour boundary from both sides, and the three-way distinction that keeps a prune from being a
  danger — an ios-deploy UUID or this plugin's download versus macOS's own temporary directories, and
  one device's `fruitstrap` files versus another's. `test/prune-session-files.test.mjs` then runs the
  same prune against a real tree and asserts what survived as much as what went: `notes.txt` in the
  plugin's own directory, a two-minute-old session, another device's, and a marker-less directory all
  outlive it.
- `test/log-tap.test.mjs` pins the reader against the shapes a console file takes while it is being
  written: a partial line carried and joined to the next read, a Chinese line split mid-character by a
  byte boundary, `\r\n`, one line that never ends and must not be buffered without bound, and a file
  that shrank under the reader.
- `test/live-gemoy.mjs` drives the real tools against a project and checks a successful build, the
  log volume, warning classification, incremental reads, and the `-showBuildSettings` lookup.
- `test/thermal.test.mjs` pins the battery temperature against the two real monitor lines this was
  built on (3179 counts → 31.79 °C, 3519 → 35.19 °C), and against the things that are *not* samples: a
  connection error, a usage line, a truncated object, a sample with no `Temperature` at all — which
  must stay `null` rather than become zero and be averaged into the analysis. It pins the tag's shape,
  and it pins the reason the tag is applied after classification by asserting that classifying the
  tagged `note:` and `===` forms *would* demote them. The window analysis is checked on a synthetic
  climb (found, ~5 minutes, +3.5 °C), on a flat phone (no window), on cooling (not a window), and on
  both sides of the 0.3 °C threshold; the message counts are checked to list what fired inside a
  window and to keep the outside count that tells normal work from the cause.
- `test/probe-live.mjs` is the one check the unit suites cannot make: it builds its own fixture app (a
  window, a card, and a label that counts up ten times a second), installs and launches it on a
  **booted** simulator, and drives the panel's own routes against it. It asserts that the tree, the
  styles, the attributes, the layout, the pixels and an edit all come from the helper inside the app
  (`probe: true`) with the app never stopped — proved by the label's text having moved between two
  reads — and that a stop the user asked for is still read through the debugger. It boots nothing and
  changes nothing, and it skips with a message when no simulator is booted. Deliberately not part of
  `npm test`: it needs a simulator, an app, and a debugger attach.

The client test borrows `react` and `jsdom` from the deployment, so it expects the app at the
default `/Applications/DSH Desktop.app` path. The host half imports `@deepseek-ai/dsh-tools`, which
the running harness aliases for a mounted row rather than installing into the plugin. `test:mount`
therefore needs it resolvable — link the deployment's own copy, not a second install, or the module
instance under test is not the host's:

```sh
mkdir -p node_modules/@deepseek-ai
ln -sfn "/Applications/DSH Desktop.app/Contents/Resources/app/node_modules/@deepseek-ai/dsh-tools" \
  node_modules/@deepseek-ai/dsh-tools
```

`node_modules/` is gitignored, and the runtime never needs it.

## Security

The panel's routes are served by the profile's `webServer`, and the composition's own fence guards
them — the Host/Origin check that defeats DNS rebinding and cross-site calls, plus the browser
credential. On DSH 0.3 and later the host admits a request before a handler runs (a route with no
`auth` field is `required`), so the plugin asks nothing; on an older host it asks
`connection.requestRejection` first, and only if that exists. No bespoke trust logic lives here, so
it cannot drift away from the rest of the GUI.
