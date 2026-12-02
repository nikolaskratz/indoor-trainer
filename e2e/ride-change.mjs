// End-to-end check of changing what is coming up during a ride, with the server mocked:
// a signed-in rider asks for "5 min cool-down, then end" mid-ride, sees the rest of the ride
// change, undoes it, asks to stop, and the ride ends and is saved. The saved workout stays
// as it was. The ride clock runs 10 times faster.
import { check, mockCloud, mockSignIn, until, withApp } from './lib.mjs'

const seconds = (text) => {
  const [m, s] = text.split(':').map(Number)
  return m * 60 + s
}
const length = (blocks) => blocks.reduce((sum, b) => sum + (b.type === 'repeat' ? b.count * length(b.blocks) : b.durationS), 0)

await withApp(4186, async ({ page, base, errors }) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  const status = page.getByTestId('ride-status')
  const remaining = async () => seconds(await page.getByTestId('ride-remaining').textContent())
  const sent = []
  // What the mocked generator answers, by the change asked for
  const answers = {
    '5 min cool-down, then end': {
      description: '5 minutes of cool-down, then the workout ends.',
      blocks: [{ type: 'step', kind: 'cooldown', durationS: 300, power: 0.55, powerEnd: 0.45 }],
    },
    'stop now': {
      description: 'One easy minute, then the workout ends.',
      blocks: [{ type: 'step', kind: 'cooldown', durationS: 60, power: 0.5 }],
    },
  }
  await mockSignIn(page)
  await mockCloud(page)
  await page.route('**/functions/v1/**', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (req.url().endsWith('/turbo-strava')) {
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ configured: false, connected: false }) })
    }
    const body = req.postDataJSON()
    sent.push(body)
    await new Promise((r) => setTimeout(r, 500)) // the answer takes a while; the ride carries on
    const answer = answers[body.prompt]
    return route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ workout: { name: 'Ignored', ...answer } }),
    })
  })
  page.on('dialog', (d) => d.accept())

  await page.goto(`${base}?sim=1&speed=10#/profile`)
  await page.getByLabel('FTP').fill('250')
  await page.getByLabel('Weight').fill('75')
  await page.getByRole('link', { name: 'Workouts', exact: true }).click()
  await page.getByLabel('Email').fill('rider@example.com')
  await page.getByLabel('Password').fill('secret')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('Sign out rider@example.com').waitFor()
  await page.getByRole('button', { name: 'Connect trainer' }).click()
  await page.getByTestId('dev-power').getByText(/\d+ W/).waitFor()

  await page.getByRole('link', { name: /Quick check/ }).click()
  await page.getByRole('button', { name: 'Start this workout' }).click()
  check((await page.getByText("Change what's coming up").count()) === 0, 'the ride change is offered before the start')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.getByText('Riding').waitFor()

  // Typing a space in the box does not pause the ride
  const box = page.getByLabel("What's coming up")
  await box.click()
  await box.pressSequentially('5 min')
  await page.waitForTimeout(300)
  check((await status.textContent()) === 'Riding', 'typing in the change box paused the ride')

  await page.getByRole('button', { name: '5 min cool-down, then end' }).click()
  check((await box.inputValue()) === '5 min cool-down, then end', 'the example was not put in the box')
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await page.getByRole('button', { name: 'Changing… keep riding' }).waitFor()
  await page.getByTestId('ride-change-done').waitFor()

  // What was sent: only the rest of the workout, from where the rider was
  const asked = sent[0]
  console.log(`asked at ${asked.ride.riddenS} s, rest sent ${length(asked.base.blocks)} s`)
  check(asked.prompt === '5 min cool-down, then end', 'the change was not sent as typed')
  check(asked.ride.riddenS > 0 && asked.ride.riddenS < 240, `unexpected ridden time ${asked.ride.riddenS}`)
  check(Math.abs(length(asked.base.blocks) - (480 - asked.ride.riddenS)) <= 5, 'the rest of the workout was not sent as it is')
  check(asked.base.name === 'Quick check (8 min)', 'the workout name was not sent')
  check(asked.profile.ftp === 250, 'the profile was not sent')

  // The rest of the ride is now the cool-down: what is left is at most 5 minutes
  const done = await page.getByTestId('ride-change-done').textContent()
  check(done.includes('"5 min cool-down, then end"') && done.includes('5 minutes of cool-down, then the workout ends.'), `unexpected note: ${done}`)
  const left = await remaining()
  check(left <= 300 && left > 240, `remaining after the change is ${left} s, expected just under 5 minutes`)
  await page.getByText('Cool-down', { exact: true }).first().waitFor()
  check((await status.textContent()) === 'Riding', 'the ride stopped while changing')
  check((await box.inputValue()) === '', 'the change text was not cleared')
  await page.screenshot({ path: `${process.env.SHOTS ?? 'e2e'}/ride-change.png`, fullPage: true })

  // Undo brings the planned rest back
  await page.getByRole('button', { name: 'Undo' }).click()
  await until(async () => (await remaining()) > 300, 'undo did not bring back the planned rest of the workout')
  check((await page.getByTestId('ride-change-done').count()) === 0, 'the change note is still shown after undo')

  // Asking to stop: the ride ends by itself after the last minute and is saved
  await box.fill('stop now')
  await box.press('Enter')
  await page.getByTestId('ride-change-done').waitFor()
  check(sent[1].base.changes === undefined, 'the undone change was still sent along')
  check((await remaining()) <= 60, 'the ride does not end within the minute')
  await page.getByTestId('summary-title').waitFor({ timeout: 30000 })
  const stats = await page.getByTestId('summary-stats').textContent()
  const duration = seconds(/Riding time\s*(\d+:\d\d)/.exec(stats)?.[1] ?? '99:99')
  console.log(`ride lasted ${duration} s`)
  check(duration < 300, `the ride ran on for ${duration} s after asking to stop`)

  // The saved workout is untouched
  await page.getByRole('link', { name: 'Workouts', exact: true }).click()
  await page.getByRole('link', { name: /Quick check/ }).click()
  await page.getByRole('heading', { name: 'Quick check (8 min)' }).waitFor()
  await page.getByText('8:00').first().waitFor()
  check(errors.length === 0, `page errors: ${errors.join(' | ')}`)
})
