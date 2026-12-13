# Dubai Real Estate Atlas: lessons learned

**Last updated:** 2026-11-20 (Kuwait time)

What went wrong or surprised us while building the site, what it taught, and the rule we now follow.
Grouped by topic; newest lessons are mixed in where they belong. The decisions themselves are in
[DECISIONS.md](DECISIONS.md).

## Data and sources

- **Check what a source's labels really mean.** Dubai Data calls every bedroom row "apartments", but in villa communities its 3+ bedroom rows are mostly villas (Al Furjan: 652 four-bedroom rentals, 68 four-bedroom sales). A cross-check gap that looked like a broken import was a definition difference. *Rule:* compare like with like (studios to 2 beds against an apartments-only source) and say on the page when a figure may mix home types.
- **One map, one measure.** When the older districts arrived with per-unit medians only, "All units" mixed two measures and coloured them together. *Rule:* the map starts on 1-bedroom, the one measure every area has; per-unit-only areas appear only with a unit picked.
- **Before guessing a location, look in the sources you already have.** Al Aryam and Al Waha Villas looked unplaceable, but Dubai Data records the DLD area each community lies in, and the Municipality has an official point for that area. OpenStreetMap independently agreed. *Rule:* never guess coordinates; a point comes from an official or checked source, or the area stays listed as unplaced and the freshness check says so.
- **One source, two shapes.** Dubai Data's weekly export has a `share_in_top_area` column; the files rebuilt from its live pages didn't, so the rule placing Al Aryam and Al Waha Villas worked in the test run (export files) and failed in the next daily pull (live files). *Rule:* when a rule depends on a column, check every path that writes that file, and test against the live shape.
- **Places in Dubai are often tagged in Arabic only.** OpenStreetMap had "فيلات الواحة" (Al Waha Villas) and the English name check rejected it. *Rule:* ask for and compare English names too.
- **A site may block a country, not a person.** data.dubai's sign-up page rejects visitors from outside the UAE (seen from Kuwait and from GitHub's US servers), while its API host is reachable. *Rule:* ask the publisher (we wrote to Digital Dubai support); no VPN, no workarounds.
- **Public APIs rate-limit shared addresses.** Wikimedia answered "too many requests" to the sandbox's shared address after two queries. Visitors' browsers each make one request when they open a breakdown, so the site is fine. *Rule:* fetch on demand, once per point per visit, and show nothing rather than an error when there is no answer.
- **Coverage varies.** Commons has many photos around the Marina and almost none in newer communities (Arjan returns racetrack diagrams). *Rule:* filter to real photos and let the Google links carry areas without free photos.

## Pipeline and workflows

- **The data branch save has two lists.** `PAGE_FILES` (which files trigger a redeploy) and `GENERATED` (which files are copied at all). `outlines.json` was added to the first only, so the build wrote it and the save left it behind. *Rule:* a new generated file goes in `GENERATED`; if the page loads it, in `PAGE_FILES` too.
- **New data fields arrive with the next build, not the merge.** The sale price view needed per-bedroom sale prices in the data; the page deployed at once, but the data branch still held the old files, so the view was empty and the browser check failed in CI until the data was rebuilt. *Rule:* when a change adds a data field, run a rebuild ("Place unplaced areas" rebuilds and redeploys) right after merging, then rerun Tests.
- **Run the real job after changing it.** Recording failed look-ups as rows without coordinates passed the unit tests but failed the data check that runs inside the job, which would have stopped the daily pull from publishing. It was caught only by running the placement job by hand. *Rule:* after changing a collector, run the workflow once and read its log.
- **Scheduled workflows don't always run.** The weekly geocode job ran once and then missed its schedule, and GitHub turns off quiet schedules after 60 days. *Rule:* every scheduled workflow re-enables itself; important steps also run inside the thrice-daily pull; a freshness check fails loudly when something stops.
- **Never let a bad run shrink the site.** *Rule:* a build more than 30% smaller than the last is not published; the old files stay live.
- **GitHub Actions details that bit:** `$GITHUB_OUTPUT` takes only `key=value` lines; a `run:` line containing `: ` needs a block scalar (`run: |`); `pipefail` with `tee` hid the real exit code; a save step that mirrored the folder deleted files it didn't regenerate (it now only adds and updates); a cherry-pick retry needs a committer identity.
- **Data on its own branch.** Generated data on `main` made history unreadable and triggered deploys. *Rule:* generated files live on the `data` branch; `main` holds code and hand-kept inputs.

## Map and labels

- **Merging hides places.** International City and Warsan vanished into group labels, which looked like missing data. *Rule:* small groups come apart when there is room, groups name their busiest area, and the browser check confirms International City is named at zoom 13.
- **Fitting the whole city on load merged labels into a few blobs.** Reverted. *Rule:* start at a fixed view where labels read; "All Dubai" is a button.
- **A "move it or merge it" loop with a round limit can starve.** Labels under the phone's view bar and credits stayed there because the first stuck label (a big group against the legend) never got free and used every round, and whatever was left over was returned as it was. *Rule:* every stuck label gets its turn; a merge only counts if the merged label is clear; the last resort is hiding, never drawing under a control. Check every view at phone widths, not just the opening one, and compare only the part of a label the map doesn't clip.
- **Controls appear late.** The language button appears only when the vector map loads, after labels were placed, so one label sat under it. *Rule:* re-place labels when a control appears; tests check no label sits under a control.
- **Picture tiles can't change language.** OpenStreetMap's tiles print names as tagged locally. *Rule:* vector tiles when names must be chosen; keep the picture tiles as a fallback.
- **Arabic on a WebGL map needs the right-to-left text plugin**, or letters come out unjoined and reversed.
- **Library versions matter.** MapLibre 6 ships only as ES modules; the Leaflet plugin needs the classic build, so we use MapLibre 5.

## Interface

- **A tint depends on what's under it.** A 30% blue tint on a dark card reads grey-brown, not blue. *Rule:* price labels are light cards in both themes, so a price looks the same as its key colour everywhere.

- **A brand colour on a price reads as a price.** Oxblood group labels looked like a seventh, off-key price colour. *Rule:* anything that shows a price takes its colour only from the price key; mark other differences (groups) with shape or outline.

- **Measure before redesigning.** Every layout change started from pixel measurements (where the filters end, how wide the pop-up is) and was checked the same way after. The phone pop-up was 351 px wide on 320 px screens; we only knew because we measured.
- **Browsers cache stylesheets across deploys.** The owner saw a new page with an old stylesheet (a squashed rent check). *Rule:* every page asset carries `?v=__BUILD__`.
- **`display:grid` beats the `hidden` attribute.** *Rule:* every component that sets `display` also has a `[hidden]{display:none}` rule.
- **Re-rendering a Leaflet pop-up wipes what was added to it.** `popup.update()` and `setContent` replace the DOM. *Rule:* add to pop-up content once, after other handlers (a microtask later), and keep references to elements rather than looking them up again.
- **A label can be merged when you fly to it.** "Marina" flew the map there, but its label was part of a group, so nothing opened. *Rule:* if the area's own label isn't on the map, open its breakdown at its point anyway.
- **Letter-by-letter animation and letter-spacing break Arabic** (letters must join). *Rule:* no split-text animation and no letter-spacing in Arabic.
- **Placeholders get cut off on narrow fields.** *Rule:* keep examples short; check at the narrowest width.
- **Never show made-up figures**, even in a share image. *Rule:* the share image shows features, not prices.
- **Don't copy from Google Images.** The photos belong to their photographers and Google's terms forbid it. *Rule:* link out to Google; show only freely licensed photos, credited.
- **Leaflet draws controls above pop-ups, and its pan margin is 5 px.** A pop-up opened near the buttons hid under them. *Rule:* set the pop-up's pan padding from the measured controls and legend, and test a pop-up opened beside them.
- **A table column for a secondary label costs the figures.** The DLD area column plus `nowrap` pushed the numbers out of view in the narrow side column. *Rule:* secondary labels go as a small second line; only numbers stay unwrapped.
- **Estimated label widths drift from drawn ones.** Character-count and canvas estimates missed the real fonts by 10+ px, so labels overlapped once names got longer. *Rule:* measure label boxes from a hidden label with the same styles, attached only while measuring (a probe left in the page was counted as a label by tests and keyboard focus).
- **Two controls for one job confuse more than they help.** Two language switches, two view pickers and two area searches looked alike and did nearly the same thing. *Rule:* one control per job; a second entry point only when its scope is visibly different (the table finder filters only the table).
- **`display:flex` beats the `hidden` attribute.** A `.field{display:flex}` rule kept a hidden field on screen. *Rule:* the page has `[hidden]{display:none!important}`.
- **Fixing labels after placement fails in crowded places.** Sliding edge labels back in after merging found no free spot, because neighbours had filled it. *Rule:* put constraints (inside the map) into placement from the start, so merging accounts for them.
- **A control's choice must not split in two.** The rent check's own Home list drifted from the map's picker after the controls were merged once. *Rule:* when two places show the same choice, they share one state (`setMapHome`, `atlas:home`).
- **Labels placed only on zoom drift under buttons after a pan.** *Rule:* place them again after every move, except while a breakdown is open (redrawing closes it).
- **A test that runs at one moment misses the others.** "No label under a button" was only checked after "All Dubai", while labels hid under the bar at page start on phones. *Rule:* check layout invariants at the start of every run, in every language.
- **Data spelling leaks into the interface.** All-capitals names from the source looked like shouting. *Rule:* normalise for display (`T.place`), never for search or storage.
- **Size rules for one screen width can fight later additions.** A phone rule fixed the zoom buttons' width, so a new "Near me" button was clipped. *Rule:* fix only the dimension that matters (height for touch); let width follow the content, and test that no button's text overflows.
- **Critique rounds reach diminishing returns.** After four rounds the findings were small. *Rule:* count which features are used, then cut or improve based on that.
- **Panning can't fit a card taller than the space.** Pan margins kept short breakdowns clear, but a full one was taller than the map's clear area, and photos made it grow after opening. *Rule:* cap a pop-up's height at the clear space, re-fit after any content that loads later, and test the tallest content on short windows.
- **A source that replaces its figures erases the past.** Dubai Data's medians are overwritten each publication. *Rule:* keep our own dated snapshot of what we publish; history can't be rebuilt later.
- **A total-size guard misses single bad figures.** *Rule:* also compare each figure with the previous publication, and mark big jumps visibly instead of silently publishing them.
- **The session can't always reach the live site.** The session's network refused github.io, so the live files couldn't be fetched directly. *Rule:* verify a deploy through the Actions API (each job's result) and the data branch's latest commit, and say plainly when the live page itself wasn't checked.
- **A new data field isn't live until the data is rebuilt.** *Rule:* after merging, start the pull (or "Place unplaced areas") by hand, wait for its deploy job, then rerun Tests on the rebuilt data branch.
- **Escaping inside heredoc scripts bites.** A `rstrip('\\n')` written through a shell heredoc stripped the wrong characters and left a stray blank line. *Rule:* in generated edit scripts prefer plain string replacement and check the diff.
- **A name rule must look at the right name.** Flagging areas by their DLD areas' names caught Downtown Jabal Ali, a residential community inside an industrial DLD area. *Rule:* check a heuristic against the real data before shipping it, and prefer the narrowest field that carries the meaning.
- **Anything shown on the page that changes every run means a deploy every run.** *Rule:* keep run-by-run bookkeeping (run logs) off the page files; report it in run summaries and alerts instead.
- **A workflow's new permission is only proven by running it.** The freshness check gained `issues: write`; a missing permission would only show when a real problem appeared. *Rule:* after changing a workflow's permissions or secrets, run it once by hand and read its result.
- **Ask the remote, not memory, what exists.** The open-items list named work branches to delete that had only ever existed locally. *Rule:* list remote branches (`git ls-remote --heads origin`) before writing them down for the owner.
- **Showing a problem to the owner fixes it faster than an email.** Al Twar Fifth sat in an email warning for days; one look at the status page's list brought the missing name. *Rule:* every issue only a person can fix appears on the status page under "Needs you", with what to do.
- **When automation runs out, ask for local knowledge.** Every source missed Al Twar Fifth; the owner knew it as "Al Twar 5", and one more search spelling placed it. *Rule:* for an area that can't be placed, ask for other names it goes by before asking for coordinates, and teach the look-up the pattern (here: ordinals as numbers) so it helps the next area too.
- **A bounding box is not a boundary.** "Dubai's box" took in Sharjah and Ajman, so 14% of the places were in another emirate. *Rule:* filter by official boundaries (Dubai Municipality's outlines) when a place must be in Dubai; use boxes only to narrow a search.
- **Crowd-sourced tags need a sense check.** OpenStreetMap's holiday-flat tag sat on staff housing and residential towers. *Rule:* check a new tag-based source by eye against the names before counting it, and filter what's clearly something else.
- **A number in a price's place gets read as a price.** *Rule:* a figure that isn't money says what it counts in the figure itself.
- **"Free" APIs can need a card to go live.** LiteAPI's free account only gives a sandbox key; the live key needs a payment card authorised for bookings made with the key. *Rule:* before recommending a source, check what its live access requires (card, fees, booking liability) and say so up front.
- **An owner's "no" is not an open task.** *Rule:* when the owner declines something, take it off "Needs you" and record the choice, so the status page doesn't keep asking.
- **A mock-up is a shape, not a palette.** The dial mock-ups were navy; the site is oxblood, ivory and gold with blue prices. *Rule:* take the layout and behaviour from a mock-up, the colours from the design system.
- **An SVG gradient on a growing arc stretches with it.** With the default bounding-box units, a short filled arc showed the whole light-to-dark range. *Rule:* give gauge gradients `userSpaceOnUse` so colour matches position.
- **A test can encode a request the owner later reverses.** The collaborator's status-page check expected the LiteAPI key under "Needs you"; after the owner skipped it, that check had to flip, not be deleted. *Rule:* when the owner changes course, update the tests that captured the old intent so they guard the new one.
- **Third-party widgets: load on request.** A partner's price panel brings its scripts and maybe cookies. *Rule:* nothing from a partner loads until the visitor taps for it, inside a sandboxed frame, and the page never stores the partner's prices.
- **Project-wide test rules catch new code too.** The tile-referrer rule failed on a new iframe's referrer policy. *Rule:* run the whole suite after adding any network-facing element, not just the new checks.
- **Partner widgets come in different shapes.** Some programmes give an https link or iframe, others a script snippet. *Rule:* build the slot around "load on tap, sandboxed, never stored", and adapt it to the code the owner actually brings rather than guessing the format in advance.

## Accessibility

- **Brand colours aren't always text colours.** The brand taupe and gold fail 4.5:1 as small text on cream. *Rule:* compute contrast before applying a palette; keep the brand shade for lines and fills and use a deeper shade of the same hue for text.

- **axe found what we missed:** a label's spoken name not matching its visible text, a table that couldn't be scrolled by keyboard, a low-contrast dark-mode button. *Rule:* axe on every push, in light, dark, Arabic and the narrowest screens.
- **axe can't measure text on a gradient.** *Rule:* contrast on shaded labels is checked by hand and the colours are recorded.

## Testing

- **Don't depend on outside services in tests.** Tests serve a stand-in map style, stand-in Commons answers and a tiny image, so they test our code, not someone else's uptime.
- **Animations need time in tests.** Leaflet fades a pop-up out over about 200 ms before removing it. *Rule:* wait for the state, or past the animation, before checking.
- **Test helpers can shadow framework names.** A unittest helper called `run` replaced unittest's own method.
- **A sandbox isn't the internet.** The session's network blocks most hosts, Node's `fetch` ignores the proxy that Chromium uses, and Wikimedia rate-limits the shared address. *Rule:* ask for the exact host when a real answer is needed (the owner approves each), otherwise use stubs; never present a sandbox limit as a site problem.

## Working practice

- **A request is finished when it is merged, deployed and checked live** (Tests and Deploy green), and recorded in the docs.
- **Chained shell commands stop at the first failure.** A failed `git checkout -b` skipped the edits after it; the commit then had nothing in it. *Rule:* check that a change was actually written before committing.
- **Some actions belong to the owner.** Deleting branches and anything irreversible are not done from a session; they are listed for the owner instead.
- **Keep personal details out of a public repo:** write "the owner", never names, emails or support case numbers.

## Animating the map's size (18 Nov 2026)

- **Problem:** the first panel animation tweened the grid column and resized the map (Leaflet `invalidateSize` + MapLibre canvas) on every frame; on real screens the whole page jittered.
- **Rule:** never resize or re-lay out the map during an animation. Resize it once, then move things with transforms only (the panel slides over the map, the map slides by the distance its centre moves). Re-place labels after the motion ends. Measure: one map `resize` event per toggle.

## Counts that add up (18 Nov 2026)

- **Problem:** the first Hotels build passed hotel counts as label values but left each area's weight (`n`) as its contract count; `RentLabels.place` with `sum` adds the weights, so a group label read "25,413 hotels" when the city has 975.
- **Rule:** in a view where groups add up (`sum`), the weight is the thing being counted. The browser check now fails if any hotel label is larger than the total.

## Room for a card (18 Nov 2026)

- **Problem:** the map flew to an area using a guessed padding, then opened its breakdown; the real card was taller than the guess and hung from the middle of the area, so it covered it.
- **Rule:** measure, don't guess. Open the card, read its size (or the sheet's), then fit the map into the space that is actually free; refit when the card's content grows.

## Test keys give test prices (18 Nov 2026)

- **Problem:** LiteAPI's sandbox key answers with made-up rates that look real.
- **Rule:** a collector checks the answer says it is live (`sandbox` false) before saving anything a visitor will read as a fact; test answers stop the run and say which key to use.

## A source that only logs is invisible (19 Nov 2026)

- **Problem:** DET's hotel figures failed on every pull, and each pull waited about 4 minutes for the timeout, but the collector only wrote to the log, so the status page, the run log and "Needs you" never showed it. A review of "are hotel prices being pulled?" was the first time anyone saw it.
- **Rule:** every collector records its state in `state.json` (`state.set_status`) on every outcome, including "waiting for a key"; a source that changes monthly is asked at most daily with a short wait; tests point `store.DATA` at a temporary folder, so they never touch the loaded data.

## A "never shrink" guard can freeze stale data (19 Nov 2026)

- **Problem:** the hotel price collector refused to save when fewer hotels had a price than before, so prices that had aged out (older than 10 days) were kept forever, shown as current.
- **Rule:** guard against the cause of a bad shrink (here: far fewer places matched), not the count itself, when dropping old figures is intended; and let the page hide figures past their age on its own.

## Test data must pass the collector's own filters (19 Nov 2026)

- **Problem:** the holiday homes test built 400 fake hotels at latitude 25.45, outside Dubai's map box, so the collector dropped them, saw a "short list" and stopped; four tests failed for a reason that had nothing to do with what they checked.
- **Rule:** fake records sit inside every filter the code applies (map box, kinds, dates) unless the test is about that filter; when several tests fail at once, read the collector's log line first.

## Quotes inside translated text break the key check (19 Nov 2026)

- **Problem:** a status message written as `T("Read the pull's \"Hotel prices\" step…")` passed in the browser, but `tests/i18n.test.mjs` read the key with its backslashes and reported it untranslated.
- **Rule:** no escaped double quotes inside `T()` text; drop the quotes or use single quotes with `\'`, and run the page tests after adding strings.

## Tests that assume data is absent break when it arrives (19 Nov 2026)

- **Problem:** the DET dial test assumed no hotel had a price; once real prices were loaded into `./data`, the page (rightly) showed prices instead and the test failed.
- **Rule:** a browser check that depends on a file being missing stubs it as missing (`page.route(... 404)`); the same for a file it depends on being present.

## A check that ran is not a check that passed (19 Nov 2026)

- **Problem:** the hotel check workflow went green after the Xotelo change, but its log showed it never priced anything: OpenStreetMap hadn't answered, so there was no places list to price.
- **Rule:** read what a check printed, not just its colour; when its input was missing, prove the change another way (here, the real pull with the saved list) before reporting it works.

## A check that passes on nothing (19 Nov 2026)

- **Problem:** the nightly budget check set AED 300 a night; every stand-in price was higher, so no area was kept, and "every kept area is under budget" was true of an empty list. The check passed without testing anything.
- **Rule:** a filter check also asserts that something was kept and something dropped; derive the threshold from the data (here the median), never a fixed number.

## Read a pop-up after it has opened (19 Nov 2026)

- **Problem:** a check opened a second hotel's card and read `.leaflet-popup-content` at once; Leaflet was still fading the first card out, so the check read the old text and failed, though the page was right.
- **Rule:** close the open pop-up first, wait for the new one (a few hundred ms), and read the newest pop-up, not the first match.

## "The first priced place" changes when a source is added (19 Nov 2026)

- **Problem:** a card check used `HOTELS.find(h => h.price)`; once Google prices joined Xotelo's, the first priced hotel was a Google one, whose card has no "Average" line, and the check failed.
- **Rule:** a check picks its subject by the property it is about (`h.src === 'xotelo'`), not by order.

## A bot checkpoint is a "no", not a puzzle (19 Nov 2026)

- **Problem:** Best Time To Book was offered as a free price API, but every request (its docs and its API) got a "verify you are a browser" page (HTTP 429).
- **Rule:** a source that blocks automated requests is not usable; record it as such (decisions) and move on. No headless-browser or CAPTCHA workarounds (CLAUDE.md).

## Checking a source needs it allowed in the session (19 Nov 2026)

- **Problem:** the first attempts to read the sources' pages failed with "host not found": the session's network only reaches allowed hosts, so nothing could be judged.
- **Rule:** when a source must be checked, ask for its exact hosts to be allowed (the environment tools), then verify coverage, limits and terms from its own pages before building; GitHub's runners reach the open internet, so the collector itself doesn't need this.

## Leaflet sizes every link in its bars (20 Nov 2026)

- **Problem:** the Metro button, moved into the map's top-right bar, stayed 30 px wide with "Metro" spilling over the place-names button: the bar has Leaflet's `leaflet-bar` class, and `.leaflet-touch .leaflet-bar a` fixes every link's width and height.
- **Rule:** a link inside a Leaflet bar needs a rule at least as specific as Leaflet's (`.leaflet-touch .viewSw a.metroBtn`) setting `width:auto`; measure the element in the browser rather than trusting the stylesheet.

## A section in a centred column shrinks to its content (20 Nov 2026)

- **Problem:** on phones the area check sat narrow and centred: its parent (`.pane`, `display:contents`) left it a flex child of a centred column, so it took its content's width and auto margins.
- **Rule:** a full-width section on phones gets `align-self:stretch; width:100%`; when something looks centred, measure its box and its parent's display before adding padding.

## Duplicate translation keys win silently (20 Nov 2026)

- **Problem:** twice a new string ("Dubai Real Estate Atlas", "median sale price AED {v}") was added to `i18n.js` though it already existed; the object literal keeps the last one, so an older translation was quietly replaced and the tests stayed green.
- **Rule:** before adding a key, `grep -c "'<key>':" assets/app/i18n.js`; after adding, the count must be 1.

## A Pages deploy can fail on its own (20 Nov 2026)

- **Problem:** a merge's Deploy run failed in GitHub's `deploy-pages` step though Tests passed and the build step succeeded.
- **Rule:** when only the publishing step fails, re-run the failed job once before looking for a cause in the code; say so in the report.
- **Also (24 Nov):** re-running only the failed deploy job fails with "Multiple artifacts named github-pages"; re-run the whole workflow run instead.
- **Then (24 Nov, third time in a day):** "No artifacts named github-pages" right after the upload: GitHub's list lags. `pages.yml` now waits 45 s and deploys a second time when the first try fails (every deploy reuses it).

## A rolling counter's text is every digit (20 Nov 2026)

- **Problem:** a check read the contracts figure's `textContent` and got "1.2e58": the odometer draws a strip of digits for each place.
- **Rule:** tests read a counter's `aria-label` (the number as spoken), never its text.

## A link that opens late data must wait for it (20 Nov 2026)

- **Problem:** a shared hotel link has to open a card whose data (hotels, prices) loads after the page; opening it at start found nothing, and the check itself first ran before prices were in.
- **Rule:** `openFromURL` retries for up to 12 s and gives up quietly; checks wait for the data (`waitForFunction`) before asserting; a consumed `?open=` is dropped from the address so it doesn't reopen later.

## An overlay on the map must beat Leaflet's controls (20 Nov 2026)

- **Problem:** the 3D view covered the map at z-index 800, but Leaflet's zoom bar (z-index 1000) stayed on top of its Back to 2D button, so it couldn't be clicked; only a browser click (not a scripted one) showed it.
- **Rule:** anything drawn over `.mapWrap` goes above 1000, and checks press its buttons with a real click (`page.click`), not `el.click()`.

## Building outlines with parts are flagged, not removed (20 Nov 2026)

- **Problem:** in 3D the Burj Khalifa was a fat block: the tiles carry both a tall building's tiers and its full outline, and the outline was raised too.
- **Rule:** a fill-extrusion of OpenMapTiles buildings filters out `hide_3d` features (`['!=', ['get', 'hide_3d'], true]`).

## A flex item grows to its widest child (20 Nov 2026)

- **Problem:** the facts strip on phones was 687 px wide on a 390 px screen: as a flex item its minimum width is its content's, and its scrolling row of facts is wide; the page hides the overflow, so the tip beside it was simply cut off.
- **Rule:** a section holding a horizontal scroller gets `min-width:0` (and `max-width:100%`); checks compare its width with the screen's.

## The later stylesheet wins a tie (20 Nov 2026)

- **Problem:** a phone rule in atlas.css moving the facts strip below the map did nothing: fun.css loads later and its rule of the same weight set the order back.
- **Rule:** a rule about a part a later stylesheet styles goes in that stylesheet (fun.css for the facts strip, the slider and the tour).

## Two sessions, one pass number (20 Nov 2026)

- **Problem:** a parallel session and this one both wrote "seventy-seventh pass"; merging the two branches conflicted in DECISIONS.
- **Rule:** before numbering a pass, fetch `origin` and look at other open branches; on a clash keep both and renumber the later one.

## Load a big table only for those who need it (20 Nov 2026)

- **Problem:** every visitor downloaded the Arabic tables (about 92 KB), English visitors too.
- **Rule:** `i18n-ar.js` is written in by `i18n.js` only when the page is in Arabic, while the page is still loading (so it runs before the page scripts); tests load both files when they fake an Arabic page.

## Undo one edit, not the whole file (20 Nov 2026)

- **Problem:** to drop one experiment in atlas.js, a session reached for `git checkout <file>`, which would also have thrown away every other uncommitted change in it (the currency switch, the Near filter); the command was blocked before it ran.
- **Rule:** undo a single change by editing it back (or commit first, then revert that commit); never restore a whole file that holds uncommitted work.

## A new source can break a test's stand-in world (22 Nov 2026)

- **Problem:** a browser check blocked `hotel_prices.json` to see the page with no hotel prices; once the SerpApi key went in, `serp_stays.json` priced hotels too and the check failed, on the live data CI reads.
- **Rule:** a check that removes a kind of data blocks every file that can supply it; adding a source means searching the checks for the files it stands beside.

## Two ways to weigh one figure give two figures (22 Nov 2026)

- **Problem:** the pages counted a figure without a per-type count as one contract; the map gave it a share of its area's contracts; "typical" differed by AED 8,000.
- **Rule:** one weighting rule, written once per language and named the same (`weight` in site_pages.py, the comment in atlas.js); a test or check compares the two.

## A rule change waits for the next fetch unless rows are rebuilt (22 Nov 2026)

- **Problem:** the shared-bed filter lived on the path that runs after a search; between searches the collector returned early and kept its old file, so the hostels stayed on the map after the fix was merged.
- **Rule:** a collector rebuilds its published rows from what it holds on every pull, fetching or not; rules applied to rows (filters, rounding) run on that rebuild, not only on fresh results.

## A panel over the map changes what "on screen" means (24 Nov 2026)

- **Problem:** with the map under the side panel, the dial counted areas hidden behind it, "All Dubai" centred the city behind it and a shared link saved a centre the reader couldn't see.
- **Rule:** anything that asks what is on screen uses the open part (`viewBounds`, `visCenter`, `framePad` in atlas.js), and the panel counts as a control for labels; checks measure the open part too.

## Look at a source's coverage before building on it (24 Nov 2026)

- **Problem:** OpenStreetMap carries Dubai's Metro and Tram well, so it looked like the place for buses; it has about ten of 180-odd bus routes and one ferry.
- **Rule:** before writing a collector, count what the source actually has against what exists (a probe run is enough); prefer the operator's own open feed (here RTA's GTFS) when the open map is thin.

## When the session can't reach a source, let the runner probe it (24 Nov 2026)

- **Problem:** Overpass and the GTFS mirror were blocked or dropped from the session, and artifact and log downloads too.
- **Rule:** push a check workflow that runs the collector on GitHub's runners and prints a summary; merge the collector first (nothing visible changes without its file), let the weekly job publish the data, then build the page against the real file loaded from the data branch. Keep big outputs out of logs read into the conversation.

## A threshold made for one measure breaks another (24 Nov 2026)

- **Problem:** Peaks' camera looked for areas with 100+ contracts; in the hotel and holiday home views the weight is places with a price (a handful), so it found none and the map failed with a NaN position.
- **Rule:** when a feature starts serving another measure, every threshold in it gets that measure's own value (and a fallback when nothing passes); the browser check runs it in each view.

## Fog that headless never draws (25 Nov 2026)

- **Problem:** Peaks' sky fog (fog-ground-blend 0.85) washed the whole tilted street map to ivory on the owner's screen; headless Chromium draws without a GPU and skipped it, so every check passed.
- **Rule:** in 3D views, keep effects that cover the ground (fog, sky blend, opaque colour layers above roads) off; put data layers under the base map's roads and names. When a report shows something tests can't, check with a SwiftShader (GPU-emulated) run that waits for all tiles before trusting a screenshot.

## Stretched tiles multiply repeated symbols (28 Nov 2026)

- **Problem:** at zoom 20 (Street's eye level) OpenFreeMap's tiles, which stop at zoom 14, are stretched six levels and the one-way arrows along every road overflowed MapLibre's symbol buffers ("opacityVertexArray.length" errors).
- **Rule:** when a view goes far past the tiles' own zoom, hide symbols repeated along lines (arrows) and space out the rest (road numbers); check the console in a GPU-emulated run.

## Logical insets follow the element's own direction (28 Nov 2026)

- **Problem:** giving an overlay's note `direction: rtl` for Arabic moved it to the other side (its `inset-inline-start` flipped) and onto the movement pad.
- **Rule:** set the direction on the whole overlay (the map canvas inside stays left to right) so every logical inset mirrors together; place anything that must keep left-to-right order (the pad) with physical sides.

## Measure a bar after everything has joined it (28 Nov 2026)

- **Problem:** the phone check for the layer bar measured 0.8 s after load, before the 3D switch arrived (it waits for MapLibre); in Arabic the full bar already ran over the zoom column, and the check only caught it when CI happened to be slow.
- **Rule:** a layout check waits for every late control to show before measuring; widths come from the room actually free (measured), not a fixed `calc(100vw - …)`.

## A key restricted to a path needs the full Referer (29 Nov 2026)

- **Problem:** Google's website restriction for the Embed key names the site's path (`jamalxcode.github.io/dubai_map/*`), but browsers send only the host to other sites by default (`strict-origin-when-cross-origin`), so the frame would be refused.
- **Rule:** an embed whose key is restricted to a path sets `referrerpolicy="no-referrer-when-downgrade"` on that frame only; never a page-wide policy (OpenStreetMap's tiles need the Referer). Keys go in as repository secrets written at deploy, with a placeholder that keeps the feature off locally and in tests.

## Ask before a feature that can bill the owner (29 Nov 2026)

- **Problem:** the owner's "make it the main view" had a free way (an embedded photo, blind to where you walk) and a paid-past-a-free-allowance way (Google's panorama API, which reports position and heading).
- **Rule:** when two ways differ in cost or in what the owner must set up, ask with both laid out; build the paid one with a free fallback that takes over by itself (here the drawn street on `gm_authFailure`, load failure or no coverage), and give the owner a cap to set.

## Say what "there" can be before building "take me there" (29 Nov 2026)

- **Problem:** "select the 2 bedroom and get taken there" assumed prices belong to places; the open data has each area's medians by home type, and real points for only about 100 buildings (sale prices for all homes together).
- **Rule:** check the data's grain first (area, building, unit) and build to it: here a list of nearby areas with that home type's figures, each one a jump; say plainly in the reply that it is per area, not per building.

## Write the key process down while the owner is doing it (29 Nov 2026)

- **Problem:** adding the Google key took several rounds (the secrets page only opens for the owner's account; the API list, website lines and the host-only Referer weren't obvious).
- **Rule:** every outside key gets a section in `docs/API_KEYS.md`: secret name, exact console clicks, restrictions, cost and cap, what the logs say, and a symptom-to-fix table.

## A fallback must say why, and try again (29 Nov 2026)

- **Problem:** after one refusal from Google, Street fell back to the drawn street for the rest of the visit with no note and no switch; the owner saw only "not showing" and nothing to act on.
- **Rule:** a fallback names its reason (the service's own error code where it gives one), offers a retry, and never remembers a failure beyond the current attempt.

## Read the code before promising a speed-up (29 Nov 2026)

- **Problem:** the review promised "three requests at a time" for hotel prices from the step's duration alone; the collector already did that, and the time was Xotelo's slow answers.
- **Rule:** before proposing a speed-up, read the code and the log line that measures it (requests, failures, seconds); recommend only what the numbers show, and say so when a measurement corrects the review.

## Data a view doesn't need yet shouldn't block the first screen (29 Nov 2026)

- **Problem:** the Rent view downloaded every places-to-stay file (with the collectors' notes) at start, one of them twice.
- **Rule:** ship the page a slim copy written at deploy (the full files stay for tools like the status page), read each file once, and load what a view doesn't need yet when the browser is idle, at once when the visitor asks for it.

## Two Pages deploys in one run need two artifact names (29 Nov 2026)

- **Problem:** the pull's second deploy (stay prices) failed with "Multiple artifacts named github-pages": both deploys in the run uploaded under the default name.
- **Rule:** every deploy after the first in one workflow run passes its own `artifact` name to `pages.yml` (upload and deploy both use it); test a new workflow shape with a real run before calling it done.

## A failed load must stop the job, not start it from empty (29 Nov 2026)

- **Problem:** `data-branch.sh load` hid a failed fetch and carried on with main's near-empty `data/`; the save would then have replaced the published state, run log and stay price history.
- **Rule:** a job that saves must stop when it can't load what it saves over; "nothing there yet" is only for a branch that provably doesn't exist. Files are written whole (temporary file, then rename), and anything kept forever (rent and stay history) is never replaced by a shorter copy: the writer refuses an unreadable file, and a check before saving compares with the published one.

## Time limits need room for the slowest day (29 Nov 2026)

- **Problem:** the weekly job's single 15-minute limit cut a run off; the stays job's 30 minutes equalled the sum of its steps' limits.
- **Rule:** give each slow source its own limit (with `continue-on-error`, so one stuck source doesn't stop the rest), and the job more than their sum; check the runs' durations after adding a step.

## Async starts need a ticket (29 Nov 2026)

- **Problem:** Street's Google start checked "already on" only before its awaits, so a second start (the switch pressed while loading, or reopening) opened a second panorama, counted by Google.
- **Rule:** each async start takes a number; after every await it gives up if a newer start, a close or a switch has happened since. Remember failures the service reports once per page load (a refused key) and offer a reload instead of a retry that can't work.

## An extra is not a problem (30 Nov 2026)

- **Problem:** the status page listed things the site works without (keys and permissions the owner can't get, a partner account, old timetables) as "Needs you", so it always read "5 things need you" and the owner couldn't act on any of them.
- **Rule:** "Needs you" is for problems that break or age something people see; upgrades go in a folded extras list with what they would add. When the owner can't get access, find what already works (the open data in use, links with the visitor's dates, a one-click job they run) instead of asking again.

## Tests must not write to the real data folder (30 Nov 2026)

- **Problem:** the routes test ran the collector on a test file, which then saved a state with only its own block over the real `data/state.json`; later checks read the wrong state.
- **Rule:** a collector given a file by hand never touches shared state; tests patch `store.DATA` to a temporary folder and assert the real files are untouched.

## A retry that can fail quietly is worse than no retry (30 Nov 2026)

- **Problem:** the save's retry put this job's commit on top of another's with `fetch && reset && cherry-pick` in one `&&` list; a clashing cherry-pick didn't stop the script under `set -e`, the next push succeeded with the other job's tip, and the log said "saved".
- **Rule:** in shell, test each step of a recovery explicitly (`if ! step; then …; exit 1; fi`); never end a block with `[ test ] && cmd` (its false result becomes the exit code); when two jobs can write the same files, make them wait for each other and make a clash fail loudly. Replay the race in a test with throwaway repositories.

## A new control can crowd an old one (1 Dec 2026)

- **Problem:** a button added to the map's key made it about 23 px taller; at 960×620 an open area card (which keeps clear of the key only up to a third of the map's height) then overlapped it.
- **Rule:** add controls inside existing rows (an icon in the title row) rather than as new rows on the map; the layout checks at 960×620 and phone sizes catch it, so run them before merging.

## A timeline starts where the data is real (1 Dec 2026)

- **Problem:** the sale price history went back to Nov 2021, but before Nov 2024 only one to nineteen areas had figures: the slider opened on a near-empty map.
- **Rule:** count what each frame covers and start where coverage is solid (here: at least half the best month's areas); say where the figures come from and how far back they reach.

## Count the presses to the good part (1 Dec 2026)

- **Problem:** Over time worked, but reaching it took four steps (a view, a sub-switch, a small clock in the key, play), so the owner found it unintuitive.
- **Rule:** a headline feature gets one visible button where people already look (the view bar), which picks sensible defaults (the view with the best data) and plays at once; a second press undoes it. Check every button is visible without scrolling at common widths.

## Overlays that aren't map controls still need room (1 Dec 2026)

- **Problem:** the Over time bar was placed at a fixed height and wasn't in the list labels keep clear of; when the view bar grew to two lines, the bar slid under it and a label hid under the bar. The two-line bar also stretched to its maximum width.
- **Rule:** place floating bars relative to what is above them (measured), add every floating box to the label blockers, size wrapping bars from their content, and check with the side panel both shown and hidden, in both languages.

## A reused style brings its own position (1 Dec 2026)

- **Problem:** the Over time note reused `.mapNote` (pinned to the bottom) and was also given a top, so it stretched into a large black box over the map.
- **Rule:** when reusing a positioned style, reset every inset you don't want (`bottom:auto`, `transform:none`), give the box a width, and check its size in a browser test.

## History can't be made up (1 Dec 2026)

- **Problem:** the owner asked for a year of hotel, holiday home and yield history, but only our own records exist (from mid-November); the open sources give the latest figures only.
- **Rule:** never backfill a timeline with estimates; say where each history starts and when it will reach a year, and look for a real source (official city-wide figures) instead.

## A refusal is an answer (1 Dec 2026)

- **Problem:** DET's site answered 403 to GitHub's runners for every monthly tourism report, and Dubai Pulse timed out. Copies in a web archive or a browser-like identity could have got past it.
- **Rule:** a site that refuses us is a closed source. Record it, don't go round it, and wait for the proper access (here the Dubai Pulse key). Probe from GitHub's runners with a read-only manual job that saves nothing, so the answer is in a log a person can re-run.


## A called workflow gets no secrets (1 Dec 2026)

- **Problem:** Street View worked after each push and disappeared after the next daily pull. The pull deploys through `pages.yml` with `uses:`, and a called workflow receives no secrets unless the caller writes `secrets: inherit`, so the Google key was blank in those deploys. The deploy log said "Street View photos off" each time, but only the push deploys were looked at.
- **Rule:** every `uses: ./.github/workflows/...` that needs a secret gets `secrets: inherit` (a test checks pages.yml callers). When a feature "worked before", compare the live file with what the last deploy of each kind wrote, not just the last push.

## A global switch reaches every reader (1 Dec 2026)

- **Problem:** Over time works by making `areaValue` return the frame shown (`window.TIMEV`). Every other reader of `areaValue` got past figures too: a cached colour scale for the rent check, a card's headline fact, the share text, a legend note.
- **Rule:** when a global changes what a shared function returns, list its callers and decide for each one whether it wants the switched value or today's; give the latter an explicit way out (`live`) and never cache a switched value.

## A delayed action must be cancellable (1 Dec 2026)

- **Problem:** Over time's first play was a bare `setTimeout(play, 400)`; closing within that time ran `play()` on nothing (a script error), and pressing pause in that window was undone by the delayed toggle.
- **Rule:** keep the timer of any delayed start, clear it on close and on every user action, and re-check the state when it fires.

## A new chip can push the phone map down (8 Dec 2026)

- **Problem:** the "Over time" chip's long name ("Hotel price over time") wrapped the phone's view chips onto a third row, so the map started at 580–607 px, past the 560 px limit, for a week before a check caught it on fresh data.
- **Rule:** a chip on phones gets a short label (keep the full name as `aria-label`), and run the phone check on freshly loaded data after any change to the chips.

## A feed's calendar can run out (8 Dec 2026)

- **Problem:** RTA's free GTFS copy has a calendar ending 31 Dec 2025; applying its dates would show no vehicles at all.
- **Rule:** use the weekday pattern, ignore the end date, and show the timetable's own dates to visitors, so nobody takes a stale timetable for today's.

## Timetable positions are not live positions (8 Dec 2026)

- **Rule:** when something is placed by a timetable, every place it is shown says so (card text, button title, credit). Never present it as tracking.

## A new data file needs both lists (8 Dec 2026)

- **Problem:** `timetable*.json` was added to `data-branch.sh`'s load list but not its save list; the rebuild built it and the runner threw it away.
- **Rule:** a new data file goes in `GENERATED` (saved) as well as `PAGE_FILES` (loaded); `test_every_page_file_is_saved` checks it. After the first rebuild, look for the file on the data branch (`git ls-tree -r origin/data`), not only in the log.

## Say where a new feature is (8 Dec 2026)

- **Problem:** From space shipped inside a folded box in each card; the report said what it does but not how to reach it, so the owner had to ask.
- **Rule:** when reporting a new feature, give the clicks to reach it (page, button or card, box name), especially for anything folded or shown only in some conditions.

## A sticky bar inside a map pop-up pins to the map (8 Dec 2026)

- **Problem:** the card's tab bar was `position: sticky`; in a card that doesn't scroll, the nearest scroller is the map container, so the bar was pinned to the map's edge and sat over the buttons below it. A click test caught it ("tablist intercepts pointer events"); it never showed in a screenshot of the first view.
- **Rule:** make a bar sticky only inside a card that scrolls by itself (`.leaflet-popup-scrolled`, the phone sheet), and give those scrollers `scroll-padding-top` so what scrolls into view clears it.

## Panels that hide must not remove (8 Dec 2026)

- **Rule:** when a card is split into tabs, the hidden panels stay in the page (`hidden`), so code that finds a part by selector (photos, boxes, the companion's buttons) keeps working; tests that click inside pick the tab first (`showTab`). A phone sheet that changes height when a tab is picked moves the bar under the thumb: keep its height.

## Keep shell commands plain (8 Dec 2026)

- **Problem:** a test-editing command that deleted nothing was refused by the session's removal safety check, because a long one-liner mixed a Python edit with a grep pattern full of `$(` and escapes, which the check could not read with certainty. Nothing ran, and the edit had to be sent again.
- **Rule:** do edits in a short Python heredoc with a quoted delimiter, and keep greps in their own simple command. Never route around the check; resend the same step in plain syntax.

## A filter that is accepted can still match nothing (13 Dec 2026)

- **Problem:** tinting each building by its area's price colour looked possible with `['within', polygon]` in a layer filter: MapLibre accepted the expression without an error, but it matched no building (polygon `within` isn't supported for polygon features), so the layer was silently empty.
- **Rule:** before building on a map expression, try it on real tiles and count what it draws (`queryRenderedFeatures`); an accepted filter proves nothing. Where it can't work, tint something it can (the ground, as Street does) and write the reason in DECISIONS.

## Globals declared with `let` are not on `window` (13 Dec 2026)

- **Problem:** Drone's first lines read `window.POINTS` and `window.OUTLINES`, which are top-level `let`/`const` in atlas.js, so they were `undefined`: no labels, no tint, and no error.
- **Rule:** read atlas.js's globals by name (`typeof POINTS !== 'undefined'`), as street.js does; in browser scripts a test hook that checks `window.X` can't see them either. MapLibre also loads lazily, so wait for `window.maplibregl` before opening a map view in a script.

## Leaflet keeps `map._popup` after a pop-up closes (13 Dec 2026)

- **Problem:** Drone waited for the card to close by checking `!map._popup`, which stayed set after the pop-up was removed, so the drone never came back (a test caught it).
- **Rule:** ask `map.hasLayer(map._popup)` (or listen to `popupclose` and check that), never just `map._popup`.

## Run WebGL checks in a browser that has WebGL (13 Dec 2026)

- **Problem:** the plain headless browser in `ui-check.mjs` often has no WebGL, so a new map view's checks silently turned into "no WebGL, button hidden" passes at three of four widths.
- **Rule:** a feature that needs WebGL gets its own browser launched with software GL (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`); and an `aria-label` on a button must contain its visible text ("Speed 1×"), or axe reports `label-content-name-mismatch`.

## Sample inside a bounding box before testing a polygon (13 Dec 2026)

- **Problem:** Drone's water glitter threw 140,000 random points at the Gulf's outline (thousands of vertices each), which froze the page for minutes.
- **Rule:** cap the tries, skip outlines whose bounding box misses the area, and test the bounding box before the point-in-polygon walk.

## Don't draw the same landmark twice (13 Dec 2026)

- **Problem:** hand-drawn landmark models sat inside the tiles' own flat boxes for the same buildings, so the model was hidden or doubled.
- **Rule:** when a model replaces a tile building, filter that building out (here by its unique height, since MapLibre can't filter polygons by place).

## Google's 3D tiles loaded but nothing showed (14 Dec)

- Problem: the Drone photo view's tiles downloaded and were "selected" but nothing was drawn; then the base map's own grey buildings covered them.
- Rule: when a view replaces the base map's look, hide every drawn base layer (the style has its own `building-3d`), not only ours, and put each layer's visibility back after.
- Rule: size deck.gl's tile cache as its Google example does (`maximumMemoryUsage` 512 MB, 256 on phones): the 32 MB default threw tiles away as fast as they loaded.
- Rule: draw the tiles on deck.gl's own canvas (`interleaved: false`), not inside MapLibre's depth buffer.
- Rule: a stand-in tile set served locally proves our own wiring only; Google's real tiles can be checked only on the live site, so `?dronedebug` shows tile counts, HTTP statuses and four ways to draw them.

## Google's tiles: pick the drawing way by what shows, not by what loads (14 Dec)

- Problem: deck.gl loaded and selected every Google tile (560 requests, 164 tiles) and drew none on the owner's screen, in three setups; a local stand-in tile set (Draco, texture, Earth-centred matrix, single-sided) drew fine, so the cause could not be reproduced here.
- Rule: for anything only the live site can show, make the page check its own result (does the canvas hold picture?) and fall back to the next way; do not rely on counts of loaded tiles.
- Rule: a second renderer (3d-tiles-renderer on three.js, the one Google's documentation shows) takes the map's camera: position from `transform.getCameraLngLat()` and `getCameraAltitude()`, heading, pitch (from straight down) and roll from the map; it lined up with MapLibre's own box to 1-2 px, level and rolled 12 degrees.
- Rule: deck.gl 9.1's Draco decoder URLs are fixed to Google's static host; the `libraryPath` option does not change them.

## Don't show half-loaded photos, don't light them twice (14 Dec)

- Rule: a view that streams detail shows the previous view until the new one is ready (nothing left loading, picture on the canvas), then fades in; switching at once shows the coarsest tiles as blur.
- Rule: Google's 3D tiles carry baked light and shadow; light them with one ambient light of exactly 1, never extra directional light (bright sand burns out to white).

