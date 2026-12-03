// Unit tests for signup-notify caller authorization (mocks only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identifyCaller, mayNotifyForOrg, directorLookup, resolveTeamTarget } from '../supabase/functions/signup-notify/handler.ts';

const SECRET = 'internal-hook-secret-for-tests-0123456789abcdef';
const USER = { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', email: 'member@example.com' };
const getUser = async (t: string) => (t === 'valid-user-jwt' ? USER : null);
const r = (h: Record<string, string> = {}) => new Request('http://x/signup-notify', { method: 'POST', headers: h, body: '{}' });

test('anonymous, anon-key and forged callers are rejected', async () => {
  assert.equal(await identifyCaller(r(), { internalSecret: SECRET, getUser }), null);
  assert.equal(await identifyCaller(r({ Authorization: 'Bearer public-anon-key' }), { internalSecret: SECRET, getUser }), null);
  assert.equal(await identifyCaller(r({ 'x-internal-secret': SECRET.slice(0, -1) }), { internalSecret: SECRET, getUser }), null);
  assert.equal(await identifyCaller(r({ Authorization: 'Bearer x' }), { internalSecret: SECRET, getUser: async () => { throw new Error('auth down'); } }), null);
});

test('trigger/sweep with the Vault secret are internal callers', async () => {
  assert.deepEqual(await identifyCaller(r({ 'x-internal-secret': SECRET }), { internalSecret: SECRET, getUser }), { kind: 'internal' });
});

test('internal secret fails closed when unset or too short', async () => {
  assert.equal(await identifyCaller(r({ 'x-internal-secret': '' }), { internalSecret: '', getUser }), null);
  assert.equal(await identifyCaller(r({ 'x-internal-secret': 'short' }), { internalSecret: 'short', getUser }), null);
  assert.equal(await identifyCaller(r({ 'x-internal-secret': 'undefined' }), { internalSecret: undefined, getUser }), null);
});

test('signed-in user is identified', async () => {
  const c = await identifyCaller(r({ Authorization: 'Bearer valid-user-jwt' }), { internalSecret: SECRET, getUser });
  assert.deepEqual(c, { kind: 'user', userId: USER.id, email: USER.email });
});

test('director path: user may only notify for own org; internal for any', () => {
  const user = { kind: 'user' as const, userId: USER.id, email: USER.email };
  assert.equal(mayNotifyForOrg(user, { id: USER.id }), true);
  assert.equal(mayNotifyForOrg(user, { id: 'other', owner_id: USER.id }), true);
  assert.equal(mayNotifyForOrg(user, { id: 'other', owner_id: 'someone-else' }), false);
  assert.equal(mayNotifyForOrg(user, { id: 'other', owner_id: null }), false);
  assert.equal(mayNotifyForOrg({ kind: 'internal' }, { id: 'other' }), true);
});

test('director path: users cannot look up orgs by email', () => {
  const user = { kind: 'user' as const, userId: USER.id, email: USER.email };
  assert.equal(directorLookup(user, { org_email: 'victim@example.com' }), null);
  assert.deepEqual(directorLookup(user, { org_id: USER.id, org_email: 'victim@example.com' }), { org_id: USER.id });
  assert.deepEqual(directorLookup({ kind: 'internal' }, { org_email: 'a@b.co' }), { org_id: undefined, org_email: 'a@b.co' });
});

test('team path: a user can only email themselves, with org data from the database', async () => {
  const user = { kind: 'user' as const, userId: USER.id, email: USER.email };
  const t = await resolveTeamTarget(user,
    { org_email: 'victim@example.com', team_org_name: '<a href="https://phish">Click</a>', team_role: 'co_director' },
    async () => ({ org_id: 'org-1', role: 'crew', org_name: 'Real Home', signup_domain: 'bintrove.com', vertical: 'home' }));
  assert.equal(t.ok, true);
  if (t.ok) { assert.equal(t.to, USER.email); assert.equal(t.orgName, 'Real Home'); assert.equal(t.role, 'crew'); }
});

test('team path: user with no membership is refused', async () => {
  const t = await resolveTeamTarget({ kind: 'user', userId: USER.id, email: USER.email }, {}, async () => null);
  assert.deepEqual(t, { ok: false, status: 403, error: 'forbidden' });
});

test('team path: internal caller keeps trigger-supplied values', async () => {
  const t = await resolveTeamTarget({ kind: 'internal' }, { org_email: 'm@example.com', team_org_name: 'Org', team_role: 'house' }, async () => null);
  assert.equal(t.ok && t.to, 'm@example.com');
});
