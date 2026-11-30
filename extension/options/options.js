// Options page: extraction mode, LLM provider/key/model/base URL, and a list of stored codices.
(() => {
  'use strict';

  const DEFAULTS = { mode: 'rules', provider: 'hive', apiKey: '', model: '', baseUrl: '' };
  const form = document.getElementById('settings');
  const saved = document.getElementById('saved');

  function syncFields() {
    const llm = form.mode.value === 'llm';
    document.getElementById('llm-fields').disabled = !llm;
    const custom = form.provider.value === 'custom';
    document.getElementById('base-url-field').hidden = !custom;
    form.model.placeholder = custom ? '모델 이름 (필수)' : ZMC.PROVIDERS[form.provider.value].model;
  }

  async function load() {
    const { settings } = await chrome.storage.local.get('settings');
    const s = { ...DEFAULTS, ...settings };
    form.mode.value = s.mode;
    form.provider.value = s.provider;
    form.apiKey.value = s.apiKey;
    form.model.value = s.model;
    form.baseUrl.value = s.baseUrl;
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
      const unlocked = characters.reduce((sum, c) => sum + ZMC.unlockedCategories(c, entry.relations).length, 0);
      const threads = (entry.threads || []).filter((t) => t.status === 'open').length;
      const li = document.createElement('li');
      li.textContent = `${entry.plotName || entry.plotId}: ${characters.length}명, ${unlocked}/${characters.length * ZMC.CATEGORIES.length}칸, 열린 떡밥 ${threads}개`;
      list.append(li);
    }
  }

  form.addEventListener('change', syncFields);
  // A custom endpoint is not in the manifest's host permissions; the browser asks the
  // player once. permissions.request must run inside the click, before any await.
  function requestCustomOrigin(settings) {
    if (settings.mode !== 'llm' || settings.provider !== 'custom') return Promise.resolve(true);
    const origin = new URL(ZMC.customUrl(settings.baseUrl)).origin;
    return chrome.permissions.request({ origins: [`${origin}/*`] });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const settings = {
      mode: form.mode.value,
      provider: form.provider.value,
      apiKey: form.apiKey.value.trim(),
      model: form.model.value.trim(),
      baseUrl: form.baseUrl.value.trim(),
    };
    let granted;
    try {
      granted = await requestCustomOrigin(settings);
    } catch (err) {
      saved.textContent = `저장하지 않았습니다: ${err.message}`;
      return;
    }
    await chrome.storage.local.set({ settings });
    if (!granted) saved.textContent = '저장했지만 주소 접근 권한이 없어 규칙 기반으로 동작합니다.';
    else if (settings.mode === 'llm' && !settings.apiKey) saved.textContent = '저장했습니다. 키가 없어 규칙 기반으로 동작합니다.';
    else saved.textContent = '저장했습니다.';
  });

  document.getElementById('clear').addEventListener('click', async () => {
    if (!confirm('저장된 모든 도감을 지울까요? 설정은 유지됩니다.')) return;
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('codex:') || k.startsWith('room:')));
    await listCodices();
  });

  load();
})();
