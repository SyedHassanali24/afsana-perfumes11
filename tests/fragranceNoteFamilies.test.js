const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = (rel) => import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')).toString('base64'));

test('AFSANA fragrance note explorer exposes five discoverable families', async () => {
  const N = await load('src/shop/fragranceNoteFamilies.js');
  assert.equal(N.FRAGRANCE_NOTE_FAMILIES.length, 5);
  assert.deepEqual(N.FRAGRANCE_NOTE_FAMILIES.map((family) => family.id), [
    'fresh-citrus', 'floral', 'spiced-aromatic', 'woods-oud', 'amber-warmth'
  ]);
});

test('AFSANA note families match only published product notes and preserve the note pyramid', async () => {
  const N = await load('src/shop/fragranceNoteFamilies.js');
  const product = {
    name: 'AFSANA Signature',
    notes: {
      top: ['Rare Kashmiri Saffron', 'Bergamot of Calabria'],
      heart: ['Royal Cambodian Aged Oud', 'Taif Rose Petals'],
      base: ['Golden Ambergris', 'Indonesian Patchouli']
    }
  };

  assert.deepEqual(N.getProductNotesForFamily(product, 'fresh-citrus'), [
    { key: 'top', label: 'Top Notes', notes: ['Bergamot of Calabria'] }
  ]);
  assert.deepEqual(N.getProductNotesForFamily(product, 'floral'), [
    { key: 'heart', label: 'Heart Notes', notes: ['Taif Rose Petals'] }
  ]);
  assert.deepEqual(N.getProductNotesForFamily(product, 'spiced-aromatic'), [
    { key: 'top', label: 'Top Notes', notes: ['Rare Kashmiri Saffron'] }
  ]);
  assert.deepEqual(N.getProductNotesForFamily(product, 'woods-oud'), [
    { key: 'heart', label: 'Heart Notes', notes: ['Royal Cambodian Aged Oud'] },
    { key: 'base', label: 'Base Notes', notes: ['Indonesian Patchouli'] }
  ]);
  assert.deepEqual(N.getProductNotesForFamily(product, 'amber-warmth'), [
    { key: 'base', label: 'Base Notes', notes: ['Golden Ambergris'] }
  ]);
});

test('AFSANA note explorer excludes products without matching catalogue notes', async () => {
  const N = await load('src/shop/fragranceNoteFamilies.js');
  const products = [
    { id: 'a', name: 'Has notes', notes: { top: ['Bergamot'], heart: ['Rose'], base: [] } },
    { id: 'b', name: 'No published notes', notes: {} },
    { id: 'c', name: 'Different family', notes: { top: ['Saffron'], heart: [], base: [] } }
  ];

  const matches = N.getProductsForNoteFamily(products, 'floral');
  assert.deepEqual(matches.map((item) => item.product.id), ['a']);
  assert.deepEqual(N.getUniqueNotesForFamily(products, 'floral'), ['Rose']);
  assert.deepEqual(N.getProductsForNoteFamily(products, 'unknown-family'), []);
});
