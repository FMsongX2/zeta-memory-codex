const test = require('node:test');
const assert = require('node:assert/strict');
const codexRules = require('../extension/shared/codexRules.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const { CHARACTER_NAMES, PLAYER_NAME, loadRealRoomTurns } = require('./fixtureLoader.js');

// Turn 3 of the real room: the player asks what 쿠레아 likes and 유즈 answers for her.
const likesTurn = loadRealRoomTurns()[2];
const findingContext = (messageId) => ({ characterNames: CHARACTER_NAMES, userName: PLAYER_NAME, source: { roomId: 'R', messageId, at: 1 } });

test('addFragments skips duplicates and records where each fragment came from', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1', '플롯');
  const source = { roomId: 'R', messageId: 'M1', at: 1 };
  const first = { character: '유즈', category: 'past', fact: '유즈는 초등학교 때 울었다', evidence: '초등학교 때 나 울린 거' };
  const second = { character: '유즈', category: 'past', fact: '유즈는 아이스크림을 뺏겼다', evidence: '내 아이스크림 몰래 먹고' };

  const firstAdded = knowledgeGraph.addFragments(graph, [first], source);
  assert.equal(firstAdded[0].messageId, 'M1');

  const secondAdded = knowledgeGraph.addFragments(graph, [second, { ...first, fact: '다른 요약' }], { ...source, messageId: 'M2' });
  assert.equal(secondAdded.length, 1, 'same evidence counts as a duplicate');
  assert.equal(graph.characters['유즈'].fragments.length, 2);
  assert.deepEqual(codexRules.listOpenCategories(graph.characters['유즈']), ['past']);
});

test('isKnownFragment treats contained facts as the same memory', () => {
  const existing = [{ fact: '유즈는 아이스크림을 좋아한다', evidence: 'a' }];
  assert.equal(knowledgeGraph.isKnownFragment({ fact: '아이스크림을 좋아한다', evidence: 'b' }, existing), true);
  assert.equal(knowledgeGraph.isKnownFragment({ fact: '유즈는 비 오는 날을 싫어한다', evidence: 'c' }, existing), false);
});

test('a processed reply is remembered once and empty ids are ignored', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  assert.equal(knowledgeGraph.hasProcessedReply(graph, 'M1'), false);
  knowledgeGraph.rememberProcessedReply(graph, 'M1');
  knowledgeGraph.rememberProcessedReply(graph, 'M1');
  knowledgeGraph.rememberProcessedReply(graph, '');
  assert.equal(knowledgeGraph.hasProcessedReply(graph, 'M1'), true);
  assert.equal(knowledgeGraph.hasProcessedReply(graph, ''), false);
  assert.deepEqual(graph.seen, ['M1']);
});

test('fillMissingGraphFields adds the graph fields to a graph saved by 0.1', () => {
  const old = { plotId: 'P1', plotName: '', characters: {}, seen: ['M1'] };
  const graph = knowledgeGraph.fillMissingGraphFields(old);
  assert.equal(graph, old);
  assert.deepEqual([graph.relations, graph.threads, graph.suggestions, graph.seen], [[], [], [], ['M1']]);
});

test('applyReplyFindings stores what a model found in the real reply and rejects what the reply does not say', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const found = {
    facts: [
      // What DeepSeek returned for this reply: said by 유즈, about 쿠레아.
      { character: '쿠레아', speaker: '유즈', category: 'likes', fact: '쿠레아는 피 냄새와 불고기를 좋아한다', evidence: '피 냄새도 좋고, 불고기 먹을 때도 좋아하고' },
      { character: '쿠레아', category: 'secret', fact: '쿠레아는 사실 인간이 되고 싶다', evidence: '인간이 되고 싶어' },
    ],
    relations: [
      { from: '쿠레아', to: PLAYER_NAME, label: '경계하는 상대', evidence: '...가까이 오지 마.' },
      { from: '쿠레아', to: '유즈', label: '주인', evidence: '쿠레아는 유즈의 하인이다' },
    ],
    threads: [{ character: '쿠레아', title: '쿠레아의 송곳니', foreshadow: '작은 송곳니가 살짝 드러난다', trigger: '송곳니를 물으면' }],
  };
  const result = knowledgeGraph.applyReplyFindings(graph, likesTurn.reply, found, findingContext(likesTurn.reply.id));

  assert.deepEqual(
    result.added.map((fragment) => [fragment.character, fragment.speaker, fragment.category]),
    [['쿠레아', '유즈', 'likes']],
  );
  assert.deepEqual(
    result.relations.map((relation) => `${relation.from}->${relation.to}:${relation.label}`),
    ['쿠레아->하정:경계하는 상대'],
  );
  assert.deepEqual(
    result.threads.map((thread) => [thread.id, thread.character, thread.status]),
    [['t1', '쿠레아', 'open']],
  );
  assert.deepEqual(
    result.rejected.map((rejection) => [rejection.kind, rejection.reason]),
    [
      ['fact', 'evidence not found in the reply'],
      ['relation', 'evidence not found in the reply'],
    ],
  );
  assert.deepEqual(result.unlocked, [
    { character: '쿠레아', category: 'likes' },
    { character: '쿠레아', category: 'bond' },
  ]);
  assert.equal(graph.characters['유즈'], undefined, 'nothing was filed under the speaker');
});

test('applyReplyFindings skips relations and threads it already has', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const found = {
    relations: [{ from: '쿠레아', to: PLAYER_NAME, label: '경계하는 상대', evidence: '가까이 오지 마' }],
    threads: [{ character: '쿠레아', title: '쿠레아의 송곳니', foreshadow: '작은 송곳니가 살짝 드러난다', trigger: '송곳니를 물으면' }],
  };
  knowledgeGraph.applyReplyFindings(graph, likesTurn.reply, found, findingContext('M1'));
  const again = knowledgeGraph.applyReplyFindings(graph, likesTurn.reply, { ...found, relations: [{ ...found.relations[0], from: PLAYER_NAME, to: '쿠레아' }] }, findingContext('M2'));
  assert.deepEqual([again.relations, again.threads], [[], []]);
  assert.equal(graph.relations.length, 1);
  assert.equal(graph.threads.length, 1);
});

test('a later reply resolves an open thread with a verified fact', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const hint = { id: 'M1', contents: [{ speaker: '쿠레아', position: 'LEFT', text: '내가 왜 공원에 있었는지는... 나중에 말해줄게.' }] };
  knowledgeGraph.applyReplyFindings(graph, hint, { threads: [{ character: '쿠레아', title: '공원에 있던 이유', foreshadow: '나중에 말해줄게', trigger: '공원에 오기 전 일을 물으면' }] }, findingContext('M1'));
  assert.deepEqual(graph.threads[0], {
    id: 't1', character: '쿠레아', title: '공원에 있던 이유', foreshadow: '나중에 말해줄게', trigger: '공원에 오기 전 일을 물으면', status: 'open', messageId: 'M1', at: 1,
  });

  const answer = { id: 'M2', contents: [{ speaker: '쿠레아', position: 'LEFT', text: '원래 살던 성에서 쫓겨났어. 그래서 공원에 있었던 거야.' }] };
  const bad = knowledgeGraph.applyReplyFindings(graph, answer, { resolved: [{ thread: 't9', category: 'past', fact: '쿠레아는 성에서 쫓겨났다', evidence: '원래 살던 성에서 쫓겨났어' }] }, findingContext('M2'));
  assert.deepEqual(bad.rejected.map((rejection) => rejection.reason), ['no open thread: t9']);

  const result = knowledgeGraph.applyReplyFindings(graph, answer, { resolved: [{ thread: 't1', category: 'past', fact: '쿠레아는 원래 살던 성에서 쫓겨났다', evidence: '원래 살던 성에서 쫓겨났어' }] }, findingContext('M2'));
  assert.deepEqual(result.resolved.map((thread) => thread.id), ['t1']);
  assert.equal(graph.threads[0].status, 'resolved');
  assert.equal(graph.threads[0].payoff.category, 'past');
  assert.equal(graph.threads[0].payoff.evidence, '원래 살던 성에서 쫓겨났어');
  assert.deepEqual(result.unlocked, [{ character: '쿠레아', category: 'past' }]);
  assert.equal(graph.characters['쿠레아'].fragments[0].fact, '쿠레아는 원래 살던 성에서 쫓겨났다');
});

test('a payoff keeps its own subject even when it resolves another character’s thread', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  graph.threads.push({ id: 't1', character: '유즈', title: '공원에서 쿠레아를 발견한 경위', foreshadow: '...', trigger: '', status: 'open', at: 1 });
  // Real reply after "쿠레아, 어릴 때 기억나는 일 있어?" in the test room.
  const reply = { id: 'M2', contents: [{ speaker: '쿠레아', position: 'LEFT', text: '...배고파서 많이 울었어. 아무도 안 왔어. 그래서 공원까지 걸어갔는데, 유즈가... 유즈가 왔어.' }] };
  const result = knowledgeGraph.applyReplyFindings(graph, reply, { resolved: [{ thread: 't1', character: '쿠레아', category: 'past', fact: '쿠레아는 공원까지 걸어갔다', evidence: '그래서 공원까지 걸어갔는데' }] }, findingContext('M2'));
  assert.deepEqual(result.resolved.map((thread) => thread.id), ['t1']);
  assert.equal(graph.threads[0].payoff.character, '쿠레아');
  assert.equal(graph.characters['유즈'], undefined);
  assert.deepEqual(result.unlocked, [{ character: '쿠레아', category: 'past' }]);
});
