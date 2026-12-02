# Indoor Trainer

Personal indoor cycling app: run structured workouts in ERG mode on a smart trainer over Web
Bluetooth, record the ride with heart rate, and export it for Strava. Runs in Chrome on a Mac.

Live: https://nikolaskratz.github.io/indoor-trainer/

## What works

- Ready-made workouts with a preview (duration, intensity, training stress).
- Ride screen: target and actual power, heart rate, cadence, step countdown, workout graph with
  progress; running numbers (averages, normalized power, TSS and IF so far, step average, maximums); pause, skip, intensity adjustment in 1 % steps, auto-pause, beeps.
- Trainer control over FTMS, with automatic reconnect; heart rate strap.
- Recording once a second, distance from a power-based speed model on a flat road.
- Ride summary, history and TCX file download.
- Floating window during a ride (Chrome's Document Picture-in-Picture): a small always-on-top
  window with power, target, step time and heart rate.
- FTP test: a ramp test among the built-in workouts; the summary estimates FTP as 75 % of the
  best minute and can write it to the profile.
- Storage: everything lives in the browser (localStorage, IndexedDB) and the app works from
  that copy. When signed in, `src/lib/sync.ts` mirrors profile, workouts and rides to the
  tables `turbo_profile`, `turbo_workouts` and `turbo_rides` (see `supabase/migrations`); per
  item the side that changed it last wins, deletions are kept as markers.
- Hardware check page (`#/check`) to verify trainer and strap, with an ERG test and a minimum
  resistance test: the lowest power the trainer can hold at 70, 85 and 100 rpm in the current
  gear. It explains ERG forcing a very low cadence at low targets (a hard gear, or a trainer
  with one sprocket such as a Zwift Cog).

- Workouts from a description ("45 min easy Z2 with some variations"): sign in; the Supabase
  edge function `supabase/functions/turbo-workout` asks Claude for a structured workout. The
  function must be deployed to the Supabase project once.
- Change a workout with a second description ("make the warm-up shorter") on its page: your own
  workouts change in place (with an undo), a built-in one is saved as a changed copy. Same edge
  function, called with the current workout as `base`.

- Change what's coming up during a ride ("5 min cool-down, then end", "add 20 min of mixed Z2"):
  the app cuts the workout at the current position (`splitAt` in `src/domain/workout.ts`), sends
  only the rest to the same edge function with `ride: {riddenS}`, and swaps the answer in
  behind what was ridden (`RideSession.replaceWorkout`). It changes the ride only, not the
  saved workout; undo is possible while riding.

- Strava: connect once (profile page), then upload a finished ride from its summary as a virtual
  ride. Server side: edge function `supabase/functions/turbo-strava` plus the table in
  `supabase/migrations`; needs the secrets `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`.

- Several people: the owner (the account in `tri_owners`) adds email addresses under "People
  with access" on the profile page; each person creates their own account on the start page.
  Everyone gets only their own rows (`turbo_access()` in `supabase/migrations`, also checked by
  both edge functions); an account that was not added can sign in but uses the app in its
  browser only. A browser that holds one account's data exchanges nothing with another account
  until the user hands the browser over on the profile page. Strava limits a new API
  application to one athlete until Strava raises the limit, so other people may have to upload
  the downloaded ride file by hand.

- Spending guard for the Claude API key: per account, the workout function allows a number of
  requests per hour and a budget per calendar month (owner 30 per hour and $20, others 10 per
  hour and $3). The limits are in the SQL function `turbo_limits`; every call is logged with
  tokens and estimated cost in `turbo_usage`, and the owner sees this month's use per person
  on the profile page.

## Development

- `npm run dev`, then open the printed URL in Chrome (Web Bluetooth needs Chrome or Edge).
- Add `?sim=1` to the URL to use simulated devices instead of real Bluetooth
  (for example `/?sim=1#/`). `&speed=20` runs the ride clock 20 times faster.
- `npm test` runs the unit tests.
- `npm run build && npm i --no-save playwright-core && npm run e2e` runs the hardware check and
  a full simulated ride, the prompt and Strava flows, account sync between two browsers (backend
  mocked), the FTP test with the floating window, and several accounts, in Google Chrome.

Layout: `src/ble` Bluetooth (FTMS, heart rate, simulated devices), `src/domain` workout model,
ride session, metrics and TCX export (no browser code), `src/lib` storage and glue,
`src/pages` screens.
