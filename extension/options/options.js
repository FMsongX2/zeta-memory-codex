// Settings page: analysis mode, LLM provider/key/model/base URL, the suggestion notice, and
// the stored graphs.
(() => {
  'use strict';

  const { codexRules, llmProviders, suggestionNoticeRules } = globalThis.ZetaCodex;
  const DEFAULT_SETTINGS = { mode: 'rules', provider: 'hive', apiKey: '', model: '', baseUrl: '' };
  const form = document.getElementById('settings');
  const saveStatus = document.getElementById('saved');

  function updateFieldVisibility() {
    document.getElementById('llm-fields').disabled = form.mode.value !== 'llm';
    const isCustomProvider = form.provider.value === 'custom';
    document.getElementById('base-url-field').hidden = !isCustomProvider;
    form.model.placeholder = isCustomProvider ? '모델 이름 (필수)' : llmProviders.findProvider(form.provider.value).defaultModel;
  }

  async function showStoredSettings() {
    const { settings } = await chrome.storage.local.get('settings');
    const current = { ...DEFAULT_SETTINGS, ...settings };
    form.mode.value = current.mode;
    form.provider.value = current.provider;
    form.apiKey.value = current.apiKey;
    form.model.value = current.model;
    form.baseUrl.value = current.baseUrl;
    const notice = suggestionNoticeRules.readNoticeSettings(current);
    form.suggestionNoticeDisabled.checked = !notice.isEnabled;
    form.suggestionDelaySeconds.value = notice.delayMilliseconds / 1000;
    updateFieldVisibility();
    await listStoredGraphs();
  }

  async function listStoredGraphs() {
    const everything = await chrome.storage.local.get(null);
    const list = document.getElementById('codices');
    list.replaceChildren();
    const graphs = Object.keys(everything)
      .filter((key) => key.startsWith('codex:'))
      .map((key) => everything[key]);
    if (!graphs.length) {
      const item = document.createElement('li');
      item.textContent = '아직 저장된 도감이 없습니다.';
      list.append(item);
    }
    for (const graph of graphs) {
      const characters = Object.values(graph.characters);
      const openPages = characters.reduce((sum, character) => sum + codexRules.listOpenCategories(character, graph.relations).length, 0);
      const openThreads = (graph.threads || []).filter((thread) => thread.status === 'open').length;
      const item = document.createElement('li');
      item.textContent = `${graph.plotName || graph.plotId}: ${characters.length}명, ${openPages}/${characters.length * codexRules.CATEGORIES.length}칸, 열린 떡밥 ${openThreads}개`;
      list.append(item);
    }
  }

  // A custom endpoint is not in the manifest's host permissions, so the browser asks the
  // player once. permissions.request only works inside the click, before any await.
  function requestCustomEndpointPermission(settings) {
    if (settings.mode !== 'llm' || settings.provider !== 'custom') return Promise.resolve(true);
    const origin = new URL(llmProviders.buildCustomChatCompletionsUrl(settings.baseUrl)).origin;
    return chrome.permissions.request({ origins: [`${origin}/*`] });
  }

  form.addEventListener('change', updateFieldVisibility);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const settings = {
      mode: form.mode.value,
      provider: form.provider.value,
      apiKey: form.apiKey.value.trim(),
      model: form.model.value.trim(),
      baseUrl: form.baseUrl.value.trim(),
      suggestionNoticeEnabled: !form.suggestionNoticeDisabled.checked,
      suggestionDelaySeconds: suggestionNoticeRules.readNoticeSettings({ suggestionDelaySeconds: form.suggestionDelaySeconds.value }).delayMilliseconds / 1000,
    };
    let isPermissionGranted;
    try {
      isPermissionGranted = await requestCustomEndpointPermission(settings);
    } catch (error) {
      saveStatus.textContent = `저장하지 않았습니다: ${error.message}`;
      return;
    }
    await chrome.storage.local.set({ settings });
    if (!isPermissionGranted) saveStatus.textContent = '저장했지만 주소 접근 권한이 없어 규칙 기반으로 동작합니다.';
    else if (settings.mode === 'llm' && !settings.apiKey) saveStatus.textContent = '저장했습니다. 키가 없어 규칙 기반으로 동작합니다.';
    else saveStatus.textContent = '저장했습니다.';
  });

  document.getElementById('clear').addEventListener('click', async () => {
    if (!confirm('저장된 모든 도감을 지울까요? 설정은 유지됩니다.')) return;
    const everything = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(everything).filter((key) => key.startsWith('codex:') || key.startsWith('room:')));
    await listStoredGraphs();
  });

  showStoredSettings();
})();
