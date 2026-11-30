// Request formats of the LLM providers the settings page offers. Each provider entry names
// its endpoint, default model and request format; the two formats (OpenAI chat completions,
// Anthropic messages) are the only code that knows a provider's HTTP shape.
// Loaded as a classic script (service worker, options page) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const openAiChatCompletions = {
    buildRequest({ url, apiKey, model, prompt, extraBody }) {
      return {
        url,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: {
          model,
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
          response_format: { type: 'json_object' },
          ...extraBody,
        },
      };
    },
    readReplyText(data) {
      return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    },
  };

  const anthropicMessages = {
    buildRequest({ url, apiKey, model, prompt }) {
      return {
        url,
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          // Anthropic rejects browser-origin calls unless the caller opts in explicitly.
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: { model, max_tokens: 1500, system: prompt.system, messages: [{ role: 'user', content: prompt.user }] },
      };
    },
    readReplyText(data) {
      return (data.content || []).map((part) => part.text || '').join('');
    },
  };

  // Keys are the ids stored in settings.provider.
  const PROVIDERS = {
    hive: {
      label: 'DeepSeek (theHive)',
      url: 'https://api-cdn.thehive.ai/api/v3/chat/completions',
      defaultModel: 'deepseek-ai/deepseek-v4.1-flash-1017',
      format: openAiChatCompletions,
      extraBody: { temperature: 0.2, reasoning_effort: 'none', max_completion_tokens: 1500 },
    },
    gemini: {
      label: 'Google Gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      defaultModel: 'gemini-2.5-flash',
      format: openAiChatCompletions,
    },
    openai: { label: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions', defaultModel: 'gpt-4.1-mini', format: openAiChatCompletions },
    anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com/v1/messages', defaultModel: 'claude-haiku-4-5', format: anthropicMessages },
    custom: { label: 'OpenAI 호환 (직접 입력)', url: '', defaultModel: '', format: openAiChatCompletions },
  };

  function findProvider(providerId) {
    const provider = PROVIDERS[providerId];
    if (!provider) throw new Error(`알 수 없는 제공자: ${providerId}`);
    return provider;
  }

  // "https://host/v1" or "https://host/v1/chat/completions" -> the chat-completions URL.
  // Plain http is allowed only for a model served on this computer.
  function buildCustomChatCompletionsUrl(baseUrl) {
    let url;
    try {
      url = new URL(String(baseUrl || '').trim());
    } catch {
      throw new Error('base URL 형식이 올바르지 않습니다');
    }
    const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost)) throw new Error('base URL은 https 주소여야 합니다');
    const path = url.pathname.replace(/\/+$/, '');
    url.pathname = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`;
    url.search = '';
    url.hash = '';
    return url.href;
  }

  // settings: { provider, apiKey, model, baseUrl }. prompt: { system, user }.
  function buildProviderRequest(settings, prompt) {
    const provider = findProvider(settings.provider);
    const model = settings.model || provider.defaultModel;
    if (!model) throw new Error('모델 이름을 입력해 주세요');
    const url = settings.provider === 'custom' ? buildCustomChatCompletionsUrl(settings.baseUrl) : provider.url;
    return provider.format.buildRequest({ url, apiKey: settings.apiKey, model, prompt, extraBody: provider.extraBody });
  }

  function readProviderReplyText(providerId, data) {
    return findProvider(providerId).format.readReplyText(data);
  }

  const api = { PROVIDERS, findProvider, buildCustomChatCompletionsUrl, buildProviderRequest, readProviderReplyText };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.llmProviders = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
