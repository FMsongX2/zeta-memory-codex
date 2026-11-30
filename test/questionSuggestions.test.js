const test = require('node:test');
const assert = require('node:assert/strict');
const questionSuggestions = require('../extension/shared/questionSuggestions.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const codexRules = require('../extension/shared/codexRules.js');
const { CHARACTER_NAMES, PLAYER_NAME } = require('./fixtureLoader.js');

test('without a model there is one card per follow-up type: just said, related person, locked page', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'past', fact: '유즈는 공원에서 쿠레아를 주웠다', evidence: '공원에서 주웠어' }], { at: 5 });
  const list = questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, []);
  assert.deepEqual(
    list.map((suggestion) => [suggestion.kind, suggestion.kindLabel, suggestion.text, suggestion.reason]),
    [
      ['concept', '방금 나온 이야기', '유즈, 방금 한 얘기 조금 더 자세히 들려줄래?', '유즈 · 유즈는 공원에서 쿠레아를 주웠다'],
      ['related', '관련 인물', '유즈는 쿠레아랑 어떤 사이야?', '유즈–쿠레아 관계를 아직 모름'],
      ['general', '잠긴 칸', '쿠레아, 어릴 때 기억나는 일 있어?', '쿠레아 · 과거 칸이 아직 잠김'],
    ],
  );
  assert.ok(list.every((suggestion) => suggestion.source === 'template'));
});

test('an open thread takes the first card and its reason shows the trigger', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  graph.threads.push({ id: 't1', character: '쿠레아', title: '공원에 있던 이유', trigger: '공원에 오기 전 일을 물으면', foreshadow: '...', status: 'open', at: 1 });
  const [first] = questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, []);
  assert.equal(first.kind, 'concept');
  assert.equal(first.target.thread, 't1');
  assert.equal(first.reason, '떡밥 · 공원에 있던 이유 → 공원에 오기 전 일을 물으면');
});

test('a type without candidates gives its card to the next best target', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const list = questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, []);
  assert.deepEqual(
    list.map((suggestion) => suggestion.kind),
    ['related', 'general', 'general'],
    'nothing has been said yet, so there is no "just said" card',
  );
});

test('with every page open the related card asks about known people', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  for (const name of CHARACTER_NAMES) {
    knowledgeGraph.addFragments(graph, codexRules.CATEGORY_IDS.map((category) => ({ character: name, category, fact: `${name} ${category}`, evidence: `${name}-${category}` })), { at: 1 });
  }
  graph.relations.push({ from: '유즈', to: '쿠레아', label: '보호자', evidence: '...' });
  const list = questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, []);
  assert.deepEqual(list.map((suggestion) => suggestion.kind), ['concept', 'related', 'related']);
  assert.equal(list[1].text, '유즈, 나는 너한테 어떤 사람이야?', 'unknown links come before known ones');
});

test('model suggestions are kept only when their target exists, one per type', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '쿠레아', speaker: '유즈', category: 'likes', fact: '쿠레아는 피 냄새를 좋아한다', evidence: '피 냄새도 좋고' }], { at: 1 });
  graph.threads.push({ id: 't1', character: '유즈', title: '친구가 본 이상한 것', foreshadow: '...', trigger: '친구 얘기를 물으면', status: 'open', at: 1 });
  const fromModel = [
    { text: '쿠레아는 뭘 좋아해?', target: { type: 'category', character: '쿠레아', category: 'likes' } }, // page already open
    { text: '쿠레아, 무서운 거 있어?', target: { type: 'category', character: '쿠레아', category: 'dislikes' } },
    { text: '유즈, 그 친구가 본 게 뭐였어?', target: { type: 'thread', character: '유즈', thread: '친구가 본 이상한 것' } }, // title instead of id
    { text: '쿠레아, 피 냄새 말고 또 좋아하는 냄새 있어?', target: { type: 'fact', character: '쿠레아', fact: '쿠레아는 피 냄새를 좋아한다' } },
    { text: '쿠레아, 나 아직 무서워?', target: { type: 'relation', character: '쿠레아', other: PLAYER_NAME } },
    { text: '민수는 누구야?', target: { type: 'relation', character: '쿠레아', other: '민수' } }, // unknown person
    { text: '', target: { type: 'category', character: '유즈', category: 'past' } },
  ];
  const list = questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, fromModel);
  assert.deepEqual(
    list.map((suggestion) => [suggestion.kind, suggestion.source, suggestion.text]),
    [
      ['concept', 'llm', '유즈, 그 친구가 본 게 뭐였어?'],
      ['related', 'llm', '쿠레아, 나 아직 무서워?'],
      ['general', 'llm', '쿠레아, 무서운 거 있어?'],
    ],
  );
  assert.equal(list[0].target.thread, 't1');
  assert.equal(questionSuggestions.validateModelSuggestion(fromModel[0], graph, CHARACTER_NAMES, PLAYER_NAME), null);
  assert.deepEqual(questionSuggestions.validateModelSuggestion(fromModel[3], graph, CHARACTER_NAMES, PLAYER_NAME).target, { type: 'fact', character: '쿠레아', fact: '쿠레아는 피 냄새를 좋아한다' });
  assert.equal(questionSuggestions.validateModelSuggestion(fromModel[5], graph, CHARACTER_NAMES, PLAYER_NAME), null);
});

test('a model suggestion that repeats what the player just asked is dropped', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const fromModel = [{ text: '유즈, 너 원래 흡혈귀 같은 거 무서워하지 않았어?', target: { type: 'category', character: '유즈', category: 'dislikes' } }];
  const asked = ['쿠레아는 어디서 데려온 거야? 너는 원래 흡혈귀 같은 거 무서워하지 않았어?'];
  assert.equal(questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, fromModel, []).some((suggestion) => suggestion.source === 'llm'), true);
  assert.equal(questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, [{ ...fromModel[0], text: '너는 원래 흡혈귀 같은 거 무서워하지 않았어?' }], asked).some((suggestion) => suggestion.source === 'llm'), false);
});

test('a "just said" model suggestion without a fact text aims at the character’s newest fact', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'past', fact: '유즈는 고백을 거절했다', evidence: '거절했어' }], { at: 3 });
  const s = questionSuggestions.validateModelSuggestion({ text: '고백한 애들 중에 누가 제일 별로였어?', target: { type: 'fact', character: '유즈' } }, graph, CHARACTER_NAMES, PLAYER_NAME);
  assert.deepEqual(s.target, { type: 'fact', character: '유즈', fact: '유즈는 고백을 거절했다' });
});

test('a thread suggestion with an unknown id falls back to the character’s only open thread', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  graph.threads.push({ id: 't1', character: '유즈', title: '친구가 본 이상한 것', foreshadow: '...', trigger: '', status: 'open', at: 1 });
  const s = questionSuggestions.validateModelSuggestion({ text: '그 친구가 공원에서 뭘 봤대?', target: { type: 'thread', character: '유즈', thread: '0' } }, graph, CHARACTER_NAMES, PLAYER_NAME);
  assert.equal(s.target.thread, 't1');
  assert.equal(questionSuggestions.validateModelSuggestion({ text: '쿠레아, 그 얘기 더 해줘', target: { type: 'thread', character: '쿠레아', thread: '0' } }, graph, CHARACTER_NAMES, PLAYER_NAME), null);
});

test('inside "just said" an open thread comes before a new fact, even a model one', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'past', fact: '유즈는 고백을 거절했다', evidence: '거절했어' }], { at: 3 });
  graph.threads.push({ id: 't1', character: '유즈', title: '친구가 본 이상한 것', foreshadow: '...', trigger: '친구 얘기를 물으면', status: 'open', at: 1 });
  const [first] = questionSuggestions.chooseSuggestions(graph, CHARACTER_NAMES, PLAYER_NAME, [{ text: '고백한 애들 중에 누가 제일 별로였어?', target: { type: 'fact', character: '유즈' } }]);
  assert.equal(first.target.type, 'thread');
});

test('the template thread question quotes the line that raised it', () => {
  const thread = { id: 't1', character: '유즈', title: '친구가 본 것', foreshadow: '친구가 오늘 이상한 거 봤다고 해서 가봤더니', status: 'open' };
  assert.equal(questionSuggestions.buildThreadFollowUpQuestion(thread), '유즈, 아까 "친구가 오늘 이상한 거 봤다고 해서 가봤더니"라고 했잖아. 그 얘기 조금만 더 들려줄 수 있어?');
});
