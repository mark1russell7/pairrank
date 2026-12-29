# Roadmap

This file is the plan of pairrank. The tracker of the project mirrors it.

pairrank is a desktop app. It shows websites one at a time for tags. It also shows two websites side by side, and you pick the better one, under one tag or overall. The app keeps each pick in a local database and calculates the ratings from the picks.

## Decisions

- The log of events is the source of truth. The app calculates each rating from the log again, and does not keep a rating as the truth.
- Each scope has its own ladder. A scope is "overall" or one tag. An overall pick is a direct pick, not a mix of the tag ratings.
- The rating model is Bradley-Terry, on the scale of Elo (1500, and 400 points for odds of 10 to 1). Elo and Glicko-2 are also available, and a measure of the log-loss on picks that the fit did not see selects the model.
- The rating math is in `@mark1russell7/rigor-statistics`. The seeded random order of the viewer is in `@mark1russell7/rigor-generators`.
- The desktop app with Electron is first. The same interface also works in a browser with an `iframe`, for the sites that permit it.
- The import uses one standard format. An adapter changes each source into that format. The first adapter reads Chrome bookmarks.
- Bookmark folders do not become tags. The import wizard includes or excludes folders.
- General code moves to its home package (R26, R35 to R40). The app keeps only the code of pairrank.
- The template gets a preset for an Electron app, in a pull request of the template at the start of R10. The preset joins a React interface, a service host and a Node main process.

## Items

| ID | Item | Status | Needs | Summary |
| --- | --- | --- | --- | --- |
| R1 | Rating math | done | | Add Elo, Glicko-2 and Bradley-Terry with ties to `@mark1russell7/rigor-statistics`, in a pull request of that repository. |
| R2 | The repository | done | | Make the repository from the template, with CI. |
| R3 | The log of events | done | R2 | Define sites, tags, tag events, picks (A, B, tie, skip), hidden sites and scopes as pure data, with tests. |
| R4 | The store | done | R3 | Keep the log in SQLite (`node:sqlite`). Add only, and replay the log to get the state. |
| R5 | Ratings from the log | done | R1, R3 | Calculate one ladder for each scope, with an uncertainty. Select the model by the log-loss on held-out picks. |
| R6 | The standard input format | done | R3 | Define the format of a list of sites (URL, title, tags, source, date). Remove duplicate URLs at import. |
| R7 | The Chrome bookmarks adapter | done | R6, R10 | Read the Chrome bookmarks file. A wizard includes or excludes folders. The adapter shipped in #16. The profile search and the wizard shipped in #17. |
| R8 | The host | done | R4 | The procedures of the app over the store. The main process serves them to the interface through a message port. |
| R9 | The surfaces | done | R2 | One interface shows a site. The interface lays out the slots, and each adapter follows that layout. The contract is in `@pairrank/surfaces`. The first adapter, an Electron view, shipped with R10. R19 adds still pictures, and R21 adds an `iframe`. |
| R10 | The app shell | done | R8, R9 | Add the Electron preset to the template. Make the React interface (`@pairrank/ui`). Then make the desktop app (`@pairrank/desktop`): the log on disk, the procedures and one view for each site. |
| R11 | The tag run | done | R10, R12 | Show one site at a time. Keys set and clear tags. A run has a scope: the sites with no tags, each site, or the sites without a tag. An undo removes the last tag or hide. |
| R12 | Tags | done | R4 | Make, rename, merge, color, delete and find tags at each time. Give a key to a tag. The Look screen puts a tag on a site with its key. |
| R13 | The duel | done | R10, R5 | Show two sites side by side. Pick A, B, tie or skip, or hide a site. Pick under one tag or overall. An undo removes the last pick or hide. The desktop shell of R10 shows the screen. |
| R14 | The choice of pairs | done | R5 | Select the pairs with the least sure result and the sites with the fewest picks. Use a seed. The procedure is `pairrank.pair`. |
| R15 | Duel presets | done | R13 | Save a combined mode: a rule for the pairs, and a list of the picks that each pair asks. The duel asks the picks of a pair one after another. |
| R16 | The viewer | done | R5, R10 | The Sites screen filters the sites by a tag query with `and`, `or` and `not`. It orders them by date, title, one ladder or the mean over chosen tags. A list goes to the tag run. |
| R17 | The temperature of the viewer | done | R16 | A slider mixes an order by rating, from no mix to near random. A Gumbel draw for each site gives the Plackett-Luce law. "Shuffle again" draws again. |
| R18 | Hidden sites | done | R13 | Show the hidden sites, and restore a site. The Sites screen lists them with the reason of each hide. |
| R19 | The screenshot surface | done | R9 | When a view crashes, or a site refuses the view, the slot shows a still picture. The main process captures the site in a window off the screen. |
| R20 | Security scans in a private repository | done | | The template security scan fails in a private repository. A pull request of the template corrects it. |
| R21 | The `iframe` surface in a browser host | done | R9 | Show a site in an `iframe`, for a host with no Electron. The server reads the frame headers of a site before the load. A refusal shows in the slot. The surface `iframeSurface` is in `@pairrank/surfaces`. The browser host `@pairrank/web` serves the page, the procedures and the frame check on `127.0.0.1`. |
| R22 | Still pictures in the browser host | done | R19, R21 | The server of the browser host captures the still pictures with a headless browser of the system. The page sends a refused site to the capture, and the host takes the capture as an option (#41). The capture with a headless browser takes the render as an option (#43). `main.ts` starts the capture with `renderScreenshot` of `@procedures/browser`, and the browser check takes a real picture. |
| R23 | The lock and the tabs of a slot | done | R9, R21 | Each new site starts locked. A locked site cannot open a window. After its first load, it cannot go to another page. The first load ends at the first click in the page, or after 2 seconds with no load. Thus the redirects of a site go on. The slot tells what the lock stopped, and offers an unlock. An unlocked site can navigate. In the desktop app, a new window opens as a tab of the slot, with Back, Forward and "Return to the site". The lock does not stop a page change inside a single-page site. |
| R24 | Add this page | done | R23 | The bar of a slot adds the page of the open tab to the list, with its title and no tags. The host compares the addresses by their key, so a page that the list has shows "In the list". |
| R25 | A public site | done | R23 | A live demo of pairrank on GitHub Pages. It runs the code of the app in the browser on eight sample sites: the duel, the ranking of each model, and a hidden taste to compare with. |
| R26 | Use the homes that have the code | done |  | The app uses the functions that its home packages already have: the path check, the content types, the clock and the emitter. One search replaces two copies. The text of an error comes from `errorMessage` of `@mark1russell7/text` 0.0.5 (R38). |
| R27 | Schemas at each boundary | done |  | Each procedure checks its input with a `zod` schema. The schemas replace the four copies of `as`, which accepted each value. |
| R28 | A harder desktop app | done |  | The app refuses each download. Only a development run reads `PAGE_URL`. A still picture refuses the addresses of this computer and of the local network. |
| R29 | The model on the screen | done | R5 | On the Sites screen, an order by the ratings has a choice of the model. The default `best` uses the model with the lowest log-loss on the last picks of each ladder. The screen shows the log-loss of each model. |
| R30 | A cache of the ladders | done | R5 | The host keeps each ladder and each model test in an LRU cache of `@mark1russell7/collections`. A new event clears the cache, so a request between two events does not fit the picks again. |
| R31 | A bench of the pair choice | done | R14 | Simulated tastes measure the picks that each rule of the pairs uses to find the order. A test holds the rule of the app at 20 sites, over 200 duels. The section "The pair bench" gives the results. |
| R32 | Scale targets and a speed gate | active | R30, R35 | The section "Scale targets" gives the targets for each power of ten of sites and picks. The workflow `bench.yml` measures them with `@mark1russell7/rigor-bench`. The gate locks each rung that holds in 5 runs on `main`. The workflow starts on a pull request or by hand, so the 5 runs on `main` need a start by hand. |
| R33 | More tests | done | R26, R27 | The coverage of each package counts each source file, and CI holds a threshold for each measure. Unit tests of the views and the captures use a fake `WebContents`. Property tests with seeds of `@mark1russell7/rigor-generators` check the log and the import. |
| R34 | An installer and updates | dropped |  | An installer for Windows, and updates from GitHub Releases. Without a signing certificate, Windows shows a warning at the install. The workflow `desktop.yml` builds an NSIS installer for one user, installs it and starts the installed app with `--smoke`. A run by hand on `main` makes the release `desktop-v<version>`. `electron-updater` downloads a new release and installs it when the app closes. Each run mode uses one folder of data, and the log of an earlier development run moves into it once. Dropped on 2026-12-03: the installer and the code of the updates are on `main`, and no goal needs a release at this time. No release proved an update. It comes back when a goal needs a release that installs and updates. |
| R35 | The ranking engine in rigor-statistics | done | R1 | The ladders, the choice of the model and the choice of the pair use `fitRatings`, `selectRatingModel` and `choosePair` of `@mark1russell7/rigor-statistics`. |
| R36 | A random order in rigor-generators | done | R17 | The mix of the viewer uses `plackettLuceOrder` of `@mark1russell7/rigor-generators`, with a log-weight from a Vex program for each site. |
| R37 | Still pictures as bytes | done | R22 | `renderScreenshotBytes` of `@procedures/browser` 0.55.2 gives a screenshot as bytes. The browser host writes no temporary file. |
| R38 | Word forms in text | done |  | `@mark1russell7/text` 0.0.5 gives the count of a noun ("1 site", "2 sites"), the word search and the text of an error. The app deletes its copies and their TEMP note. |
| R39 | One rule for the lock | done | R23 | The lock and its quiet time are one state machine as data, with `@mark1russell7/algebra`. The machine is in `packages/surfaces/src/lock.ts`. The `iframe` surface and the desktop views use it. |
| R40 | Homes for three general parts | done |  | The bookmark reader and `isLocalName` come from `@procedures/browser` and `@procedures/http`, and the app deleted its copies. The event log comes from `@mark1russell7/sqlite`, and the app deleted its copy. The safety rules of the Electron windows and views come from `@mark1russell7/desktop`, and the app deleted its copies. A test loads the built app and compares its rules with the package. |
| R41 | Captures stay off the local network | done |  | The capture filters each request, also each redirect and subresource, by its resolved address. Thus DNS rebinding cannot reach a local address. `publicCapture` of `@pairrank/host/pictures` holds the policy for the two hosts. The proxy is in `@procedures/http` 0.77. The checks of the two hosts load pages that ask for a local server, and no request reaches it. |
| R42 | The 10,000-site rung holds | later | R32 | In the first run at 10,000 sites, a duel step took 1.1 s and the Sites screen took 2.1 s. In 21 later runs, the rung was within its limits (see "Scale targets"). Each pick clears the cache of the ladders, so the next pair needs a new fit over all picks. A fit that starts from the last ratings, or a pair from the last ratings, can make the rung hold. |
| B1 | Sites load, then disappear | done | | The screen of each site had no height, so the app hid the view after each load. A layout check in CI holds the fix. |
| B2 | A race in the duel tests | done | | The tests read the slots before React gave them their sites. The tests wait for the pair that the screen names. A slow run of the tests holds the fix. |
| B3 | A failed write kept its events in the state | done | | A write that fails after its checks rolls back the file. The state kept the events of the write, so the screens showed them. After a failed write, the store replays the file. |
| B4 | Page zoom moved the site views off their slots | done | | The page sends the box of each slot in CSS pixels. The views are in the pixels of the window, so at a zoom they missed their slots. The main process scales each box by the zoom of the page. The layout check in CI zooms out with the menu and holds the fix (#38). |
| B5 | A fast second press of a tag key added the tag again | done | | The key handler read the tags of the view before the last write. Thus a second press before the view changed added the tag again, and did not remove it. The Look screen keeps the state of each write in flight, and the handler reads the values of the last render. A test holds it. |
| B6 | The desktop check of a click missed the link | done | R23 | The check clicked the link right after the load of the page. Chromium ignores input before the first paint, so the click did not count. The check waits for two frames, and proves the click came before the quiet time. |
| B7 | The window of the app stayed hidden | done | | The window shows at the first paint of its page. A fault of the GPU process can stop that paint, so the window stayed hidden. After 4 seconds with no paint, the window shows all the same. The terminal names each helper process that stops. |

## Scale targets

The ladder of the host is in `packages/host/src/bench/scale.ts`. Each rung has 20 sites for each tag and 10 picks for each site. A budget is the largest median time of one step, in milliseconds.

| Rung | Sites | Picks | Start | Duel step | Sites screen |
| --- | --- | --- | --- | --- | --- |
| 100 sites | 100 | 1,000 | 1,000 | 100 | 100 |
| 1,000 sites | 1,000 | 10,000 | 1,000 | 100 | 300 |
| 10,000 sites | 10,000 | 100,000 | 3,000 | 300 | 1,000 |

- **Start:** the store opens its SQLite file and replays the log, as when the app starts.
- **Duel step:** the host writes one pick, then it chooses the next pair. The person waits for this after each pick.
- **Sites screen:** the Sites screen in its default order, the overall ratings with the best model by test.

The limits come from the time that a person waits. A reply in 100 ms looks instant, and a reply in 1 s keeps the flow of the work. Few people keep 10,000 sites, so that rung gets more time.

- The workflow `bench.yml` measures each rung in its own job. Each step starts in a fresh process, with an A/A pair of the same build, for 12 rounds.
- The data is synthetic: seeded sites, tags and picks of a hidden taste on the scale of Elo. The procedures, the SQLite file and the processes are real.
- The medians of the two arms can differ by more than a quarter of the limit. Then the run is too noisy, and the budget cannot decide.
- The rungs start open, so they only report. After 5 CI runs, the gate locks each rung that holds. A locked rung that does not hold fails the check `Bench OK`.

The first CI run (#77) gives these medians, in milliseconds. The A/A medians differ by 11 ms or less.

| Rung | Start | Duel step | Sites screen |
| --- | --- | --- | --- |
| 100 sites | 14 | 7 | 18 |
| 1,000 sites | 48 | 64 | 138 |
| 10,000 sites | 515 | 1,116 (beyond) | 2,110 (beyond) |

In that run, the 100-site and 1,000-site rungs held.

The rungs are not locked, because the lock needs 5 runs on `main`. On 2026-12-29, `bench.yml` had no run on `main`: each of its runs was for a pull request.

From 2026-12-23 to 2026-12-29, 21 runs for pull requests measured the rungs, from [the first](https://github.com/mark1russell7/pairrank/actions/runs/51273311694) to [the last](https://github.com/mark1russell7/pairrank/actions/runs/52498579314). Each measure of each rung was within its limit in all 21 runs. The table gives the lowest and the highest median of the two arms, in milliseconds.

| Rung | Start | Duel step | Sites screen |
| --- | --- | --- | --- |
| 100 sites | 9 to 14 | 4 to 8 | 11 to 19 |
| 1,000 sites | 42 to 73 | 11 to 19 | 34 to 58 |
| 10,000 sites | 336 to 730 | 87 to 236 | 263 to 564 |

Thus the 10,000-site rung also held in these runs.

## The pair bench

The bench is in `packages/host/src/bench/pairs`. A simulated person has a hidden taste over a list of sites. A rule shows two sites, and the person picks one. The duel ends when 9 of 10 pairs of sites are in the order of the taste.

The bench counts picks, not time, so a seed gives the same count again. The table gives the geometric mean of the picks. The range is 2 standard errors on each side of the ratio to the rule of the app.

| Sites | Duels | Rule of the app | Other rule | Picks of the other rule | Ratio |
| --- | --- | --- | --- | --- | --- |
| 20 | 200 | 213.6 | random pairs | 271.9 | 1.27 (1.15 to 1.41) |
| 20 | 200 | 213.6 | 8 candidates | 209.5 | 0.98 (0.89 to 1.08) |
| 50 | 48 | 809.6 | random pairs | 960.5 | 1.19 (1.05 to 1.34) |
| 50 | 48 | 809.6 | 64 candidates | 748.4 | 0.92 (0.82 to 1.04) |

- **The rule of the app stays.** It needs fewer picks than random pairs, and no other rule in the table is clearly better.
- **The gate:** the test `gate.test.ts` fails when the mean at 20 sites is above 242 picks. Random pairs fail it.
- **The full search:** at 8 and 12 sites, the duel needs the same picks with and without it, within the noise. Its value is that no recent pair comes again. Thus the bench gives no reason to change `PAIR_FULL_SEARCH`.
- **The sparse fit:** at 300 sites, 27 of 30 choices are the pair of the dense fit. The other choices keep 98.7% or more of the information.

To compare the rules again, start `node packages/host/src/bench/pairs/run.ts --sites 20 --seeds 50`.
