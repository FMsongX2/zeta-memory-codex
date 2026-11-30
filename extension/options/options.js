// Options page: extraction mode, LLM provider/key/model, and a list of stored codices.
(() => {
  'use strict';

  const DEFAULTS = { mode: 'rules', provider: 'gemini', apiKey: '', model: '' };
  const form = document.getElementById('settings');
  const saved = document.getElementById('saved');

  function syncFields() {
    const llm = form.mode.value === 'llm';
    document.getElementById('llm-fields').disabled = !llm;
    form.model.placeholder = ZMC.PROVIDERS[form.provider.value].model;
  }

  async function load() {
    const { settings } = await chrome.storage.local.get('settings');
    const s = { ...DEFAULTS, ...settings };
    form.mode.value = s.mode;
    form.provider.value = s.provider;
    form.apiKey.value = s.apiKey;
    form.model.value = s.model;
    syncFields();
    await listCodices();
  }

  async function listCodices() {
    const all = await chrome.storage.local.get(null);
    const list = document.getElementById('codices');
    list.replaceChildren();
    const entries = Object.keys(all)
      .filter((k) => k.startsWith('codex:'))
      .map((k) => all[k]);
    if (!entries.length) {
      const li = document.createElement('li');
      li.textContent = '아직 저장된 도감이 없습니다.';
      list.append(li);
    }
    for (const entry of entries) {
      const characters = Object.values(entry.characters);
      const unlocked = characters.reduce((sum, c) => sum + ZMC.unlockedCategories(c).length, 0);
      const li = document.createElement('li');
      li.textContent = `${entry.plotName || entry.plotId}: ${characters.length}명, ${unlocked}/${characters.length * ZMC.CATEGORIES.length}칸`;
      list.append(li);
    }
  }

  form.addEventListener('change', syncFields);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const settings = {
      mode: form.mode.value,
      provider: form.provider.value,
      apiKey: form.apiKey.value.trim(),
      model: form.model.value.trim(),
    };
    await chrome.storage.local.set({ settings });
    saved.textContent = settings.mode === 'llm' && !settings.apiKey ? '저장했습니다. 키가 없어 규칙 기반으로 동작합니다.' : '저장했습니다.';
  });

  document.getElementById('clear').addEventListener('click', async () => {
    if (!confirm('저장된 모든 도감을 지울까요? 설정은 유지됩니다.')) return;
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('codex:') || k.startsWith('room:')));
    await listCodices();
  });

  load();
})();
