/** `npm run check`: what GitHub checks on a pull request (.github/workflows/checks.yml), for both apps, on this computer. */
import { spawnSync } from 'node:child_process'

function run(command, brand) {
  console.log(`\n> ${command}${brand ? ` (${brand})` : ''}`)
  const env = brand ? { ...process.env, VITE_BRAND: brand } : process.env
  const { status } = spawnSync(command, { shell: true, stdio: 'inherit', env })
  if (status !== 0) {
    console.error(`\nFailed: ${command}${brand ? ` (${brand})` : ''}`)
    process.exit(1)
  }
}

run('npx tsc -b')
run('npm run lint')
for (const brand of ['upd', 'pcr']) run('npm test', brand)
// Builds both apps, then opens them in a browser.
run('npm run test:e2e')
console.log('\nAll checks passed.')
