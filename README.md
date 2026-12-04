Welcome To Eaglercraft 1.21.1! Please Click Fork Because This Repo May Not Be Here Long!
TeaVM Port Of Minecraft 1.21.1!


Pros:
Has Shadersmod!
Has New Blocks!



Cons:
Might Be Laggy!
Does not have a lot of code yet!
TeaVM may have got stuff incorrect!
No Login Screen!

## Analytics

`index.html` loads `analytics.js`, a small anonymous journey-analytics module.
It is completely inert until the PostHog project is connected: while the
`POSTHOG_CONFIG.apiKey` constant at the top of `analytics.js` is empty, the
PostHog snippet never loads and no event is sent anywhere. Visitors with Do
Not Track enabled are never tracked, even after it is wired up.

To enable it, fill in `POSTHOG_CONFIG` in `analytics.js`:
- `apiKey`: the PostHog public project API key (starts with `phc_`)
- `host`: the PostHog `api_host`, for example `https://eu.i.posthog.com`
  (leave empty to use `https://us.i.posthog.com`)

Events (all sent through the single `EaglerAnalytics.track` function):

| Event | Properties | Meaning |
| --- | --- | --- |
| `page_view` | `referrer`, `screen_width`, `screen_height` | The page was loaded |
| `game_boot_started` | - | `main()` was about to be called |
| `game_boot_result` | `success` (boolean), `error_type` (short string, `none` on success) | `main()` threw or returned |
| `game_started` | - | A canvas appeared in the game container (game actually rendered) |

Every event also carries an anonymous per-tab `session_id` (random, kept in
`sessionStorage`, cleared when the tab closes). No usernames or other
identifiers are collected, and error payloads are reduced to a short
`error_type` string (for example `main_not_defined`, `file_protocol`,
`typeerror`).

Run the tests with `node tests/analytics.test.js` (no dependencies needed).
