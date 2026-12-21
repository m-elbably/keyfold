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
  const versions = history.locator('.history-versions button');
  const password = history.getByRole('region', { name: 'Password' });
  await expect(versions).toHaveCount(2);
  await expect(versions.first()).toContainText('Password');
  await expect(history.getByText('first-pass-1')).toHaveCount(0);
  await history.getByRole('button', { name: 'Show values' }).click();
  await expect(password.locator('del')).toHaveText('first-pass-1');
  await expect(password.locator('ins')).toHaveText('second-pass-2');

  await versions.nth(1).click();
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await history.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('Version restored')).toBeVisible();
  await expect(history).toHaveCount(0);

  // The restored state replaced the edit, which is now the newest earlier version.
  await detail().getByRole('button', { name: 'Item History' }).click();
  await expect(versions).toHaveCount(3);
  await history.getByRole('button', { name: 'Show values' }).click();
  await expect(password.locator('del')).toHaveText('second-pass-2');
  await expect(password.locator('ins')).toHaveText('first-pass-1');
  await history.getByRole('button', { name: 'Close' }).click();

  // Restoring keeps the password log and adds the password it replaced.
  await detail().getByRole('button', { name: 'Password History' }).click();
  const passwords = dialog('Password History');
  await expect(passwords.getByRole('listitem')).toHaveCount(2);
  await passwords.getByRole('button', { name: 'Reveal' }).first().click();
  await expect(passwords.getByRole('listitem').first()).toContainText('second-pass-2');
  await passwords.getByRole('button', { name: 'Close' }).click();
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
  await page.getByRole('button', { name: /^All Items/ }).click();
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

test('settings replace the sidebar and Back returns to the page before', async () => {
  const account = page.getByRole('button', { name: TEST_ACCOUNT.name });
  await page.getByRole('link', { name: 'Generator' }).click();
  await account.click();
  await expect(page.getByRole('menuitem', { name: 'Sign Out' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Settings' }).click();

  const settings = page.getByRole('navigation', { name: 'Settings' });
  await expect(settings.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('treeitem')).toHaveCount(0);
  await settings.getByRole('link', { name: 'Two-step login' }).click();
  await expect(page.getByText('Authenticator app', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/generator$/);
  await expect(settings).toHaveCount(0);
  await page.getByRole('button', { name: /^All Items/ }).click();
});

test('a domain rule needs two domains and is saved at once', async () => {
  await navigateInApp('/settings/domain-rules');
  const custom = page.getByRole('region', { name: 'Custom equivalent domains' });
  await custom.getByRole('button', { name: 'Add', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('first-site.com');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('textbox').fill('first-site.com\nsecond-site.com');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const toggle = custom.getByRole('switch', { name: 'first-site.com' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  // Reads the rules back from the server.
  const reload = page.waitForResponse((response) => response.url().includes('/settings/domains') && response.request().method() === 'GET');
  await page.getByRole('button', { name: 'Sync', exact: true }).last().click();
  await reload;
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(custom.getByText('second-site.com')).toBeVisible();
  await navigateInApp('/vault');
});

test('the row icon selects, and bulk edit shows its changes before applying them', async () => {
  await navigateInApp('/vault');
  const list = page.getByRole('listbox', { name: 'All Items' });
  const toolbar = page.getByRole('toolbar', { name: /selected/ });
  await list.getByRole('option', { name: /GitHub/ }).locator('.list-row-icon').click();
  await expect(toolbar).toHaveAccessibleName('1 selected');
  await toolbar.getByRole('button', { name: 'Cancel' }).click();
  await expect(toolbar).toHaveCount(0);

  await startNewItem('Login');
  // The title switches the type.
  await dialog('New Login').getByRole('button', { name: 'New Login' }).click();
  await page.getByRole('menuitemradio', { name: 'Note' }).click();
  const editor = dialog('New Secure Note');
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Bulk note');
  await editor.getByRole('button', { name: 'Import .env' }).click();
  await dialog('Import .env').locator('input[type="file"]').setInputFiles({ name: '.env', mimeType: 'text/plain', buffer: Buffer.from('KEEP=1\nEDIT=old\nDROP=x') });
  await expect(dialog('Import .env').getByRole('complementary', { name: 'Changes' })).toContainText('3 added');
  await dialog('Import .env').getByRole('button', { name: 'Import', exact: true }).click();

  await editor.getByRole('button', { name: 'Bulk edit' }).click();
  const bulk = dialog('Bulk edit');
  await bulk.locator('textarea').fill('KEEP=1\nEDIT=new\nnot a pair');
  const changes = bulk.getByRole('complementary', { name: 'Changes' });
  await expect(changes).toContainText('1 removed');
  await expect(changes).toContainText('DROP');
  await expect(changes).not.toContainText('KEEP');
  await expect(bulk.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await bulk.locator('textarea').fill('KEEP=1\nEDIT=new');
  await bulk.getByRole('button', { name: 'Apply' }).click();
  await expect(editor.getByRole('textbox', { name: 'EDIT' })).toHaveValue('new');
  await expect(editor.getByRole('textbox', { name: 'DROP' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(editor).toHaveCount(0);
});

test('a Send is created, loses its password on request and is deleted after a confirmation', async () => {
  await navigateInApp('/sends');
  await page.getByRole('button', { name: 'New Send' }).first().click();
  const editor = dialog('New Send');
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Wifi');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor.getByRole('alert')).toBeVisible();
  await editor.getByRole('textbox', { name: 'Text', exact: true }).fill('guest-network-key');
  await editor.locator('input[autocomplete="new-password"]').fill('send-pass-1');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toHaveCount(0);

  const row = page.getByRole('option', { name: /Wifi/ });
  await row.click();
  const guarded = detail().getByText('This send is password protected.');
  await expect(detail().getByText('guest-network-key')).toBeVisible();
  await expect(guarded).toBeVisible();

  // An edit that leaves the password alone keeps it.
  await detail().getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog('Edit Send').getByRole('textbox', { name: 'Notes' }).fill('for visitors');
  await dialog('Edit Send').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(detail().getByText('for visitors')).toBeVisible();
  await expect(guarded).toBeVisible();

  await detail().getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog('Edit Send').getByRole('button', { name: 'Remove: Password' }).click();
  await dialog('Edit Send').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog('Edit Send')).toHaveCount(0);
  await expect(guarded).toHaveCount(0);

  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(row).toHaveCount(0);
  await navigateInApp('/vault');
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
    items: [
      { type: 1, name: 'Imported Router', favorite: false, login: { username: 'admin', password: 'router-pass', uris: [] } },
      // Username without a password: its detail view once crashed on the empty strength meter.
      { type: 1, name: 'Imported Forum', favorite: false, login: { username: 'lurker', password: null, uris: [] } },
    ],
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
  await page.getByRole('listbox', { name: 'All Items' }).getByText('Imported Forum').click();
  await expect(detail().getByText('lurker')).toBeVisible();
});

test('an item moved to a folder can be edited right after', async () => {
  // The move bumps the revision date server-side; a stale local copy once failed the next save as a conflict.
  await page.getByRole('listbox', { name: 'All Items' }).getByText('Imported Router').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
  const moveDialog = dialog('Move Selected Items');
  await moveDialog.locator('select').selectOption({ label: 'Work' });
  await moveDialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('Moved selected items')).toBeVisible();

  await page.getByRole('listbox', { name: 'All Items' }).getByText('Imported Router').click();
  await detail().getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill('router-admin');
  await saveEditor();
  await expect(page.getByText('Item updated')).toBeVisible();
  await expect(page.getByText(/changed in another client/)).toHaveCount(0);
});

// --- Environments, compare and fill-in ---------------------------------------

async function createFolder(name: string) {
  await page.getByRole('button', { name: 'Create Folder' }).first().click();
  const folderDialog = page.getByRole('dialog');
  await folderDialog.getByRole('textbox').fill(name);
  await folderDialog.getByRole('button', { name: /^(Create|Save|Confirm)/ }).click();
  await expect(folderDialog).toHaveCount(0);
}

async function createEnvNote(folderLeaf: string, dotenv: string) {
  await startNewItem('Note');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Backend env');
  const folderSelect = page.locator('select:has(option:text-is("No Folder"))');
  // Picker labels are indented by depth, so match the option by its trimmed text.
  const value = await folderSelect.locator('option').evaluateAll(
    (options, leaf) => (options as HTMLOptionElement[]).find((o) => o.textContent!.trim() === leaf)!.value,
    folderLeaf
  );
  await folderSelect.selectOption(value);
  await page.getByRole('button', { name: 'Import .env' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import .env' });
  await importDialog.locator('textarea').fill(dotenv);
  await importDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await saveEditor();
  await expect(detail().getByRole('heading', { name: 'Backend env' })).toBeVisible();
}

const envTabs = () => detail().getByRole('navigation', { name: 'Environments' });
const compareDialog = () => page.getByRole('dialog', { name: /^Compare/ });
const compareRow = (label: string) => compareDialog().locator('tbody tr', { has: page.locator('.compare-field-label', { hasText: new RegExp(`^${label}$`) }) });

test('items with one name in sibling folders show as environments', async () => {
  await navigateInApp('/vault');
  await createFolder('Acme');
  await createFolder('Acme/prod');
  await createFolder('Acme/dev');
  await createEnvNote('prod', 'DATABASE_URL=postgres://prod-db\nREGION=eu-central-1\nSENTRY_DSN=https://sentry.example/1');
  await createEnvNote('dev', '# local overrides\nDATABASE_URL="postgres://dev-db"\nREGION=eu-central-1\nexport DEBUG=true');

  // Pipeline order, not alphabetical: dev before prod.
  await expect(envTabs().locator('.detail-env')).toHaveText(['dev', 'prod']);
  await expect(envTabs().getByRole('button', { name: 'dev' })).toHaveAttribute('aria-current', 'page');
  await envTabs().getByRole('button', { name: 'prod' }).click();
  await expect(detail().locator('.detail-crumbs')).toContainText('prod');
  await expect(envTabs().getByRole('button', { name: 'prod' })).toHaveAttribute('aria-current', 'page');
});

test('an item alone in its folder shows no environment tabs', async () => {
  await page.getByRole('listbox', { name: 'All Items' }).getByText('GitHub').click();
  await expect(detail().getByRole('heading', { name: 'GitHub' })).toBeVisible();
  await expect(envTabs()).toHaveCount(0);
});

test('compare lists each field as same, differs or missing, with secrets masked', async () => {
  // The list shows both environments as one row, which opens them side by side.
  await expect(page.getByRole('listbox', { name: 'All Items' }).getByText('Backend env')).toHaveCount(1);
  await page.getByRole('listbox', { name: 'All Items' }).getByText('Backend env').click();
  await expect(detail().locator('thead th')).toHaveText(['Variable', 'dev', 'prod']);
  await expect(detail().getByText('postgres://dev-db')).toHaveCount(0);
  await detail().getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Compare' }).click();
  await expect(compareDialog()).toHaveAccessibleName('Compare environments: Backend env');
  await expect(compareDialog().locator('thead th')).toHaveText(['', 'dev', 'prod']);

  await expect(compareRow('DATABASE_URL').locator('.compare-badge')).toHaveText('Differs');
  await expect(compareRow('REGION').locator('.compare-badge')).toHaveText('Same');
  await expect(compareRow('DEBUG').locator('.compare-badge')).toHaveText('Missing');
  await expect(compareRow('SENTRY_DSN').locator('.compare-badge')).toHaveText('Missing');
  await expect(compareDialog().getByText('3 of 4 fields differ or are missing')).toBeVisible();

  // Imported .env values are hidden fields: masked until revealed.
  await expect(compareDialog().getByText('postgres://dev-db')).toHaveCount(0);
  await compareDialog().getByRole('button', { name: 'Reveal' }).click();
  await expect(compareRow('DATABASE_URL')).toContainText('postgres://dev-db');
  await expect(compareRow('DATABASE_URL')).toContainText('postgres://prod-db');

  await compareDialog().getByRole('checkbox', { name: 'Only differences' }).check();
  await expect(compareRow('REGION')).toHaveCount(0);
  await expect(compareDialog().locator('tbody tr')).toHaveCount(3);
  await compareDialog().getByRole('checkbox', { name: 'Only differences' }).uncheck();
});

test('a missing field is filled in from another environment and saved', async () => {
  await compareDialog().getByRole('button', { name: 'Add DEBUG to prod' }).click();
  await page.getByRole('menuitem', { name: 'Use value from dev' }).click();
  await expect(page.getByText('DEBUG added to 1 items')).toBeVisible();
  // One summary instead of a notice per saved item.
  await expect(page.getByText('Item updated')).toHaveCount(0);
  await expect(compareRow('DEBUG').locator('.compare-badge')).toHaveText('Same');
  await expect(compareDialog().getByText('2 of 4 fields differ or are missing')).toBeVisible();

  // Filled in empty: the field exists in dev now, with no value to show.
  await compareDialog().getByRole('button', { name: 'Add SENTRY_DSN to dev' }).click();
  // Escape closes only the menu, not the dialog under it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(compareDialog()).toBeVisible();
  await compareDialog().getByRole('button', { name: 'Add SENTRY_DSN to dev' }).click();
  await page.getByRole('menuitem', { name: 'Add empty' }).click();
  await expect(page.getByText('SENTRY_DSN added to 1 items')).toBeVisible();
  // The empty placeholder counts as present: no longer missing, but different from prod's value.
  await expect(compareRow('SENTRY_DSN').locator('.compare-badge')).toHaveText('Differs');
  await expect(compareRow('SENTRY_DSN')).toContainText('Empty');
  await expect(compareRow('SENTRY_DSN').getByRole('button', { name: /^Add / })).toHaveCount(0);
  await expect(compareDialog().getByText('2 of 4 fields differ or are missing')).toBeVisible();

  // Clicking a column header opens that environment.
  await compareDialog().getByRole('button', { name: 'prod' }).click();
  await expect(compareDialog()).toHaveCount(0);
  await expect(envTabs().getByRole('button', { name: 'prod' })).toHaveAttribute('aria-current', 'page');
  await expect(detail().getByText('DEBUG', { exact: true })).toBeVisible();
  await envTabs().getByRole('button', { name: 'dev' }).click();
  const placeholder = detail().locator('.detail-field', { hasText: 'SENTRY_DSN' });
  await expect(placeholder.locator('.detail-field-empty')).toHaveText('—');
});

test('the environments table edits several items in one save', async () => {
  await page.getByRole('listbox', { name: 'All Items' }).getByText('Backend env').click();
  await detail().getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit Backend env' });
  await editor.getByRole('textbox', { name: 'REGION prod' }).fill('us-east-1');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await detail().getByRole('button', { name: 'Show values' }).click();
  await expect(detail().getByRole('row', { name: /REGION/ })).toContainText('eu-central-1');
  await expect(detail().getByRole('row', { name: /REGION/ })).toContainText('us-east-1');

  // The table has the history of each environment too.
  await detail().getByRole('button', { name: 'Item History' }).click();
  const history = dialog('Item History');
  await history.getByRole('button', { name: 'prod', exact: true }).click();
  await expect(history.getByRole('region', { name: 'REGION' })).toBeVisible();
  await history.getByRole('button', { name: 'Show values' }).click();
  await expect(history.getByRole('region', { name: 'REGION' }).locator('ins')).toHaveText('us-east-1');
  await history.getByRole('button', { name: 'Close' }).click();
  await detail().getByRole('button', { name: 'dev', exact: true }).first().click();
});

test('filling a field is recorded in item history', async () => {
  await envTabs().getByRole('button', { name: 'prod' }).click();
  await detail().getByRole('button', { name: 'Item History' }).click();
  const versions = dialog('Item History').locator('.history-versions button');
  await expect(versions.nth(0)).toContainText('REGION');
  await expect(versions.nth(1)).toContainText('DEBUG');
  await dialog('Item History').getByRole('button', { name: 'Close' }).click();
  await envTabs().getByRole('button', { name: 'dev' }).click();
});

test('copy as .env puts the fields on the clipboard in dotenv form', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await detail().getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Copy as .env' }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('DATABASE_URL=postgres://dev-db');
  expect(text).toContain('DEBUG=true');
  expect(text).toMatch(/SENTRY_DSN=(""|)$/m);
});

test('any selected items can be compared, and reprompt items stay locked', async () => {
  const list = page.getByRole('listbox', { name: 'All Items' });
  await list.getByText('GitHub').click({ modifiers: ['ControlOrMeta'] });
  await list.getByText('Bank').click({ modifiers: ['ControlOrMeta'] });
  await page.getByRole('toolbar').getByRole('button', { name: 'Compare items' }).click();
  await expect(compareDialog()).toHaveAccessibleName('Compare items');
  const headers = compareDialog().locator('thead th');
  await expect(headers).toContainText(['GitHub', 'Bank']);

  // The Bank column is locked: no values, and its fields take no part in the comparison.
  await expect(compareDialog().getByText('saver')).toHaveCount(0);
  await expect(compareDialog().getByText('bank-secret-9')).toHaveCount(0);
  await expect(compareDialog().locator('td .lucide-lock').first()).toBeVisible();
  await expect(compareRow('Username')).toContainText('octo');
  await expect(compareRow('Username').getByRole('button', { name: /^Add / })).toHaveCount(0);
  await compareDialog().getByRole('button', { name: 'Close' }).click();
  await page.getByRole('toolbar').getByRole('button', { name: 'Cancel' }).click();
});

test('compare is offered only for 2 to 6 selected items', async () => {
  const list = page.getByRole('listbox', { name: 'All Items' });
  const toolbar = page.getByRole('toolbar', { name: /selected/ });
  const compareButton = toolbar.getByRole('button', { name: 'Compare items' });

  // Ctrl-clicking the open item selects just that one.
  await list.getByText('GitHub').click();
  await list.getByText('GitHub').click({ modifiers: ['ControlOrMeta'] });
  await expect(toolbar).toHaveAccessibleName('1 selected');
  await expect(compareButton).toHaveCount(0);
  await list.getByText('Bank').click({ modifiers: ['ControlOrMeta'] });
  await expect(compareButton).toBeVisible();
  await toolbar.getByRole('button', { name: 'Cancel' }).click();

  // Seven items: past the limit of six columns.
  await navigateInApp('/import');
  const items = ['Extra 1'].map((name) => ({ type: 2, name, secureNote: { type: 0 }, notes: 'n' }));
  await page.locator('input[type="file"]').setInputFiles({
    name: 'bitwarden_export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ encrypted: false, folders: [], items })),
  });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText(/imported|import complete/i).first()).toBeVisible();
  await navigateInApp('/vault');
  await expect(list.getByText('Extra 1')).toBeVisible();
  // Six rows for seven items: the two environments share one.
  await expect(list.getByRole('option')).toHaveCount(6);
  await list.getByText('GitHub').click({ modifiers: ['ControlOrMeta'] });
  await toolbar.getByRole('button', { name: 'Select All' }).click();
  await expect(toolbar).toHaveAccessibleName('7 selected');
  await expect(compareButton).toHaveCount(0);
  await toolbar.getByRole('button', { name: 'Cancel' }).click();
});

// --- App shell resilience (these reload the page, which locks the vault) ----------

test('a failed lazy chunk after a deploy reloads the page once, not in a loop', async () => {
  await page.evaluate(() => sessionStorage.removeItem('keyfold.chunkReloadAt'));
  await Promise.all([
    page.waitForEvent('load'),
    page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))),
  ]);
  await expect(page.getByText('Unlock Vault')).toBeVisible();

  // A second failure right after must not reload again.
  await page.evaluate(() => { (window as any).__stillHere = true; });
  const prevented = await page.evaluate(() => {
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__stillHere)).toBe(true);
});

test('the service worker serves the app shell while offline', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // Make sure this page is controlled, then go offline and reload.
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await page.context().setOffline(true);
  try {
    await page.reload();
    await expect(page.getByText('Unlock Vault')).toBeVisible();
    // The page came from the service worker, not a lucky network response.
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(page.getByText('Offline').first()).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
});
