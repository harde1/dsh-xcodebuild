/**
 * Open the selected project in Xcode.
 *
 * The panel already knows which project it is about (a `.xcworkspace`, a `.xcodeproj`, or the
 * directory of a Swift package), so opening it is one `open -a Xcode <path>`. Two things are
 * deliberate:
 *
 * - **The path is an argument, never a command line.** `open` is spawned with an argv array, so a
 *   directory with a space or a Chinese name in it (`蜜语-Dev`) needs no quoting, and a name that
 *   looks like a flag cannot become one — `open` is given the path after `--`.
 * - **A refusal says what it means.** `open` answers a missing app with `Unable to find
 *   application named 'Xcode'` and a missing path with `The file … does not exist`; both are
 *   things the user can act on, and a bare exit code is not.
 *
 * Opening a project the user already has open in Xcode just brings its window forward, so there
 * is nothing to check beforehand.
 *
 * @module dsh-xcodebuild/open-xcode
 */

/** The application `open -a` is asked for. A name, so the system's selected Xcode is the one used. */
export const XCODE_APP = 'Xcode'

/**
 * The command that opens a project in Xcode.
 *
 * @param {string} location - the `.xcworkspace`, `.xcodeproj`, or package directory to open.
 * @returns {string[]} argv for `open`.
 */
export function openXcodeArgv(location) {
  return ['open', '-a', XCODE_APP, '--', String(location)]
}

/**
 * Turn the outcome of `open` into one sentence the panel can show, or null when it worked.
 *
 * @param {{exitCode: number, stdout?: string, stderr?: string, timedOut?: boolean}} result - what `open` did.
 * @param {string} location - the path it was asked to open.
 * @returns {string|null} what went wrong, or null on success.
 */
export function openXcodeFailure(result, location) {
  if (result.timedOut === true) return 'Xcode did not answer in time'
  if (result.exitCode === 0) return null
  const said = `${result.stderr ?? ''}\n${result.stdout ?? ''}`.trim()
  if (/Unable to find application named/i.test(said)) {
    return 'Xcode is not installed, or is not where macOS can find it: install it from the App Store, or run `sudo xcode-select -s /Applications/Xcode.app`'
  }
  if (/does not exist|No such file/i.test(said)) return `${location} no longer exists`
  const line = said.split('\n').find((entry) => entry.trim() !== '')
  return line === undefined ? `open exited ${String(result.exitCode)}` : line.trim()
}
