/**
 * Feature switches. To turn a feature back on: set its switch to `true`, then rebuild (`npm run build`, or
 * `npm run package` for a new .vsix). Nothing else needs to change — all of a switched-off feature's code is kept.
 * Every place a switch is used is marked with a `FEATURE: <name>` comment, so `grep -rn "FEATURE: profile" webview/src`
 * lists them all.
 */

/**
 * Column profile: the "Profile" side-panel tab, "Profile column" in the column header menu, and clicking a column
 * name in the Overview to open its profile.
 *
 * Switched off on 2026-12-07 to keep the extension light: opening a profile on a column with many different values
 * froze the grid for 2.5–3 s on a 44 MB file. It costs nothing while off (the bundler drops it).
 *
 * Its code: webview/src/csv/profile.ts (the statistics), webview/src/panels/ProfilePanel.tsx (the panel),
 * test/profile.test.ts (tests, still run while switched off), styles `.pf-*` in webview/src/ui.css.
 */
export const PROFILE_ENABLED = false;
