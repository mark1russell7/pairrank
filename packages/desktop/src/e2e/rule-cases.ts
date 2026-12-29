/** The cases that `built-rules.ts` gives to the built app, and that `index.test.ts` gives to the shared package. */

/** The addresses that a link of the page of the app goes to. */
export const WINDOW_TARGETS: readonly string[] = ["app://page/settings.html", "app://other/index.html", "https://example.com/", "file:///etc/passwd", "not an address"];

/** The addresses that a link of a site goes to. */
export const SITE_TARGETS: readonly string[] = ["https://a.example/next", "http://a.example/", "app://page/index.html", "file:///etc/passwd", "javascript:alert(1)", "not an address"];

/** The codes of Chromium for a failed load: a replaced load, two time limits, two refusals and three faults of the network. */
export const LOAD_CODES: readonly number[] = [-3, -7, -118, -27, -102, -105, -200, -999];

/** The event of a session at a download. */
export const DOWNLOAD = "will-download";
