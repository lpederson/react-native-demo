/**
 * Runs the Worker in Wrangler's local copy of the Cloudflare runtime, in dev
 * mode (codes come back in the response instead of being sent), and talks
 * to it like the app does.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8790 + Math.floor(Math.random() * 100);
const ADMIN = 'test-admin-token';
const base = `http://localhost:${PORT}`;

const sockets = [];
let worker;

/**
 * Starts `wrangler dev` on `port` with its own empty storage. Phone
 * sign-in is on unless `vars` turns it off.
 */
async function startWorker(port, vars = {}) {
  const stateDir = await mkdtemp(path.join(tmpdir(), 'lists-worker-'));
  const allVars = {
    AUTH_DEV_MODE: 'true',
    PII_PEPPER: 'test-pepper',
    DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
    ADMIN_TOKEN: ADMIN,
    PHONE_SIGN_IN: 'true',
    ...vars,
  };
  const child = spawn(
    'npx',
    [
      'wrangler',
      'dev',
      '--ip',
      'localhost',
      '--port',
      String(port),
      '--inspector-port',
      String(port + 1000),
      '--persist-to',
      stateDir,
      ...Object.entries(allVars).flatMap(([k, v]) => ['--var', `${k}:${v}`]),
      '--show-interactive-dev-session=false',
    ],
    // Its own process group, so teardown can stop npx, wrangler and workerd
    // together: a signal to npx alone does not always reach them (it hung CI).
    { cwd: workerDir, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`wrangler dev did not start:\n${output}`)),
      60_000,
    );
    const onData = chunk => {
      output += chunk;
      if (output.includes('Ready on')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', code =>
      reject(new Error(`wrangler dev exited (${code}):\n${output}`)),
    );
  });
  return {
    base: `http://localhost:${port}`,
    stateDir,
    async stop() {
      await stopProcessGroup(child);
      await rm(stateDir, { recursive: true, force: true });
    },
  };
}

/** Stops a whole process group, forcing it after 5 seconds. */
async function stopProcessGroup(child) {
  if (child.exitCode !== null) {
    return;
  }
  const signalGroup = signal => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      // Already gone.
    }
  };
  const exited = new Promise(resolve => child.once('close', resolve));
  signalGroup('SIGTERM');
  const timer = setTimeout(() => signalGroup('SIGKILL'), 5_000);
  await exited;
  clearTimeout(timer);
}

before(async () => {
  worker = await startWorker(PORT);
});

after(async () => {
  sockets.forEach(socket => socket.close());
  await worker?.stop();
});

async function call(method, route, { token, body, to = base } = {}) {
  const response = await fetch(to + route, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/** Signs in with a dev-mode code and sets the name; returns the session. */
async function signIn(contact, name) {
  const started = await call('POST', '/auth/start', { body: { contact } });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const verified = await call('POST', '/auth/verify', {
    body: { contact, code: started.body.devCode },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  const { token, user } = verified.body;
  if (name) {
    await call('PATCH', '/me', { token, body: { name } });
  }
  return { token, user: { id: user.id, name } };
}

async function connect(token, to = base) {
  const socket = new WebSocket(`${to.replace(/^http/, 'ws')}/sync`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  sockets.push(socket);
  const messages = [];
  const waiters = [];
  let closeCode = null;
  socket.onmessage = event => {
    messages.push(JSON.parse(event.data));
    waiters.splice(0).forEach(check => check());
  };
  socket.onclose = event => {
    closeCode = event.code;
    waiters.splice(0).forEach(check => check());
  };
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('could not connect'));
  });
  socket.send(JSON.stringify({ type: 'hello' }));
  let n = 0;
  const until = condition =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), 5000);
      const check = () => {
        const found = condition();
        if (found) {
          clearTimeout(timer);
          resolve(found);
        } else {
          waiters.push(check);
        }
      };
      check();
    });
  return {
    act(action) {
      const actionId = `${Math.random()}-${n++}`;
      socket.send(JSON.stringify({ type: 'action', actionId, action }));
      return actionId;
    },
    /** The state in the acknowledgement of this action. */
    acked: actionId =>
      until(() => messages.find(m => m.acked?.includes(actionId))?.state),
    /** The latest state matching the predicate. */
    stateWhere: predicate =>
      until(() => {
        const last = messages.at(-1)?.state;
        return last && predicate(last) ? last : null;
      }),
    closed: () => until(() => closeCode),
  };
}

const names = state => state.lists.map(list => list.name);

describe('sign-in', () => {
  test('refuses bad addresses, wrong codes and missing sessions', async () => {
    const bad = await call('POST', '/auth/start', {
      body: { contact: '555-1234' },
    });
    assert.equal(bad.status, 400);

    const started = await call('POST', '/auth/start', {
      body: { contact: ' Zed@Example.com ' },
    });
    assert.match(started.body.devCode, /^\d{6}$/);
    const wrong = started.body.devCode === '000000' ? '111111' : '000000';
    const failed = await call('POST', '/auth/verify', {
      body: { contact: 'zed@example.com', code: wrong },
    });
    assert.equal(failed.status, 401);

    // Addresses are normalised, so a different spelling signs in too.
    const verified = await call('POST', '/auth/verify', {
      body: { contact: 'ZED@example.com', code: started.body.devCode },
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.isNewUser, true);
    assert.equal(verified.body.contactHint, 'z•••@example.com');

    // A code works once.
    const reused = await call('POST', '/auth/verify', {
      body: { contact: 'zed@example.com', code: started.body.devCode },
    });
    assert.equal(reused.status, 401);

    assert.equal((await call('GET', '/me')).status, 401);
    assert.equal((await call('GET', '/me', { token: 'nope' })).status, 401);
    const me = await call('GET', '/me', { token: verified.body.token });
    assert.equal(me.body.user.id, verified.body.user.id);

    // A WebSocket without a session is refused before it opens.
    const opened = await new Promise(resolve => {
      const socket = new WebSocket(`ws://localhost:${PORT}/sync`);
      socket.onopen = () => {
        socket.close();
        resolve(true);
      };
      socket.onerror = () => resolve(false);
    });
    assert.equal(opened, false);
  });

  test('limits how many codes one address can get', async () => {
    const contact = '+15550001111';
    for (let i = 0; i < 5; i++) {
      const ok = await call('POST', '/auth/start', { body: { contact } });
      assert.equal(ok.status, 200);
    }
    const limited = await call('POST', '/auth/start', { body: { contact } });
    assert.equal(limited.status, 429);
  });
});

describe('lists and sharing', () => {
  let alice;
  let bob;
  let aliceSocket;
  let bobSocket;

  before(async () => {
    alice = await signIn('alice@example.com', 'Alice Liddell');
    bob = await signIn('+1 (555) 222-3333', 'Bob');
    aliceSocket = await connect(alice.token);
    bobSocket = await connect(bob.token);
  });

  test('a new list belongs to its creator and only they see it', async () => {
    const state = await aliceSocket.acked(
      aliceSocket.act({
        type: 'createList',
        id: 'A1',
        name: 'Alice groceries',
        by: { id: 'someone-else', name: 'Mallory' },
      }),
    );
    const [list] = state.lists;
    assert.equal(list.ownerId, alice.user.id);
    assert.deepEqual(list.members, [alice.user]);

    const bobState = await bobSocket.acked(bobSocket.act({ type: 'hello' }));
    assert.deepEqual(bobState.lists, []);
  });

  test('a non-member cannot change a list', async () => {
    const refused = await bobSocket.acked(
      bobSocket.act({
        type: 'addItems',
        listId: 'A1',
        by: bob.user,
        source: 'text',
        items: [{ id: 'x', name: 'sneaky' }],
      }),
    );
    assert.deepEqual(refused.lists, []);
    const exported = await call('GET', '/admin/export', { token: ADMIN });
    const list = exported.body.state.lists.find(l => l.id === 'A1');
    assert.deepEqual(list.items, []);
  });

  test('inviting a signed-up user shares the list at once', async () => {
    const forbidden = await call('POST', '/lists/A1/invites', {
      token: bob.token,
      body: { contact: 'bob@example.com' },
    });
    assert.equal(forbidden.status, 403);

    const invited = await call('POST', '/lists/A1/invites', {
      token: alice.token,
      body: { contact: '+15552223333' },
    });
    assert.deepEqual(invited.body, { invited: '•••• 3333', joined: true });
    const shared = await bobSocket.stateWhere(s => s.lists.length === 1);
    assert.deepEqual(names(shared), ['Alice groceries']);
    assert.deepEqual(
      shared.lists[0].members.map(m => m.name),
      ['Alice Liddell', 'Bob'],
    );
  });

  test('changes are recorded as the signed-in user, whatever they claim', async () => {
    const state = await bobSocket.acked(
      bobSocket.act({
        type: 'addItems',
        listId: 'A1',
        by: alice.user,
        source: 'voice',
        items: [{ id: 'milk', name: 'milk' }],
      }),
    );
    assert.deepEqual(state.lists[0].items[0].addedBy, bob.user);
    await aliceSocket.stateWhere(s => s.lists[0]?.items.length === 1);
  });

  test('an invite for someone new waits until they sign in', async () => {
    await call('POST', '/lists/A1/invites', {
      token: alice.token,
      body: { contact: 'carol@example.com' },
    });
    const pending = await aliceSocket.stateWhere(
      s => s.lists[0]?.invites.length === 1,
    );
    const [invite] = pending.lists[0].invites;
    assert.equal(invite.hint, 'c•••@example.com');
    // Phones never see the address hash.
    assert.equal(invite.contactHash, undefined);

    const carol = await signIn('carol@example.com', 'Carol');
    const carolSocket = await connect(carol.token);
    const joined = await carolSocket.stateWhere(s => s.lists.length === 1);
    assert.equal(joined.lists[0].invites.length, 0);
    assert.ok(joined.lists[0].members.some(m => m.id === carol.user.id));
  });

  test('only the owner can delete a list; members can leave', async () => {
    const refused = await bobSocket.acked(
      bobSocket.act({ type: 'deleteList', listId: 'A1', by: bob.user }),
    );
    assert.equal(refused.lists.length, 1);

    const left = await bobSocket.acked(
      bobSocket.act({ type: 'removeMember', listId: 'A1', userId: bob.user.id }),
    );
    assert.deepEqual(left.lists, []);
  });

  test('a name change shows on the lists', async () => {
    await call('PATCH', '/me', { token: alice.token, body: { name: 'Alice L' } });
    const renamed = await aliceSocket.stateWhere(
      s => s.lists[0]?.members[0]?.name === 'Alice L',
    );
    assert.equal(renamed.lists[0].ownerId, alice.user.id);
  });

  test('signing out ends the session and its connection', async () => {
    const session = await signIn('dave@example.com', 'Dave');
    const socket = await connect(session.token);
    await call('POST', '/auth/sign-out', { token: session.token });
    assert.equal(await socket.closed(), 4001);
    assert.equal((await call('GET', '/me', { token: session.token })).status, 401);
  });
});

describe('invite links and deleting an account', () => {
  test('a link lets someone join, once replaced it stops working', async () => {
    const owner = await signIn('olive@example.com', 'Olive');
    const guest = await signIn('gus@example.com', 'Gus');
    const ownerSocket = await connect(owner.token);
    await ownerSocket.acked(
      ownerSocket.act({ type: 'createList', id: 'L1', name: 'Party', by: owner.user }),
    );

    const stranger = await call('POST', '/lists/L1/link', { token: guest.token });
    assert.equal(stranger.status, 403);

    const made = await call('POST', '/lists/L1/link', { token: owner.token });
    assert.equal(made.status, 200);
    const code = made.body.url.split('/join/')[1];
    assert.match(made.body.url, /^http:\/\/localhost:\d+\/join\/[\w-]{16,}$/);

    // The page names no list, and hands the code to the app.
    const page = await fetch(made.body.url);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.ok(html.includes(`shoplist://join/${code}`));
    assert.ok(!html.includes('Party'));

    // Phones never see the code's hash.
    const view = await ownerSocket.acked(ownerSocket.act({ type: 'hello' }));
    assert.equal(view.lists[0].inviteLinks.length, 1);
    assert.equal(view.lists[0].inviteLinks[0].codeHash, undefined);

    const joined = await call('POST', '/join', { token: guest.token, body: { code } });
    assert.deepEqual(joined.body, { listId: 'L1', name: 'Party' });
    const exported = await call('GET', '/admin/export', { token: ADMIN });
    const list = exported.body.state.lists.find(l => l.id === 'L1');
    assert.deepEqual(list.members.map(m => m.name), ['Olive', 'Gus']);

    // A new link replaces the old one.
    await call('POST', '/lists/L1/link', { token: owner.token });
    const late = await signIn('lou@example.com', 'Lou');
    const refused = await call('POST', '/join', { token: late.token, body: { code } });
    assert.equal(refused.status, 404);
    const bad = await call('POST', '/join', { token: late.token, body: { code: 'x' } });
    assert.equal(bad.status, 400);
  });

  test('deleting an account forgets the person everywhere', async () => {
    const owner = await signIn('dee@example.com', 'Dee');
    const friend = await signIn('fran@example.com', 'Fran');
    const ownerSocket = await connect(owner.token);
    await ownerSocket.acked(
      ownerSocket.act({ type: 'createList', id: 'D1', name: 'Shared', by: owner.user }),
    );
    await ownerSocket.acked(
      ownerSocket.act({ type: 'createList', id: 'D2', name: 'Solo', by: owner.user }),
    );
    await ownerSocket.acked(
      ownerSocket.act({
        type: 'addItems',
        listId: 'D1',
        by: owner.user,
        source: 'text',
        items: [{ id: 'd-milk', name: 'milk' }],
      }),
    );
    await call('POST', '/lists/D1/invites', {
      token: owner.token,
      body: { contact: 'fran@example.com' },
    });

    const deleted = await call('DELETE', '/me', { token: owner.token });
    assert.deepEqual(deleted.body, { deleted: true });
    assert.equal(await ownerSocket.closed(), 4001);
    assert.equal((await call('GET', '/me', { token: owner.token })).status, 401);

    const exported = await call('GET', '/admin/export', { token: ADMIN });
    const shared = exported.body.state.lists.find(l => l.id === 'D1');
    const solo = exported.body.state.lists.find(l => l.id === 'D2');
    // The shared list is Fran's now; the solo list is gone.
    assert.equal(shared.ownerId, friend.user.id);
    assert.deepEqual(shared.members.map(m => m.name), ['Fran']);
    assert.equal(shared.items[0].addedBy.name, 'Former member');
    assert.ok(solo.deleted);
    assert.ok(!JSON.stringify(exported.body).includes('"Dee"'));

    // Signing in again with the address makes a new, empty account.
    const again = await signIn('dee@example.com');
    assert.notEqual(again.user.id, owner.user.id);
  });
});

describe('admin', () => {
  test('needs the admin token, and can hand old lists to an owner', async () => {
    assert.equal((await call('GET', '/admin/export')).status, 403);
    const alice = await signIn('alice@example.com');
    const exported = await call('GET', '/admin/export', { token: ADMIN });

    // A list from before sign-in has no owner, so nobody sees it...
    const legacy = {
      ...exported.body,
      state: {
        ...exported.body.state,
        lists: [
          ...exported.body.state.lists,
          { id: 'old', name: 'Old list', items: [], history: [] },
        ],
      },
    };
    await fetch(`${base}/admin/import`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify(legacy),
    });
    const socket = await connect(alice.token);
    const before = await socket.acked(socket.act({ type: 'hello' }));
    assert.ok(!names(before).includes('Old list'));

    // ...until the admin claims it for someone.
    const claimed = await call('POST', '/admin/claim', {
      token: ADMIN,
      body: { contact: 'alice@example.com' },
    });
    assert.deepEqual(claimed.body, { claimed: 1 });
    await socket.stateWhere(s => names(s).includes('Old list'));
  });
});

test('no email, phone or name is stored in plain text', async () => {
  // Let the runtime flush its database files.
  await new Promise(resolve => setTimeout(resolve, 500));
  const files = [];
  const walk = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else {
        files.push(full);
      }
    }
  };
  await walk(worker.stateDir);
  assert.ok(files.length > 0);
  const secrets = [
    'alice@example.com',
    'carol@example.com',
    '+15552223333',
    '5552223333',
    'Alice Liddell',
    'Alice L',
    'Carol',
    'milk',
  ];
  for (const file of files) {
    const content = (await readFile(file)).toString('latin1');
    for (const secret of secrets) {
      assert.ok(
        !content.includes(secret),
        `${secret} found in ${path.relative(worker.stateDir, file)}`,
      );
    }
  }
});

describe('with phone sign-in off', () => {
  let off;
  before(async () => {
    off = await startWorker(PORT + 2, { PHONE_SIGN_IN: 'false' });
  });
  after(async () => {
    await off?.stop();
  });

  test('phone numbers are refused for sign-in and invites; email works', async () => {
    const to = off.base;
    const phoneStart = await call('POST', '/auth/start', {
      to,
      body: { contact: '+1 555 444 5555' },
    });
    assert.equal(phoneStart.status, 400);
    assert.match(phoneStart.body.error, /phone number is not available yet/);
    const phoneVerify = await call('POST', '/auth/verify', {
      to,
      body: { contact: '+15554445555', code: '123456' },
    });
    assert.equal(phoneVerify.status, 400);

    const nonsense = await call('POST', '/auth/start', {
      to,
      body: { contact: 'not an address' },
    });
    assert.equal(nonsense.body.error, 'Enter an email address');

    const started = await call('POST', '/auth/start', {
      to,
      body: { contact: 'dana@example.com' },
    });
    assert.equal(started.status, 200);
    const verified = await call('POST', '/auth/verify', {
      to,
      body: { contact: 'dana@example.com', code: started.body.devCode },
    });
    assert.equal(verified.status, 200);

    const listId = 'dana-list';
    const socket = await connect(verified.body.token, to);
    await socket.acked(
      socket.act({ type: 'createList', id: listId, name: 'Dana', by: {} }),
    );
    const byPhone = await call('POST', `/lists/${listId}/invites`, {
      to,
      token: verified.body.token,
      body: { contact: '+15556667777' },
    });
    assert.equal(byPhone.status, 400);
    assert.match(byPhone.body.error, /Inviting by phone number/);
    const byEmail = await call('POST', `/lists/${listId}/invites`, {
      to,
      token: verified.body.token,
      body: { contact: 'eli@example.com' },
    });
    assert.equal(byEmail.status, 200);
  });
});
