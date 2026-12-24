/** `npm run check`: what GitHub checks on a pull request (.github/workflows/checks.yml), for both apps, on this computer.
 *  `--quick` stops before the builds and browser tests. Git runs both by itself (.githooks). */
import { spawnSync } from 'node:child_process'

// On Windows the tests fail from "d:", which is how VS Code opens the folder; "D:" works.
process.chdir(process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase()))

const quick = process.argv.includes('--quick')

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
if (!quick) run('npm run test:e2e')
console.log(quick ? '\nQuick checks passed.' : '\nAll checks passed.')
