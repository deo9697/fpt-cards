import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { FPT_CONFIG: undefined, addEventListener() {} };
const { DeckController } = await import('../js/decks.js');

const pending = new Map();
const timers = new Map();
const resultBox = { innerHTML: '' };
globalThis.document = {
  querySelector: selector => selector === '[data-deck-search-results]' ? resultBox : null
};
let nextTimer = 0;
globalThis.setTimeout = callback => (timers.set(++nextTimer, callback), nextTimer);
globalThis.clearTimeout = id => timers.delete(id);
const runSearch = controller => {
  const callback = timers.get(controller.searchTimer);
  assert.ok(callback, 'Expected a scheduled catalog search');
  timers.delete(controller.searchTimer);
  return callback();
};
const state = { game: 'onepiece' };
const controller = Object.assign(Object.create(DeckController.prototype), {
  getState: () => state,
  searchQuery: '',
  searchResults: [],
  searchOpen: true,
  searchRevision: 0,
  catalogExpansion: 'OP01',
  renderSearchResultsList() {},
  searchCards: query => new Promise(resolve => pending.set(query, resolve))
});
const op01 = { id: 'OP01-016', setCode: 'OP01' };
const op18 = { id: 'OP18-001', setCode: 'OP18' };

controller.search('OP01');
const previous = runSearch(controller);
controller.search('OP18');
const current = runSearch(controller);
pending.get('OP18')([op18]);
await current;
pending.get('OP01')([op01]);
await previous;
assert.deepEqual(controller.searchResults, [op18], 'Late old search must not overwrite OP18');
assert.equal(controller.catalogExpansion, 'all', 'A set absent from the new results must not hide them');

controller.catalogExpansion = 'OP18';
controller.search('OP18-001');
const exact = runSearch(controller);
pending.get('OP18-001')([op18]);
await exact;
assert.equal(controller.catalogExpansion, 'OP18', 'Keep a filter that still applies');

controller.search('OP18-119');
const closing = runSearch(controller);
controller.closeSearchState();
pending.get('OP18-119')([{ id: 'OP18-119', setCode: 'OP18' }]);
await closing;
assert.deepEqual(controller.searchResults, [], 'Closed search must remain empty');

controller.searchOpen = true;
controller.search('OP18-002');
const changingGame = runSearch(controller);
state.game = 'yugioh';
pending.get('OP18-002')([{ id: 'OP18-002', setCode: 'OP18' }]);
await changingGame;
assert.deepEqual(controller.searchResults, [], 'Results must not leak across games');
console.log('PASS deck search: OP18, late results, expansion, closing and game switch');
