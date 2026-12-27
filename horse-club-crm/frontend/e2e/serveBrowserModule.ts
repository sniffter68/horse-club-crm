import type { Page } from '@playwright/test'
import { build } from 'vite'

// Keep the app on dist. Only compile the module explicitly imported by the browser probe.
export async function serveBrowserModule(page: Page, name: 'imageOptimization' | 'authProvider' | 'dataProvider') {
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { write: false, lib: { entry: `src/${name}.ts`, formats: ['es'] } },
  })
  const files = (Array.isArray(result) ? result : [result]).flatMap(output => 'output' in output ? output.output : [])
  const entry = files.find(file => file.type === 'chunk' && file.isEntry)
  if (entry?.type !== 'chunk' || files.length !== 1) throw new Error(`Expected one browser module for ${name}`)
  await page.route(`**/src/${name}.ts`, route => route.fulfill({ contentType: 'text/javascript', body: entry.code }))
}
