import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const electronPath = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
// Electron child processes in this environment can only write inside the workspace,
// so the isolated E2E data lives in a disposable project-local folder.
// The default is disposable project-local data. On Windows hosts where the
// automation process runs under a restricted token, point this at a directory
// that token can write instead of changing the application's real data.
const testRoot = process.env.FLOAT_NOTES_E2E_ROOT || path.join(root, '.e2e-tmp', 'run')
const userData = path.join(testRoot, 'userdata')
const storeDir = path.join(testRoot, 'store')
// E2E screenshots are disposable QA artifacts; README screenshots are curated separately.
const screenshotsDir = process.env.FLOAT_NOTES_E2E_SCREENSHOTS || path.join(testRoot, 'screenshots')

fs.rmSync(testRoot, { recursive: true, force: true })
fs.mkdirSync(userData, { recursive: true })
fs.mkdirSync(storeDir, { recursive: true })
fs.mkdirSync(screenshotsDir, { recursive: true })
assert.ok(fs.existsSync(electronPath), `Electron executable missing: ${electronPath}`)

const pageErrors = []
const consoleErrors = []

function envForApp() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  return {
    ...env,
    FLOAT_NOTES_USER_DATA: userData,
    FLOAT_NOTES_STORE_DIR: storeDir,
    FLOAT_NOTES_DISABLE_AUTOLAUNCH: '1',
    FLOAT_NOTES_REMINDER_INTERVAL_MS: '600'
  }
}

async function launch() {
  const app = await electron.launch({
    executablePath: electronPath,
    // Playwright enables remote debugging; this Windows build needs the GPU
    // sandbox compatibility flag to launch Electron under automation.
    args: ['--no-sandbox', '.'],
    cwd: root,
    env: envForApp(),
    timeout: 45_000
  })
  const page = await app.firstWindow({ timeout: 45_000 })
  page.on('pageerror', (error) => pageErrors.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await page.locator('[data-testid="note-card"]').waitFor({ state: 'visible', timeout: 30_000 })
  return { app, page }
}

async function stop(app) {
  const closed = new Promise((resolve) => app.once('close', resolve))
  try {
    await app.evaluate(({ app: electronApp }) => {
      electronApp.quit()
    })
  } catch {
    // The evaluation connection can close before returning during shutdown.
  }
  await Promise.race([
    closed,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Electron app did not close in time')), 12_000))
  ])
}

async function waitForCount(page, expected, timeout = 8000) {
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="todo-item"]').length === count,
    expected,
    { timeout }
  )
}

async function waitForBounds(app, predicate, timeout = 6000) {
  const started = Date.now()
  let bounds = null
  while (Date.now() - started < timeout) {
    bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    if (predicate(bounds)) return bounds
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
  throw new Error(`Window bounds did not reach the expected size: ${JSON.stringify(bounds)}`)
}

function shot(name) {
  return path.join(screenshotsDir, name)
}

async function screenshot(page, name) {
  await page.waitForTimeout(320)
  await page.screenshot({ path: shot(name), omitBackground: true })
}

async function waitToastGone(page, timeout = 7000) {
  await page.locator('[data-testid="toast"]').waitFor({ state: 'detached', timeout })
}

const { app, page } = await launch()
console.log('1. launched, welcome list visible')

await waitForCount(page, 3)
assert.equal(await page.locator('.progress-ring-label').innerText(), '25%')
assert.match(await page.locator('.hero-date').innerText(), /\d+月\d+日/)
await screenshot(page, '01-overview-cream.png')

// Quick capture -------------------------------------------------------------
const quick = page.getByTestId('quick-add-input')
await quick.fill('E2E 新增待办')
await quick.press('Enter')
let newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.waitFor({ state: 'visible' })
assert.match(await page.locator('[data-testid="todo-item"]').first().innerText(), /E2E 新增待办/)
await waitForCount(page, 4)
assert.equal(await page.locator('.progress-ring-label').innerText(), '20%')
const todoId = await newItem.getAttribute('data-todo-id')
assert.ok(todoId)
console.log('2. quick capture added a todo at the top')

// Complete + undo -----------------------------------------------------------
await newItem.getByTestId('todo-checkbox').click()
await newItem.waitFor({ state: 'detached' })
await waitForCount(page, 3)
let toast = page.getByTestId('toast')
await toast.waitFor({ state: 'visible' })
assert.match(await toast.innerText(), /已完成/)
await toast.locator('.toast-action').click()
newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.waitFor({ state: 'visible' })
console.log('3. complete + undo works')

// Edit details, priority, tag and reminder ----------------------------------
await newItem.getByTestId('edit-todo').click()
const editor = page.getByTestId('editor-sheet')
await editor.waitFor({ state: 'visible' })
await page.locator('#editor-remark').fill('E2E 备注：验收编辑与标签')
await page.locator('.priority-option--2').click()
await page.locator('#editor-tags').fill('验收')
await page.locator('#editor-tags').press('Enter')
await page.locator('.tag-selected', { hasText: '验收' }).waitFor({ state: 'visible' })
await page.locator('.preset-chip', { hasText: '1 小时后' }).click()
await screenshot(page, '02-editor.png')
await page.getByTestId('save-todo').click()
await editor.waitFor({ state: 'detached' })
newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.waitFor({ state: 'visible' })
const editedText = await newItem.innerText()
assert.match(editedText, /紧急/)
assert.match(editedText, /验收/)
assert.match(editedText, /提醒/)
console.log('4. edit, priority, tag and reminder saved')

// Real scheduler -> in-app reminder toast ------------------------------------
await page.evaluate(
  async ({ id }) => {
    await window.floatNotes.updateTodo(id, { remindAt: new Date(Date.now() + 1500).toISOString() })
  },
  { id: todoId }
)
const reminderToast = page.locator('.toast--reminder')
await reminderToast.waitFor({ state: 'visible', timeout: 7000 })
assert.match(await reminderToast.innerText(), /提醒：E2E 新增待办/)
await reminderToast.locator('.toast-action').click()
await editor.waitFor({ state: 'visible' })
assert.equal(await page.locator('#editor-content').inputValue(), 'E2E 新增待办')
await page.locator('[data-testid="editor-sheet"] .sheet-close').click()
await editor.waitFor({ state: 'detached' })
console.log('5. reminder scheduler fired once and opened the todo')

// Search --------------------------------------------------------------------
await page.getByTestId('search-button').click()
const search = page.getByTestId('search-input')
await search.waitFor({ state: 'visible' })
await search.fill('验收')
await waitForCount(page, 1)
assert.match(await page.locator('[data-testid="todo-item"]').innerText(), /E2E 新增待办/)
await page.locator('.search-clear').click()
await waitForCount(page, 4)
await page.getByTestId('search-button').click()
await page.getByTestId('search-input').waitFor({ state: 'detached' })
console.log('6. search filters by tag and clears')

// Done tab ------------------------------------------------------------------
await page.getByTestId('tab-done').click()
await waitForCount(page, 1)
assert.match(await page.locator('[data-testid="todo-item"]').innerText(), /欢迎使用小虎斑便签/)
await page.getByTestId('tab-all').click()
await waitForCount(page, 4)
console.log('7. view tabs work')

// Settings: themes, shortcut, backup ---------------------------------------
await page.getByTestId('settings-button').click()
const settingsSheet = page.getByTestId('settings-sheet')
await settingsSheet.waitFor({ state: 'visible' })
assert.equal(await settingsSheet.locator('.theme-card').count(), 4)
await screenshot(page, '03-settings-cream.png')
await page.getByTestId('theme-night').click()
await page.waitForFunction(() => document.documentElement.dataset.theme === 'night')

// Window opacity: native window value + setting persistence.
const opacitySlider = page.getByTestId('opacity-slider')
assert.equal(await opacitySlider.getAttribute('min'), '30')
assert.equal(await opacitySlider.getAttribute('max'), '100')
await opacitySlider.evaluate((element, next) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  setter.call(element, String(next))
  element.dispatchEvent(new Event('input', { bubbles: true }))
}, 65)
await page.waitForFunction(() => document.querySelector('[data-testid="opacity-value"]')?.textContent?.trim() === '65%')
await page.waitForTimeout(180)
let snapshot = await page.evaluate(() => window.floatNotes.bootstrap())
assert.equal(snapshot.settings.opacity, 65)
const nativeOpacity = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getOpacity())
assert.ok(Math.abs(nativeOpacity - 0.65) < 0.012, `unexpected native opacity ${nativeOpacity}`)
console.log('8a. opacity slider updates native window opacity')
await screenshot(page, '04-settings-night.png')

const shortcutSelect = page.getByTestId('shortcut-select')
await shortcutSelect.selectOption('Control+Alt+Space')
await page.waitForFunction(
  () => document.querySelector('[data-testid="shortcut-select"]')?.value === 'Control+Alt+Space'
)
snapshot = await page.evaluate(() => window.floatNotes.bootstrap())
assert.equal(snapshot.settings.shortcut, 'Control+Alt+Space')

await settingsSheet.getByRole('button', { name: '立即备份' }).click()
await page.waitForFunction(async () => (await window.floatNotes.bootstrap()).appInfo.backupCount >= 1)
snapshot = await page.evaluate(() => window.floatNotes.bootstrap())
assert.ok(snapshot.appInfo.backupCount >= 1)
await settingsSheet.locator('.sheet-close').click()
await settingsSheet.waitFor({ state: 'detached' })
await screenshot(page, '05-overview-night.png')
console.log('8. settings, themes, shortcut, backup work')

// Cycle theme back to cream ------------------------------------------------
await page.getByTestId('theme-button').click()
await page.waitForFunction(() => document.documentElement.dataset.theme === 'cream')
await waitToastGone(page)

// Collapse and expand ------------------------------------------------------
await page.getByTestId('collapse-button').click()
await page.getByTestId('collapsed-view').waitFor({ state: 'visible' })
await page.waitForTimeout(900)
let bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
assert.equal(bounds.width, 286)
assert.equal(bounds.height, 72)
await screenshot(page, '06-collapsed.png')
await page.getByTestId('expand-button').click()
await page.getByTestId('note-card').waitFor({ state: 'visible' })
await page.waitForTimeout(900)
bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
assert.equal(bounds.width, 404)
assert.equal(bounds.height, 668)
console.log('9. collapse capsule and expand restore work')

// Drag the visible bottom-right grip to resize the window --------------------
const seHandle = page.getByTestId('resize-handle-se')
let seBox = await seHandle.boundingBox()
assert.ok(seBox, 'bottom-right resize handle should be visible')
const startX = seBox.x + seBox.width / 2
const startY = seBox.y + seBox.height / 2
await page.mouse.move(startX, startY)
await page.mouse.down()
await page.mouse.move(startX + 32, startY + 27, { steps: 6 })
await page.waitForTimeout(120)
await page.mouse.move(startX + 62, startY + 57, { steps: 6 })
await page.waitForTimeout(120)
await page.mouse.move(startX + 82, startY + 67, { steps: 6 })
await page.mouse.up()
bounds = await waitForBounds(app, (next) => next.width >= 450 && next.height >= 728)
assert.ok(bounds.width >= 450 && bounds.height >= 728)
assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-resize-direction')), false)
seBox = await page.getByTestId('resize-handle-se').boundingBox()
assert.ok(seBox && seBox.width === 15 && seBox.height === 15)
console.log(`9a. dragging the bottom-right handle resized the window to ${bounds.width}x${bounds.height}`)

// Pin and lock -------------------------------------------------------------
const pin = page.getByTestId('pin-button')
assert.equal(await pin.getAttribute('aria-pressed'), 'true')
await pin.click()
await page.waitForFunction(() => document.querySelector('[data-testid="pin-button"]')?.getAttribute('aria-pressed') === 'false')
assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), false)
await pin.click()
await page.waitForFunction(() => document.querySelector('[data-testid="pin-button"]')?.getAttribute('aria-pressed') === 'true')
assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), true)

const lock = page.getByTestId('lock-button')
await lock.click()
await page.waitForFunction(() => document.querySelector('[data-testid="lock-button"]')?.getAttribute('aria-pressed') === 'true')
await page.waitForFunction(() => document.documentElement.hasAttribute('data-mouse-locked'))
const firstTodo = page.locator('[data-testid="todo-item"]').first()
const rowStyleBefore = await firstTodo.evaluate((element) => {
  const style = getComputedStyle(element)
  return { background: style.backgroundColor, border: style.borderColor, shadow: style.boxShadow }
})
const todoBox = await firstTodo.boundingBox()
assert.ok(todoBox)
await page.mouse.move(todoBox.x + todoBox.width / 2, todoBox.y + todoBox.height / 2)
await page.waitForTimeout(220)
assert.equal(await firstTodo.evaluate((element) => element.matches(':hover')), false)
assert.deepEqual(
  await firstTodo.evaluate((element) => {
    const style = getComputedStyle(element)
    return { background: style.backgroundColor, border: style.borderColor, shadow: style.boxShadow }
  }),
  rowStyleBefore
)
assert.equal(await page.locator('.window-controls').evaluate((element) => getComputedStyle(element).pointerEvents), 'auto')
// Unlock through the page button itself, then lock again and use the page to
// collapse, expand and finally unlock once more.
await page.mouse.move(8, 300)
await page.waitForTimeout(80)
await lock.click()
await page.waitForFunction(() => document.querySelector('[data-testid="lock-button"]')?.getAttribute('aria-pressed') === 'false')
await lock.click()
await page.waitForFunction(() => document.querySelector('[data-testid="lock-button"]')?.getAttribute('aria-pressed') === 'true')
await page.getByTestId('collapse-button').click()
await page.getByTestId('collapsed-view').waitFor({ state: 'visible' })
let lockState = await page.evaluate(() => window.floatNotes.bootstrap())
assert.equal(lockState.window.locked, true)
assert.equal(lockState.window.mode, 'collapsed')
await page.getByTestId('expand-button').click()
await page.getByTestId('note-card').waitFor({ state: 'visible' })
lockState = await page.evaluate(() => window.floatNotes.bootstrap())
assert.equal(lockState.window.locked, true)
assert.equal(lockState.window.mode, 'expanded')
await page.getByTestId('lock-button').click()
await page.waitForFunction(() => document.querySelector('[data-testid="lock-button"]')?.getAttribute('aria-pressed') === 'false')
await page.waitForTimeout(350)
console.log('10. pin and lock state round-trip works; page unlock, collapse and expand while locked work')

// Trash: delete, restore, delete, purge ------------------------------------
newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.getByTestId('delete-todo').click()
await newItem.waitFor({ state: 'detached' })
await waitForCount(page, 3)
await page.getByTestId('trash-button').click()
newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.waitFor({ state: 'visible' })
await newItem.getByTestId('restore-todo').click()
await page.getByTestId('empty-trash').waitFor({ state: 'detached' })
await page.getByTestId('trash-button').click()
await waitForCount(page, 4)
newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.getByTestId('delete-todo').click()
await newItem.waitFor({ state: 'detached' })
await page.getByTestId('trash-button').click()
newItem = page.locator('[data-testid="todo-item"]', { hasText: 'E2E 新增待办' })
await newItem.waitFor({ state: 'visible' })
await newItem.getByTestId('purge-todo').click()
const confirmDialog = page.locator('.confirm-dialog')
await confirmDialog.waitFor({ state: 'visible' })
await page.getByTestId('confirm-danger').click()
await confirmDialog.waitFor({ state: 'detached' })
await page.getByTestId('empty-trash').waitFor({ state: 'detached' })
await page.getByTestId('trash-button').click()
await waitForCount(page, 3)
console.log('11. trash restore and permanent delete work')

// Persistence across restart ------------------------------------------------
await quick.fill('重启后还在')
await quick.press('Enter')
await page.locator('[data-testid="todo-item"]', { hasText: '重启后还在' }).waitFor({ state: 'visible' })
await page.getByTestId('settings-button').click()
await settingsSheet.waitFor({ state: 'visible' })
await page.getByTestId('theme-mint').click()
await page.waitForFunction(() => document.documentElement.dataset.theme === 'mint')
await settingsSheet.locator('.sheet-close').click()
await settingsSheet.waitFor({ state: 'detached' })
await waitToastGone(page)
await screenshot(page, '07-overview-mint.png')

await stop(app)
console.log('12. app closed cleanly')

const second = await launch()
await waitForCount(second.page, 4)
assert.equal(await second.page.locator('[data-testid="todo-item"]', { hasText: '重启后还在' }).count(), 1)
assert.equal(await second.page.evaluate(() => document.documentElement.dataset.theme), 'mint')
const restoredBounds = await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
assert.ok(restoredBounds.width >= 450 && restoredBounds.height >= 728, 'resized window dimensions should survive restart')
const persistedSettings = await second.page.evaluate(() => window.floatNotes.bootstrap())
assert.equal(persistedSettings.settings.opacity, 65)
const persistedOpacity = await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getOpacity())
assert.ok(Math.abs(persistedOpacity - 0.65) < 0.012, `unexpected restored opacity ${persistedOpacity}`)
await screenshot(second.page, '08-reopened-persisted.png')
await stop(second.app)

if (pageErrors.length > 0 || consoleErrors.length > 0) {
  console.error('Page errors:', pageErrors)
  console.error('Console errors:', consoleErrors)
  throw new Error('Renderer reported errors during E2E')
}

console.log('E2E PASS: all flows verified. Screenshots saved to', screenshotsDir)

if (process.env.FLOAT_NOTES_KEEP_E2E !== '1') {
  fs.rmSync(testRoot, { recursive: true, force: true })
}
