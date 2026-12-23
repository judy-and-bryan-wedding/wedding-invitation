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
