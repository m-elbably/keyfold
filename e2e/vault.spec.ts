import { expect, test, type Page } from '@playwright/test';
import { TEST_ACCOUNT } from './test-account';

// One account, one page: the flows build on each other the way a person uses the vault.
test.describe.configure({ mode: 'serial' });

let page: Page;
const policyViolations: string[] = [];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  // Any CSP or Trusted Types violation fails the run: the policy must not break the app.
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy|Trusted(HTML|Script|ScriptURL)|requires 'Trusted/i.test(message.text())) {
      policyViolations.push(message.text());
    }
  });
});

test.afterEach(() => {
  expect(policyViolations, 'CSP / Trusted Types violations').toEqual([]);
});

test.afterAll(async () => {
  await page.close();
});

const passwordInputs = () => page.locator('input[type="password"]');
const detail = () => page.locator('.detail-pane');
const dialog = (name: string | RegExp) => page.getByRole('dialog', { name });

async function navigateInApp(path: string) {
  // Client-side navigation keeps the unlocked session (a reload would lock the vault).
  await page.evaluate((target) => history.pushState(null, '', target), path);
}

async function startNewItem(type: string) {
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: type, exact: true }).click();
}

async function saveEditor() {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
}

test('the app is served with the strict content security policy', async () => {
  const response = await page.request.get('/');
  const csp = response.headers()['content-security-policy'] || '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).toContain("require-trusted-types-for 'script'");
  expect(response.headers()['x-frame-options']).toBe('DENY');
});

test('a fresh instance registers the first account and logs in', async () => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/register$/);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(TEST_ACCOUNT.name);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(TEST_ACCOUNT.email);
  await passwordInputs().nth(0).fill(TEST_ACCOUNT.masterPassword);
  await passwordInputs().nth(1).fill(TEST_ACCOUNT.masterPassword);
  await page.getByRole('button', { name: 'Create Account', exact: true }).click();

  await expect(page).toHaveURL(/\/login$/);
  await passwordInputs().first().fill(TEST_ACCOUNT.masterPassword);
  await page.getByRole('button', { name: 'Log In', exact: true }).click();
  await expect(page).toHaveURL(/\/vault$/);
  await expect(page.getByText('No items')).toBeVisible();
});

test('a new login is saved, selected and shown in the list', async () => {
  await startNewItem('Login');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('GitHub');
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill('octo');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('first-pass-1');
  await saveEditor();

  await expect(page.getByRole('listbox', { name: 'All Items' }).getByText('GitHub')).toBeVisible();
  await expect(detail().getByRole('heading', { name: 'GitHub' })).toBeVisible();
  await expect(detail().getByText('octo')).toBeVisible();
  await expect(detail().getByText('first-pass-1')).toHaveCount(0);
});

test('item history shows what an edit replaced and restores it', async () => {
  await detail().getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('second-pass-2');
  await saveEditor();
  await expect(page.getByText('Item updated')).toBeVisible();

  await detail().getByRole('button', { name: 'Item History' }).click();
  const history = dialog('Item History');
  await expect(history.getByText('Differs from current: Password')).toBeVisible();
  await expect(history.getByText('first-pass-1')).toHaveCount(0);
  await history.getByRole('button', { name: 'Reveal' }).click();
  await expect(history.getByText('first-pass-1')).toBeVisible();
  await expect(history.getByText('second-pass-2')).toBeVisible();

  await history.getByRole('button', { name: 'Restore' }).click();
  await history.locator('.item-history-confirm').getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Version restored')).toBeVisible();
  await expect(history).toHaveCount(0);

  // The restored state replaced the edit, which is now the newest version.
  await detail().getByRole('button', { name: 'Item History' }).click();
  await expect(history.locator('.item-history-entry')).toHaveCount(2);
  await history.getByRole('button', { name: 'Reveal' }).first().click();
  await expect(history.locator('.item-history-entry').first().getByText('second-pass-2')).toBeVisible();
  await history.getByRole('button', { name: 'Close' }).click();
});

test('a folder is created and an item is filed into it', async () => {
  await page.getByRole('button', { name: 'Create Folder' }).first().click();
  const folderDialog = page.getByRole('dialog');
  await folderDialog.getByRole('textbox').fill('Work');
  await folderDialog.getByRole('button', { name: /^(Create|Save|Confirm)/ }).click();
  await expect(page.getByRole('treeitem', { name: /Work/ })).toBeVisible();

  await detail().getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('select:has(option:text-is("No Folder"))').selectOption({ label: 'Work' });
  await saveEditor();
  await expect(page.getByText('Item updated')).toBeVisible();

  await page.getByRole('treeitem', { name: /Work/ }).click();
  await expect(page.locator('.item-list-title')).toHaveText('Work');
  await expect(page.getByRole('listbox').getByText('GitHub')).toBeVisible();
  await page.getByRole('treeitem', { name: /All Items/ }).click();
});

test('an item with master password reprompt stays locked until the password is entered', async () => {
  await startNewItem('Login');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Bank');
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill('saver');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('bank-secret-9');
  await page.getByRole('checkbox', { name: 'Master password reprompt' }).check();
  await saveEditor();

  await expect(detail().getByRole('heading', { name: 'Bank' })).toBeVisible();
  await expect(detail().getByText('saver')).toHaveCount(0);
  await detail().getByRole('button', { name: 'Unlock Details' }).click();
  const reprompt = page.getByRole('dialog');
  await reprompt.locator('input[type="password"]').fill(TEST_ACCOUNT.masterPassword);
  await reprompt.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(detail().getByText('saver')).toBeVisible();
});

test('the command palette jumps to an item', async () => {
  await page.keyboard.press('Control+k');
  await page.keyboard.type('git');
  await expect(page.locator('.palette').getByText('GitHub')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(detail().getByRole('heading', { name: 'GitHub' })).toBeVisible();
});

test('locking the vault asks for the master password again', async () => {
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByText('Unlock Vault')).toBeVisible();
  await passwordInputs().first().fill(TEST_ACCOUNT.masterPassword);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'All Items' }).getByText('GitHub')).toBeVisible();
});

test('a Bitwarden JSON export imports into the vault', async () => {
  await navigateInApp('/import');
  const exportFile = {
    encrypted: false,
    folders: [],
    items: [{ type: 1, name: 'Imported Router', favorite: false, login: { username: 'admin', password: 'router-pass', uris: [] } }],
  };
  await page.locator('input[type="file"]').setInputFiles({
    name: 'bitwarden_export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exportFile)),
  });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText(/imported|import complete/i).first()).toBeVisible();

  await navigateInApp('/vault');
  await expect(page.getByRole('listbox', { name: 'All Items' }).getByText('Imported Router')).toBeVisible();
});
