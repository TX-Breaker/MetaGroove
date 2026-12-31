// Videos already watched, remembered for as long as MetaGroove is installed.
// YouTube forgets after a while (its history can also be set to delete
// itself), so an old favourite comes back looking unseen.
//
// Only video ids are kept, 11 characters each and nothing else: no titles, no
// dates. One string holds them all, so 100,000 videos weigh about 1 MB. The
// list is not a cache: it is never dropped to make room, it goes only when the
// user deletes it (options page) or resets MetaGroove.

'use strict';

(() => {

  const KEY = 'metagroove_watched';
  const ID = /^[\w-]{11}$/;

  let memo = null;        // Set of ids
  let loading = null;
  let saving = Promise.resolve();

  function parse(text) {
    return (typeof text === 'string' ? text.match(/.{11}/gs) || [] : []).filter(id => ID.test(id));
  }

  // A failed read must not look like an empty list: the next save would
  // overwrite everything.
  function load() {
    if (memo) return Promise.resolve(memo);
    if (!loading) {
      loading = MG.storage.getStrict([KEY])
        .then(stored => (memo = new Set(parse((stored[KEY] || {}).ids))))
        .finally(() => { loading = null; });
    }
    return loading;
  }

  // Saves run one after the other, each with the list as it is by then.
  function save() {
    saving = saving.then(() => MG.storage.set({ [KEY]: { v: 1, ids: [...memo].join('') } }));
    return saving;
  }

  const valid = (ids) => (Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && ID.test(id));

  async function check(ids) {
    const all = await load();
    return valid(ids).filter(id => all.has(id));
  }

  // Returns how many were new, or null when they could not be saved.
  async function add(ids) {
    const all = await load();
    const fresh = [...new Set(valid(ids))].filter(id => !all.has(id));
    if (!fresh.length) return 0;
    fresh.forEach(id => all.add(id));
    if (await save()) return fresh.length;
    fresh.forEach(id => all.delete(id));
    return null;
  }

  async function clear() {
    if (loading) await loading.catch(() => {});
    memo = new Set();
    await saving;
    return MG.storage.remove([KEY]);
  }

  MG.watched = {
    KEY,
    parse,
    check,
    add,
    clear,
    count: async () => (await load()).size,
    dump: async () => [...await load()].join('')
  };

})();
