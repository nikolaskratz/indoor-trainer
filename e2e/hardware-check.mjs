// End-to-end check of the hardware page against the simulated trainer and strap.
// Usage: npm run build && npm i --no-save playwright-core && npm run e2e
import { check, fail, withApp } from './lib.mjs'

await withApp(4179, async ({ page, base }) => {
  await page.goto(`${base}?sim=1&step=10#/check`)
  await page.getByRole('button', { name: 'Connect trainer' }).click()
  await page.getByTestId('trainer-name').waitFor()
  await page.waitForFunction(() => Number.parseInt(document.querySelector('[data-testid=power]').textContent) > 50)
  await page.getByRole('button', { name: 'Connect heart rate strap' }).click()
  await page.waitForFunction(() => Number.parseInt(document.querySelector('[data-testid=hr]')?.textContent) > 60)

  // Manual target, then check the simulated power follows it.
  await page.getByRole('button', { name: '200 W' }).click()
  await page.getByTestId('target').getByText('200 W').waitFor()
  await page.waitForFunction(
    () => Math.abs(Number.parseInt(document.querySelector('[data-testid=power]').textContent) - 200) < 20,
    null,
    { timeout: 15000 },
  )

  await page.getByRole('button', { name: 'Run ERG test' }).click()
  await page.getByText('ERG mode works').waitFor({ timeout: 40000 })

  const states = await page.$$eval('[data-testid=checklist] li', (items) =>
    items.map((li) => `${li.dataset.state}: ${li.textContent.trim()}`),
  )
  console.log(states.join('\n'))
  if (states.some((s) => !s.startsWith('pass'))) fail('not every checklist item passed')

  const log = await page.getByTestId('log').textContent()
  for (const needle of ['Request control: success', 'Set target 200 W: success', 'target power changed to 200 W']) {
    check(log.includes(needle), `log misses "${needle}"`)
  }

  // Minimum resistance test: a trainer that cannot go below 100 W at 90 rpm in this gear
  const floorRun = async (gear, floorAt90) => {
    await page.evaluate((w) => window.__sim.setFloor(w), floorAt90)
    await page.getByLabel('Gear').fill(gear)
    await page.getByRole('button', { name: 'Run minimum resistance test' }).click()
    for (const rpm of [70, 85, 100]) {
      await page.getByText(`pedal at about ${rpm} rpm`).waitFor({ timeout: 20000 })
      await page.evaluate((c) => window.__sim.setCadence(c), rpm)
    }
    await page.getByRole('button', { name: 'Run minimum resistance test' }).waitFor({ timeout: 20000 })
    return page.getByTestId('floor-message').textContent()
  }
  const hard = await floorRun('big chainring', 100)
  console.log(hard)
  const [, at70, at100] = /cannot go below (\d+) W at \d+ rpm, \d+ W at \d+ rpm, (\d+) W at \d+ rpm/.exec(hard) ?? []
  // 100 W at 90 rpm scales with cadence squared: about 60 W at 70 rpm and 123 W at 100 rpm
  check(Math.abs(at70 - 60) <= 8 && Math.abs(at100 - 123) <= 10, `unexpected minimum: ${hard}`)
  const easy = await floorRun('small chainring', 0)
  check(easy.includes('low targets work in this gear'), `an easy gear was reported with a minimum: ${easy}`)
  await page.getByTestId('floor-results').getByText('big chainring').waitFor()
  await page.getByTestId('floor-results').getByText('small chainring').waitFor()
  check((await page.getByTestId('target').textContent()) === 'Target: none', 'the low target was left on after the test')
  await page.evaluate(() => {
    window.__sim.setFloor(0)
    window.__sim.setCadence(null)
  })
  await page.screenshot({ path: `${process.env.SHOTS ?? 'e2e'}/hardware-check.png`, fullPage: true })
})
