const test = require('node:test');
const assert = require('node:assert/strict');
const llmAnalyzer = require('../extension/shared/llmAnalyzer.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const { CHARACTER_NAMES, streamedReply: reply } = require('./fixtureLoader.js');

test('parseModelAnalysis reads JSON wrapped in a code fence, caps each list and fills missing ones', () => {
  const text = '```json\n{"facts":[{},{},{},{}],"suggestions":[{},{},{},{}],"threads":[{}]}\n```';
  const data = llmAnalyzer.parseModelAnalysis(text);
  assert.equal(data.facts.length, 3);
  assert.equal(data.suggestions.length, 3);
  assert.equal(data.threads.length, 1);
  assert.deepEqual(data.relations, []);
  assert.deepEqual(data.resolved, []);
  assert.throws(() => llmAnalyzer.parseModelAnalysis('기억 없음'), /JSON/);
  assert.throws(() => llmAnalyzer.parseModelAnalysis('{"items":[]}'), /배열/);
});

test('buildAnalysisPrompt sends a compact graph: locked pages, known facts, relations and open thread ids', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다', evidence: '딸기 좋아해' }], {});
  graph.relations.push({ from: '유즈', to: '하정', label: '여동생', evidence: '우리 오빠야' });
  graph.threads.push({ id: 't1', character: '쿠레아', title: '쿠레아가 숨긴 이름', evidence: '...', status: 'open' });
  graph.threads.push({ id: 't2', character: '쿠레아', title: '이미 풀린 이야기', evidence: '...', status: 'resolved' });
  const prompt = llmAnalyzer.buildAnalysisPrompt({ reply, characterNames: CHARACTER_NAMES, userName: '하정', userText: '어릴 때 기억나?', graph });
  assert.match(prompt.system, /그대로 복사/);
  assert.match(prompt.system, /character 는 B, speaker 는 A/);
  assert.match(prompt.system, /"캐릭터" 목록의 표기 그대로/, 'names come from the room, not from the prompt');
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
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다', evidence: '딸기 좋아해' }], {});
  knowledgeGraph.addFragments(graph, [{ character: '쿠레아', category: 'past', fact: '쿠레아는 공원에 있었다', evidence: '공원' }], {});
  graph.relations.push({ from: '쿠레아', to: '하정', label: '경계하는 상대', evidence: '...' });
  graph.relations.push({ from: '유즈', to: '쿠레아', label: '보호자', evidence: '...' });
  graph.threads.push({ id: 't1', character: '유즈', title: '친구가 본 것', trigger: '친구 얘기를 물으면', status: 'open' });
  const summary = llmAnalyzer.summarizeGraphForPrompt(graph, CHARACTER_NAMES, ['쿠레아']);
  assert.match(summary, /\[쿠레아\]/);
  assert.match(summary, /쿠레아는 공원에 있었다/);
  assert.doesNotMatch(summary, /\[유즈\]|딸기/, 'a character who did not speak is not summarised');
  assert.match(summary, /유즈 → 쿠레아: 보호자/, 'but her edge to the speaker is');
  assert.match(summary, /쿠레아 → 하정: 경계하는 상대/);
  assert.doesNotMatch(summary, /t1/);
  assert.match(llmAnalyzer.summarizeGraphForPrompt(graph, CHARACTER_NAMES, ['유즈']), /t1 \(유즈\): 친구가 본 것 \/ trigger: 친구 얘기를 물으면/);
});

test('llmAnalyzer.analyzeReply makes one call and returns the parsed lists', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ choices: [{ message: { content: '{"facts":[],"suggestions":[{"text":"a"}]}' } }] }) };
  };
  const input = { reply, characterNames: CHARACTER_NAMES, userName: '하정', userText: '', graph: knowledgeGraph.createEmptyGraph('P1'), settings: { provider: 'hive', apiKey: 'k' } };
  const data = await llmAnalyzer.analyzeReply(input, fakeFetch);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.messages.length, 2);
  assert.deepEqual(data.suggestions, [{ text: 'a' }]);
  const failing = async () => ({ ok: false, status: 401, text: async () => 'bad key' });
  await assert.rejects(llmAnalyzer.analyzeReply(input, failing), /DeepSeek \(theHive\) 401: bad key/);
});
