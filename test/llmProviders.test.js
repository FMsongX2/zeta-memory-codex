const test = require('node:test');
const assert = require('node:assert/strict');
const llmProviders = require('../extension/shared/llmProviders.js');

test('buildProviderRequest builds provider-specific requests', () => {
  const prompt = { system: 'S', user: 'U' };
  const hive = llmProviders.buildProviderRequest({ provider: 'hive', apiKey: 'k', model: '' }, prompt);
  assert.equal(hive.url, 'https://api-cdn.thehive.ai/api/v3/chat/completions');
  assert.equal(hive.body.model, 'deepseek-ai/deepseek-v4.1-flash-1017');
  assert.equal(hive.body.reasoning_effort, 'none');
  assert.deepEqual(hive.body.response_format, { type: 'json_object' });
  assert.equal(hive.headers.authorization, 'Bearer k');

  const gemini = llmProviders.buildProviderRequest({ provider: 'gemini', apiKey: 'k', model: '' }, prompt);
  assert.match(gemini.url, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions$/);
  assert.equal(gemini.body.model, llmProviders.PROVIDERS.gemini.defaultModel);
  assert.equal(gemini.body.reasoning_effort, undefined);

  const anthropic = llmProviders.buildProviderRequest({ provider: 'anthropic', apiKey: 'k', model: 'm' }, prompt);
  assert.equal(anthropic.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(anthropic.body.system, 'S');
  assert.equal(anthropic.body.model, 'm');
  assert.equal(llmProviders.readProviderReplyText('anthropic', { content: [{ type: 'text', text: '{}' }] }), '{}');
  assert.equal(llmProviders.readProviderReplyText('openai', { choices: [{ message: { content: '{"a":1}' } }] }), '{"a":1}');
  assert.throws(() => llmProviders.buildProviderRequest({ provider: 'x' }, prompt), /알 수 없는 제공자/);
});

test('custom provider uses the player’s OpenAI-compatible base URL and needs a model', () => {
  const prompt = { system: 'S', user: 'U' };
  const custom = llmProviders.buildProviderRequest({ provider: 'custom', apiKey: 'k', model: 'my-model', baseUrl: 'https://llm.example.com/v1/' }, prompt);
  assert.equal(custom.url, 'https://llm.example.com/v1/chat/completions');
  assert.equal(custom.body.model, 'my-model');
  assert.throws(() => llmProviders.buildProviderRequest({ provider: 'custom', apiKey: 'k', model: '', baseUrl: 'https://llm.example.com/v1' }, prompt), /모델/);
  assert.equal(llmProviders.buildCustomChatCompletionsUrl('https://llm.example.com/v1/chat/completions?x=1'), 'https://llm.example.com/v1/chat/completions');
  assert.equal(llmProviders.buildCustomChatCompletionsUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1/chat/completions');
  assert.throws(() => llmProviders.buildCustomChatCompletionsUrl('http://llm.example.com/v1'), /https/);
  assert.throws(() => llmProviders.buildCustomChatCompletionsUrl('not a url'), /형식/);
});
