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

test('parseFragments reads JSON wrapped in a code fence and caps the count', () => {
  const text = '```json\n{"fragments":[{"character":"유즈"},{},{},{}]}\n```';
  assert.equal(extract.parseFragments(text).length, 3);
  assert.throws(() => extract.parseFragments('기억 없음'), /JSON/);
  assert.throws(() => extract.parseFragments('{"items":[]}'), /fragments/);
});

test('LLM fragments still go through verification', () => {
  const modelOutput = JSON.stringify({
    fragments: [
      { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 오빠 때문에 울었다', evidence: '오빠가 초등학교 때 나 울린 거?' },
      { character: '쿠레아', category: 'secret', fact: '쿠레아는 사실 인간을 동경한다', evidence: '나는 인간이 부러워' },
    ],
  });
  const kept = extract
    .parseFragments(modelOutput)
    .map((f) => codex.verifyFragment(f, reply, NAMES))
    .filter((r) => r.ok);
  assert.deepEqual(
    kept.map((r) => r.fragment.character),
    ['유즈'],
  );
});

test('buildPrompt includes characters, known facts and the reply', () => {
  const prompt = extract.buildPrompt({
    reply,
    characterNames: NAMES,
    userText: '어릴 때 기억나?',
    known: [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다' }],
  });
  assert.match(prompt.system, /그대로 복사/);
  assert.match(prompt.user, /캐릭터: 유즈, 쿠레아/);
  assert.match(prompt.user, /유즈 \/ likes: 유즈는 딸기를 좋아한다/);
  assert.match(prompt.user, /\[내레이션\] 쿠레아는 햇빛을/);
});

test('llmRequest builds provider-specific requests', () => {
  const prompt = { system: 'S', user: 'U' };
  const gemini = extract.llmRequest({ provider: 'gemini', apiKey: 'k', model: '' }, prompt);
  assert.match(gemini.url, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions$/);
  assert.equal(gemini.headers.authorization, 'Bearer k');
  assert.equal(gemini.body.model, extract.PROVIDERS.gemini.model);

  const anthropic = extract.llmRequest({ provider: 'anthropic', apiKey: 'k', model: 'm' }, prompt);
  assert.equal(anthropic.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(anthropic.body.system, 'S');
  assert.equal(anthropic.body.model, 'm');
  assert.equal(extract.llmResponseText('anthropic', { content: [{ type: 'text', text: '{}' }] }), '{}');
  assert.equal(extract.llmResponseText('openai', { choices: [{ message: { content: '{"a":1}' } }] }), '{"a":1}');
  assert.throws(() => extract.llmRequest({ provider: 'x' }, prompt), /알 수 없는 제공자/);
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
