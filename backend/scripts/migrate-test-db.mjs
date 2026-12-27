import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

const parsedDbName = new URL(testDatabaseUrl).pathname.replace(/^\//, '')
if (!parsedDbName.endsWith('_test')) {
  console.error(`Safety guard: target database "${parsedDbName}" must end with "_test".`)
  process.exit(1)
}

const require = createRequire(import.meta.url)
const prismaCliPath = require.resolve('prisma/build/index.js')

execFileSync(process.execPath, [prismaCliPath, 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    DATABASE_URL: testDatabaseUrl,
  },
})
