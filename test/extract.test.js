const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../extension/shared/codex.js');
const zeta = require('../extension/shared/zeta.js');
const extract = require('../extension/shared/extract.js');

const reply = zeta.toReply(zeta.completedMessage(fs.readFileSync(path.join(__dirname, 'fixtures', 'stream.sse'), 'utf8')));
const NAMES = ['유즈', '쿠레아'];

const line = (speaker, text) => ({ id: 'M', roomId: 'R', contents: [{ speaker, position: 'LEFT', text }] });

test('sentences drops *action* parts and keeps spoken sentences whole', () => {
  const list = extract.sentences(reply.contents[0].text);
  assert.deepEqual(list, ['아, 오빠가 초등학교 때 나 울린 거?', '내 아이스크림 몰래 먹고 아니라고 했다가 들켰잖아.', '그때 오빠 진짜 바보 같았는데.']);
  assert.deepEqual(extract.sentences(reply.contents[1].text), []);
});

test('ruleExtract turns the real reply into a verified "past" page for 유즈', () => {
  const fragments = extract.ruleExtract(reply, NAMES, codex.emptyEntry('P1'));
  const sentence = '내 아이스크림 몰래 먹고 아니라고 했다가 들켰잖아.';
  assert.deepEqual(fragments, [{ character: '유즈', category: 'past', fact: sentence, evidence: sentence }]);
  for (const f of fragments) assert.equal(codex.verifyFragment(f, reply, NAMES).ok, true);
});

test('ruleExtract ignores the narrator and actions, even with keywords', () => {
  const r = { id: 'M', roomId: 'R', contents: [{ speaker: '', position: 'NARRATOR', text: '유즈는 어릴 때부터 고양이를 좋아해 왔다.' }, line('유즈', '*좋아하는 인형을 꼭 끌어안는다*').contents[0]] };
  assert.deepEqual(extract.ruleExtract(r, NAMES, null), []);
});

test('ruleExtract returns at most two fragments and prefers locked pages', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다', evidence: '딸기 좋아해' }], {});
  const r = line('유즈', '나 민트초코 진짜 좋아해. 천둥 치는 밤은 너무 싫어. 언젠가 바다에 꼭 가보고 싶어.');
  const fragments = extract.ruleExtract(r, NAMES, entry);
  assert.equal(fragments.length, 2);
  assert.deepEqual(
    fragments.map((f) => f.category),
    ['dislikes', 'dream'],
    'the already open "likes" page comes last and is cut',
  );
});

test('ruleExtract skips sentences already in the codex', () => {
  const entry = codex.emptyEntry('P1');
  const r = line('쿠레아', '나는 햇빛이 정말 싫어.');
  codex.mergeFragments(entry, extract.ruleExtract(r, NAMES, entry), {});
  assert.deepEqual(extract.ruleExtract(r, NAMES, entry), []);
});

test('ruleExtract skips questions and sentences about another character', () => {
  const r = line('유즈', '음, 쿠레아 뭐 좋아해? 쿠레아는 나만 좋아해. 쿠레아는 내 소중한 가족이야.');
  assert.deepEqual(
    extract.ruleExtract(r, NAMES, null).map((f) => [f.category, f.evidence]),
    [['bond', '쿠레아는 내 소중한 가족이야.']],
  );
});

test('categoryOf reads "…했잖아" as a shared memory', () => {
  assert.equal(extract.categoryOf('그때 같이 바다 갔잖아.'), 'past');
  assert.equal(extract.categoryOf('그거 내 거잖아.'), null);
});

test('categoryOf checks dislikes before likes', () => {
  assert.equal(extract.categoryOf('나 그거 안 좋아해'), 'dislikes');
  assert.equal(extract.categoryOf('나 그거 좋아해'), 'likes');
  assert.equal(extract.categoryOf('오늘 날씨 맑네'), null);
});

test('parseAnalysis reads JSON wrapped in a code fence, caps each list and fills missing ones', () => {
  const text = '```json\n{"facts":[{},{},{},{}],"suggestions":[{},{},{},{}],"threads":[{}]}\n```';
  const data = extract.parseAnalysis(text);
  assert.equal(data.facts.length, 3);
  assert.equal(data.suggestions.length, 3);
  assert.equal(data.threads.length, 1);
  assert.deepEqual(data.relations, []);
  assert.deepEqual(data.resolved, []);
  assert.throws(() => extract.parseAnalysis('기억 없음'), /JSON/);
  assert.throws(() => extract.parseAnalysis('{"items":[]}'), /배열/);
});

test('LLM facts still go through verification', () => {
  const modelOutput = JSON.stringify({
    facts: [
      { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 오빠 때문에 울었다', evidence: '오빠가 초등학교 때 나 울린 거?' },
      { character: '쿠레아', category: 'secret', fact: '쿠레아는 사실 인간을 동경한다', evidence: '나는 인간이 부러워' },
    ],
  });
  const kept = extract
    .parseAnalysis(modelOutput)
    .facts.map((f) => codex.verifyFragment(f, reply, NAMES))
    .filter((r) => r.ok);
  assert.deepEqual(
    kept.map((r) => r.fragment.character),
    ['유즈'],
  );
});

test('buildPrompt sends a compact graph: locked pages, known facts, relations and open thread ids', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다', evidence: '딸기 좋아해' }], {});
  entry.relations.push({ from: '유즈', to: '하정', label: '여동생', evidence: '우리 오빠야' });
  entry.threads.push({ id: 't1', character: '쿠레아', title: '쿠레아가 숨긴 이름', evidence: '...', status: 'open' });
  entry.threads.push({ id: 't2', character: '쿠레아', title: '이미 풀린 이야기', evidence: '...', status: 'resolved' });
  const prompt = extract.buildPrompt({ reply, characterNames: NAMES, userName: '하정', userText: '어릴 때 기억나?', entry });
  assert.match(prompt.system, /그대로 복사/);
  assert.match(prompt.system, /character 는 쿠레아, speaker 는 유즈/);
  assert.match(prompt.user, /캐릭터: 유즈, 쿠레아/);
  assert.match(prompt.user, /플레이어: 하정/);
  assert.match(prompt.user, /\[유즈\] 잠긴 칸: past, dislikes, secret, dream/, 'bond is open through the relation');
  assert.match(prompt.user, /- likes: 유즈는 딸기를 좋아한다/);
  assert.match(prompt.user, /유즈 → 하정: 여동생/);
  assert.match(prompt.user, /t1 \(쿠레아\): 쿠레아가 숨긴 이름/);
  assert.doesNotMatch(prompt.user, /이미 풀린 이야기/);
  assert.match(prompt.user, /\[내레이션\] 쿠레아는 햇빛을/);
});

test('the graph summary covers only this reply’s speakers and their one-hop neighbours', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다', evidence: '딸기 좋아해' }], {});
  codex.mergeFragments(entry, [{ character: '쿠레아', category: 'past', fact: '쿠레아는 공원에 있었다', evidence: '공원' }], {});
  entry.relations.push({ from: '쿠레아', to: '하정', label: '경계하는 상대', evidence: '...' });
  entry.relations.push({ from: '유즈', to: '쿠레아', label: '보호자', evidence: '...' });
  entry.threads.push({ id: 't1', character: '유즈', title: '친구가 본 것', trigger: '친구 얘기를 물으면', status: 'open' });
  const summary = extract.graphSummary(entry, NAMES, ['쿠레아']);
  assert.match(summary, /\[쿠레아\]/);
  assert.match(summary, /쿠레아는 공원에 있었다/);
  assert.doesNotMatch(summary, /\[유즈\]|딸기/, 'a character who did not speak is not summarised');
  assert.match(summary, /유즈 → 쿠레아: 보호자/, 'but her edge to the speaker is');
  assert.match(summary, /쿠레아 → 하정: 경계하는 상대/);
  assert.doesNotMatch(summary, /t1/);
  assert.match(extract.graphSummary(entry, NAMES, ['유즈']), /t1 \(유즈\): 친구가 본 것 \/ trigger: 친구 얘기를 물으면/);
});

test('llmRequest builds provider-specific requests', () => {
  const prompt = { system: 'S', user: 'U' };
  const hive = extract.llmRequest({ provider: 'hive', apiKey: 'k', model: '' }, prompt);
  assert.equal(hive.url, 'https://api-cdn.thehive.ai/api/v3/chat/completions');
  assert.equal(hive.body.model, 'deepseek-ai/deepseek-v4.1-flash-1017');
  assert.equal(hive.body.reasoning_effort, 'none');
  assert.deepEqual(hive.body.response_format, { type: 'json_object' });
  assert.equal(hive.headers.authorization, 'Bearer k');

  const gemini = extract.llmRequest({ provider: 'gemini', apiKey: 'k', model: '' }, prompt);
  assert.match(gemini.url, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions$/);
  assert.equal(gemini.body.model, extract.PROVIDERS.gemini.model);
  assert.equal(gemini.body.reasoning_effort, undefined);

  const anthropic = extract.llmRequest({ provider: 'anthropic', apiKey: 'k', model: 'm' }, prompt);
  assert.equal(anthropic.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(anthropic.body.system, 'S');
  assert.equal(anthropic.body.model, 'm');
  assert.equal(extract.llmResponseText('anthropic', { content: [{ type: 'text', text: '{}' }] }), '{}');
  assert.equal(extract.llmResponseText('openai', { choices: [{ message: { content: '{"a":1}' } }] }), '{"a":1}');
  assert.throws(() => extract.llmRequest({ provider: 'x' }, prompt), /알 수 없는 제공자/);
});

test('custom provider uses the player’s OpenAI-compatible base URL and needs a model', () => {
  const prompt = { system: 'S', user: 'U' };
  const custom = extract.llmRequest({ provider: 'custom', apiKey: 'k', model: 'my-model', baseUrl: 'https://llm.example.com/v1/' }, prompt);
  assert.equal(custom.url, 'https://llm.example.com/v1/chat/completions');
  assert.equal(custom.body.model, 'my-model');
  assert.throws(() => extract.llmRequest({ provider: 'custom', apiKey: 'k', model: '', baseUrl: 'https://llm.example.com/v1' }, prompt), /모델/);
  assert.equal(extract.customUrl('https://llm.example.com/v1/chat/completions?x=1'), 'https://llm.example.com/v1/chat/completions');
  assert.equal(extract.customUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1/chat/completions');
  assert.throws(() => extract.customUrl('http://llm.example.com/v1'), /https/);
  assert.throws(() => extract.customUrl('not a url'), /형식/);
});

test('llmAnalysis makes one call and returns the parsed lists', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ choices: [{ message: { content: '{"facts":[],"suggestions":[{"text":"a"}]}' } }] }) };
  };
  const input = { reply, characterNames: NAMES, userName: '하정', userText: '', entry: codex.emptyEntry('P1') };
  const data = await extract.llmAnalysis({ provider: 'hive', apiKey: 'k' }, input, fakeFetch);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.messages.length, 2);
  assert.deepEqual(data.suggestions, [{ text: 'a' }]);
  const failing = async () => ({ ok: false, status: 401, text: async () => 'bad key' });
  await assert.rejects(extract.llmAnalysis({ provider: 'hive', apiKey: 'k' }, input, failing), /DeepSeek \(theHive\) 401: bad key/);
});

test('a holding-back sentence opens a thread instead of a page', () => {
  const r = line('쿠레아', '그건 비밀이야. 나중에 말해줄게. 나는 밤하늘을 좋아해.');
  assert.deepEqual(
    extract.ruleExtract(r, NAMES, null).map((f) => f.category),
    ['likes'],
  );
  assert.deepEqual(extract.ruleThreads(r, NAMES), [{ character: '쿠레아', title: '그건 비밀이야.', foreshadow: '그건 비밀이야.', trigger: '' }]);
  assert.equal(extract.isThreadHint('아직은 말 못 해'), true);
  assert.equal(extract.isThreadHint('언젠가 알게 될 거야'), true);
  assert.equal(extract.isThreadHint('언젠가 바다에 가보고 싶어'), false);
});

test('ruleThreads skips questions, the narrator and actions', () => {
  const r = {
    id: 'M',
    contents: [
      { speaker: '유즈', position: 'LEFT', text: '그거 비밀이야? *비밀이야, 라고 속삭인다*' },
      { speaker: '', position: 'NARRATOR', text: '그건 비밀이야.' },
    ],
  };
  assert.deepEqual(extract.ruleThreads(r, NAMES), []);
});

test('ruleAnalysis returns the same shape as the model', () => {
  const data = extract.ruleAnalysis(reply, NAMES, codex.emptyEntry('P1'));
  assert.deepEqual(Object.keys(data).sort(), ['facts', 'relations', 'resolved', 'suggestions', 'threads']);
  assert.equal(data.facts[0].category, 'past');
});

test('ruleExtract on the real room history opens 과거 and 꿈 for 유즈', () => {
  const { messages } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'history-real.json'), 'utf8'));
  const turns = zeta.historyTurns(messages);
  assert.equal(turns.length, 4);
  const entry = codex.emptyEntry('P1');
  const picked = turns.map((t) => {
    const names = codex.replyCharacters(t.reply, NAMES, '하정');
    const fragments = extract.ruleExtract(t.reply, names, entry);
    codex.mergeFragments(entry, fragments, {});
    return fragments.map((f) => `${f.character}/${f.category}`);
  });
  assert.deepEqual(picked[1], ['유즈/past']);
  assert.deepEqual(picked[3], ['유즈/dream']);
});
