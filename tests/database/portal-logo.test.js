// /portal/logo: the restaurant's logo on the diner's page, in the portal and the console.
// Every test runs in a transaction that is rolled back; uploads go to the fake storage.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { openHarness } from './api-harness.js';

const harness = openHarness();
after(() => harness.close());

/** A half-transparent PNG as the portal would send it. */
async function logo(width = 1200, height = 800) {
  const png = await sharp({ create: { width, height, channels: 4, background: '#c0392b80' } }).png().toBuffer();
  return { dataUrl: `data:image/png;base64,${png.toString('base64')}` };
}

/** A restaurant with one table, a caller for its owner and what its diner page shows as the logo. */
async function setup(api) {
  const restaurant = await api.restaurant();
  const owner = (method, path, body) => api.call(method, `/portal${path}`, { token: restaurant.ownerToken, body });
  const table = (await owner('POST', '/dine-in/tables', { number: 1, seats: 2, branchId: restaurant.mainBranchId })).body.tables[0];
  const dinerLogo = async () => (await api.call('GET', `/public/tables/${table.token}`)).body.restaurant.logoUrl;
  return { ...restaurant, owner, table, dinerLogo };
}

test('the owner sets a logo: a JPEG of at most 512 px, shown on the diner page, the portal and the console; then removed', () => harness.run(async (api) => {
  const here = await setup(api);
  assert.equal(await here.dinerLogo(), null, 'no logo yet: the initials');
  const diner = await api.listen({ type: 'hello', app: 'diner', tableToken: here.table.token });
  await diner.ready();

  const uploaded = await here.owner('PUT', '/logo', await logo());
  assert.equal(uploaded.status, 200);
  assert.deepEqual(Object.keys(uploaded.body), ['logoUrl']);
  assert.match(uploaded.body.logoUrl, new RegExp(`/storage/v1/object/public/menus/${here.id}/logo-[0-9a-f-]{36}\\.jpg$`));
  const stored = await sharp(api.photos.uploads[0].buffer).metadata();
  assert.deepEqual([stored.format, stored.width, stored.height, stored.hasAlpha], ['jpeg', 512, 341, false], 'never the upload as given');
  await diner.event('account.updated');

  assert.equal(await here.dinerLogo(), uploaded.body.logoUrl);
  assert.equal((await here.owner('GET', '/me')).body.tenant.logoUrl, uploaded.body.logoUrl);
  const detail = await api.call('GET', `/admin/tenants/${here.id}`, { token: api.admin() });
  assert.equal(detail.body.tenant.logoUrl, uploaded.body.logoUrl);

  // A new logo takes over; the old file is left for the daily clean-up. Small logos aren't enlarged.
  const replaced = await here.owner('PUT', '/logo', await logo(300, 300));
  assert.notEqual(replaced.body.logoUrl, uploaded.body.logoUrl);
  assert.equal(await here.dinerLogo(), replaced.body.logoUrl);
  const small = await sharp(api.photos.uploads[1].buffer).metadata();
  assert.deepEqual([small.width, small.height], [300, 300]);
  assert.deepEqual(api.photos.removed, []);

  const removed = await here.owner('DELETE', '/logo');
  assert.deepEqual([removed.status, removed.body], [200, { logoUrl: null }]);
  assert.equal(await here.dinerLogo(), null);
  assert.equal((await here.owner('GET', '/me')).body.tenant.logoUrl, null);
}));

test('only the owner, only real pictures, and no changes once overdue for 30 days or suspended', () => harness.run(async (api) => {
  const here = await setup(api);
  const staff = await api.addStaff(here.id, here.mainBranchId);
  const asStaff = (method, body) => api.call(method, '/portal/logo', { token: staff.token, body });
  assert.deepEqual([(await asStaff('PUT', await logo())).body.code, (await asStaff('DELETE')).body.code], ['forbidden', 'forbidden']);
  assert.equal((await api.call('PUT', '/portal/logo', { body: await logo() })).status, 401, 'large bodies only after sign-in');

  for (const [dataUrl, code] of [
    ['data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'invalid_photo'],
    [`data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`, 'invalid_photo'],
    [`data:image/png;base64,${Buffer.from('not really a picture').toString('base64')}`, 'invalid_photo'],
    ['https://example.com/logo.png', 'invalid_photo'],
    [`data:image/jpeg;base64,${'A'.repeat(11_400_000)}`, 'photo_too_large'],
    [`data:image/jpeg;base64,${'A'.repeat(13_000_000)}`, 'photo_too_large'],
  ]) {
    const response = await here.owner('PUT', '/logo', { dataUrl });
    assert.deepEqual([response.status, response.body.code], [code === 'invalid_photo' ? 422 : 413, code]);
  }
  assert.equal((await here.owner('PUT', '/logo', {})).body.code, 'invalid_photo');

  await api.sql`update dinein.subscriptions set status = 'past_due', past_due_since = now() - interval '30 days 1 hour' where tenant_id = ${here.id}`;
  assert.deepEqual([(await here.owner('PUT', '/logo', await logo())).body.code, (await here.owner('DELETE', '/logo')).body.code], ['account_paused', 'account_paused']);
  await api.sql`update dinein.subscriptions set status = 'suspended' where tenant_id = ${here.id}`;
  assert.equal((await here.owner('PUT', '/logo', await logo())).body.code, 'account_paused', 'suspended is read-only');

  assert.equal(api.photos.uploads.length, 0, 'nothing was stored');
  assert.equal(await here.dinerLogo(), null);
}));

test('a logo belongs to one restaurant: another owner can neither change it nor hear about it', () => harness.run(async (api) => {
  const mine = await setup(api);
  const theirs = await setup(api);
  const theirLogo = (await theirs.owner('PUT', '/logo', await logo())).body.logoUrl;
  const theirDiner = await api.listen({ type: 'hello', app: 'diner', tableToken: theirs.table.token });
  await theirDiner.ready();

  // The restaurant comes from the owner's sign-in; naming another in the body changes nothing.
  const set = await mine.owner('PUT', '/logo', { ...(await logo()), tenantId: theirs.id });
  assert.equal(set.status, 200);
  assert.ok(set.body.logoUrl.includes(`/menus/${mine.id}/logo-`), 'stored in my own folder');
  assert.equal(await theirs.dinerLogo(), theirLogo);
  assert.equal(await mine.dinerLogo(), set.body.logoUrl);

  assert.equal((await mine.owner('DELETE', '/logo', { tenantId: theirs.id })).status, 200);
  assert.equal(await mine.dinerLogo(), null);
  assert.equal(await theirs.dinerLogo(), theirLogo, 'their logo stays');
  assert.equal((await theirs.owner('GET', '/me')).body.tenant.logoUrl, theirLogo);

  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(theirDiner.events(), [], 'their diners heard nothing of my changes');
}));
