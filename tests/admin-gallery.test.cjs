const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync('assets/js/admin.js', 'utf8');

test('overlapping gallery refreshes render one card per uploaded photo', async () => {
  const photos = ['first.jpg', 'second.jpg'].map(storage_path => ({
    storage_path,
    created_at: '2026-12-16T09:03:01Z',
    guests: { name: 'Wedding Guest' }
  }));

  let finishFirstSigning;
  const firstSigning = new Promise(resolve => { finishFirstSigning = resolve; });
  let firstSigningStarted;
  const signingStarted = new Promise(resolve => { firstSigningStarted = resolve; });
  let signingCalls = 0;
  const client = {
    from: () => ({ select: () => ({ order: async () => ({ data: photos }) }) }),
    storage: {
      from: () => ({
        async createSignedUrl(path) {
          if (++signingCalls === 1) {
            firstSigningStarted();
            await firstSigning;
          }
          return { data: { signedUrl: `https://example.test/${path}` } };
        }
      })
    }
  };

  const cards = [];
  const gallery = {
    set innerHTML(value) { cards.length = 0; },
    appendChild(card) { cards.push(card); },
    replaceChildren(fragment) { cards.splice(0, cards.length, ...fragment.children); }
  };
  const context = vm.createContext({
    client,
    URLSearchParams,
    window: { location: { hash: '' } },
    document: {
      getElementById: id => id === 'allPhotos' ? gallery : { value: '', addEventListener() {} },
      createElement: () => {
        const preview = { addEventListener() {} };
        return { preview, querySelector: id => id === 'img' ? preview : { addEventListener() {} } };
      },
      createDocumentFragment: () => ({
        children: [],
        appendChild(card) { this.children.push(card); }
      })
    }
  });
  vm.runInContext(script, context);

  const firstLoad = vm.runInContext('sb = client; loadPhotos()', context);
  await signingStarted;
  await vm.runInContext('loadPhotos()', context);
  finishFirstSigning();
  await firstLoad;

  assert.equal(cards.length, 2);
  assert.equal(cards[0].preview.src, 'https://example.test/first.jpg');
  assert.match(cards[0].innerHTML, /Prepare 54 × 86 mm PNG/);
  assert.match(cards[0].innerHTML, /download>Save PNG/);
  assert.equal(cards[1].preview.src, 'https://example.test/second.jpg');
});

function createAuthTest({ hash = '', authorized = true } = {}) {
  const href = 'https://example.test/wedding-invitation/admin.html';
  const session = { user: { id: 'admin-1' } };
  const calls = [];
  const elements = new Map();
  const getElement = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '',
      hidden: ['adminWorkspace', 'adminPasswordSetup', 'adminResetVerification'].includes(id),
      addEventListener(event, callback) { this[event] = callback; },
      checkValidity: () => true,
      reset() {}
    });
    return elements.get(id);
  };

  let notify;
  let authUpdate;
  let cleanedUrl;
  const client = {
    auth: {
      onAuthStateChange(callback) { notify = callback; },
      resetPasswordForEmail: async (email, { redirectTo }) => {
        calls.push(['reset', email, redirectTo]);
        return {};
      },
      verifyOtp: async ({ type, token_hash }) => {
        calls.push(['verify', type, token_hash]);
        return { data: { session } };
      },
      updateUser: async ({ password }) => {
        calls.push(['update', password]);
        return {};
      },
      getSession: async () => ({ data: { session } }),
      signOut: async () => { calls.push(['sign out']); }
    },
    rpc: async () => ({ data: authorized })
  };
  const context = vm.createContext({
    SUPABASE_URL: 'https://example.test',
    SUPABASE_ANON_KEY: 'public-key',
    supabase: { createClient: () => client },
    URL, URLSearchParams,
    window: {
      location: { href: href + hash, hash },
      history: { replaceState(_state, _title, url) { cleanedUrl = url.href; } }
    },
    document: { getElementById: getElement },
    setTimeout: callback => { authUpdate = callback(); }
  });
  vm.runInContext(script, context);
  vm.runInContext('loadGuests=async()=>{}; loadPhotos=async()=>{};', context);
  return {
    href, calls, getElement,
    get cleanedUrl() { return cleanedUrl; },
    async emit(event) {
      notify(event, session);
      await authUpdate;
    }
  };
}

test('the gallery sends a recovery link back to the admin page', async () => {
  const { href, calls, getElement } = createAuthTest();
  getElement('adminEmail').value = 'admin@example.test';
  await getElement('adminResetPassword').click();
  assert.deepEqual(calls, [['reset', 'admin@example.test', href]]);
  assert.match(getElement('adminAuthStatus').textContent, /If the address has an account/);
});

test('a recovery email link is only verified after the admin clicks Continue', async () => {
  const page = createAuthTest({ hash: '#type=recovery&token_hash=fixture-token' });
  const { calls, getElement } = page;
  assert.equal(page.cleanedUrl, page.href);
  assert.deepEqual(calls, []);
  assert.equal(getElement('adminResetVerification').hidden, false);

  await getElement('adminVerifyReset').click();
  assert.deepEqual(calls, [['verify', 'recovery', 'fixture-token']]);
  assert.equal(getElement('adminResetVerification').hidden, true);
  assert.equal(getElement('adminPasswordSetup').hidden, false);
  assert.equal(getElement('adminWorkspace').hidden, true);
});

test('an invited admin can set a password before the gallery opens', async () => {
  const { calls, getElement, emit } = createAuthTest({ hash: '#type=invite&access_token=test' });
  await emit('INITIAL_SESSION');
  assert.equal(getElement('adminPasswordSetup').hidden, false);
  assert.equal(getElement('adminWorkspace').hidden, true);

  getElement('adminNewPassword').value = 'example password';
  getElement('adminConfirmPassword').value = 'example password';
  await getElement('adminPasswordSetup').submit({ preventDefault() {} });
  assert.deepEqual(calls, [['update', 'example password']]);
  assert.equal(getElement('adminPasswordSetup').hidden, true);
  assert.equal(getElement('adminWorkspace').hidden, false);
});

test('a recovery session does not grant access without gallery admin membership', async () => {
  const { calls, getElement, emit } = createAuthTest({ authorized: false });
  await emit('PASSWORD_RECOVERY');
  assert.deepEqual(calls, [['sign out']]);
  assert.equal(getElement('adminPasswordSetup').hidden, true);
  assert.equal(getElement('adminWorkspace').hidden, true);
  assert.match(getElement('adminAuthStatus').textContent, /not authorized/);
});
