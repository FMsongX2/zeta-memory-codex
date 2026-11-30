const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../extension/shared/codex.js');
const zeta = require('../extension/shared/zeta.js');
const graph = require('../extension/shared/graph.js');

const NAMES = ['유즈', '쿠레아'];
const PLAYER = '하정';
const { messages } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'history-real.json'), 'utf8'));
const turns = zeta.historyTurns(messages);
// Turn 3 of the real room: the player asks what 쿠레아 likes and 유즈 answers for her.
const likesTurn = turns[2];
const meta = (messageId) => ({ roomId: 'R', messageId, at: 1 });
const ctx = (messageId) => ({ names: NAMES, userName: PLAYER, meta: meta(messageId) });

test('applyTurn stores what a model found in the real reply and rejects what the reply does not say', () => {
  const entry = codex.emptyEntry('P1');
  const found = {
    facts: [
      // What DeepSeek returned for this reply: said by 유즈, about 쿠레아.
      { character: '쿠레아', speaker: '유즈', category: 'likes', fact: '쿠레아는 피 냄새와 불고기를 좋아한다', evidence: '피 냄새도 좋고, 불고기 먹을 때도 좋아하고' },
      { character: '쿠레아', category: 'secret', fact: '쿠레아는 사실 인간이 되고 싶다', evidence: '인간이 되고 싶어' },
    ],
    relations: [
      { from: '쿠레아', to: PLAYER, label: '경계하는 상대', evidence: '...가까이 오지 마.' },
      { from: '쿠레아', to: '유즈', label: '주인', evidence: '쿠레아는 유즈의 하인이다' },
    ],
    threads: [{ character: '쿠레아', title: '쿠레아의 송곳니', foreshadow: '작은 송곳니가 살짝 드러난다', trigger: '송곳니를 물으면' }],
  };
  const result = graph.applyTurn(entry, likesTurn.reply, found, ctx(likesTurn.reply.id));

  assert.deepEqual(
    result.added.map((f) => [f.character, f.speaker, f.category]),
    [['쿠레아', '유즈', 'likes']],
  );
  assert.deepEqual(
    result.relations.map((r) => `${r.from}->${r.to}:${r.label}`),
    ['쿠레아->하정:경계하는 상대'],
  );
  assert.deepEqual(
    result.threads.map((t) => [t.id, t.character, t.status]),
    [['t1', '쿠레아', 'open']],
  );
  assert.deepEqual(
    result.rejected.map((r) => [r.kind, r.reason]),
    [
      ['fact', 'evidence not found in the reply'],
      ['relation', 'evidence not found in the reply'],
    ],
  );
  assert.deepEqual(result.unlocked, [
    { character: '쿠레아', category: 'likes' },
    { character: '쿠레아', category: 'bond' },
  ]);
  assert.equal(entry.characters['유즈'], undefined, 'nothing was filed under the speaker');
});

test('applyTurn skips relations and threads it already has', () => {
  const entry = codex.emptyEntry('P1');
  const found = {
    relations: [{ from: '쿠레아', to: PLAYER, label: '경계하는 상대', evidence: '가까이 오지 마' }],
    threads: [{ character: '쿠레아', title: '쿠레아의 송곳니', foreshadow: '작은 송곳니가 살짝 드러난다', trigger: '송곳니를 물으면' }],
  };
  graph.applyTurn(entry, likesTurn.reply, found, ctx('M1'));
  const again = graph.applyTurn(entry, likesTurn.reply, { ...found, relations: [{ ...found.relations[0], from: PLAYER, to: '쿠레아' }] }, ctx('M2'));
  assert.deepEqual([again.relations, again.threads], [[], []]);
  assert.equal(entry.relations.length, 1);
  assert.equal(entry.threads.length, 1);
});

test('a later reply resolves an open thread with a verified fact', () => {
  const entry = codex.emptyEntry('P1');
  const hint = { id: 'M1', contents: [{ speaker: '쿠레아', position: 'LEFT', text: '내가 왜 공원에 있었는지는... 나중에 말해줄게.' }] };
  graph.applyTurn(entry, hint, { threads: [{ character: '쿠레아', title: '공원에 있던 이유', foreshadow: '나중에 말해줄게', trigger: '공원에 오기 전 일을 물으면' }] }, ctx('M1'));
  assert.deepEqual(entry.threads[0], {
    id: 't1', character: '쿠레아', title: '공원에 있던 이유', foreshadow: '나중에 말해줄게', trigger: '공원에 오기 전 일을 물으면', status: 'open', messageId: 'M1', at: 1,
  });

  const answer = { id: 'M2', contents: [{ speaker: '쿠레아', position: 'LEFT', text: '원래 살던 성에서 쫓겨났어. 그래서 공원에 있었던 거야.' }] };
  const bad = graph.applyTurn(entry, answer, { resolved: [{ thread: 't9', category: 'past', fact: '쿠레아는 성에서 쫓겨났다', evidence: '원래 살던 성에서 쫓겨났어' }] }, ctx('M2'));
  assert.deepEqual(bad.rejected.map((r) => r.reason), ['no open thread: t9']);

  const result = graph.applyTurn(entry, answer, { resolved: [{ thread: 't1', category: 'past', fact: '쿠레아는 원래 살던 성에서 쫓겨났다', evidence: '원래 살던 성에서 쫓겨났어' }] }, ctx('M2'));
  assert.deepEqual(result.resolved.map((t) => t.id), ['t1']);
  assert.equal(entry.threads[0].status, 'resolved');
  assert.equal(entry.threads[0].payoff.category, 'past');
  assert.equal(entry.threads[0].payoff.evidence, '원래 살던 성에서 쫓겨났어');
  assert.deepEqual(result.unlocked, [{ character: '쿠레아', category: 'past' }]);
  assert.equal(entry.characters['쿠레아'].fragments[0].fact, '쿠레아는 원래 살던 성에서 쫓겨났다');
});

test('verifyRelation needs two different known people and a quote from one of them', () => {
  const reply = { contents: [{ speaker: '유즈', position: 'LEFT', text: '괜찮아, 우리 오빠야.' }] };
  const ok = graph.verifyRelation({ from: '유즈', to: PLAYER, label: '여동생', evidence: '우리 오빠야' }, reply, NAMES, PLAYER);
  assert.equal(ok.ok, true);
  assert.equal(graph.verifyRelation({ from: '유즈', to: '유즈', label: 'x', evidence: '우리 오빠야' }, reply, NAMES, PLAYER).ok, false);
  assert.equal(graph.verifyRelation({ from: '하정', to: '민수', label: 'x', evidence: '우리 오빠야' }, reply, NAMES, PLAYER).ok, false);
  assert.equal(graph.verifyRelation({ from: '유즈', to: PLAYER, label: '아주아주아주아주아주아주아주 긴 관계 이름', evidence: '우리 오빠야' }, reply, NAMES, PLAYER).ok, false);
  // 쿠레아 and 하정 did not say this line.
  assert.equal(graph.verifyRelation({ from: '쿠레아', to: PLAYER, label: '남매', evidence: '우리 오빠야' }, reply, NAMES, PLAYER).ok, false);
});

test('without a model there is one card per follow-up type: just said, related person, locked page', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '유즈', category: 'past', fact: '유즈는 공원에서 쿠레아를 주웠다', evidence: '공원에서 주웠어' }], { at: 5 });
  const list = graph.pickSuggestions(entry, NAMES, PLAYER, []);
  assert.deepEqual(
    list.map((s) => [s.kind, s.kindLabel, s.text, s.reason]),
    [
      ['concept', '방금 나온 이야기', '유즈, 방금 한 얘기 조금 더 자세히 들려줄래?', '유즈 · 유즈는 공원에서 쿠레아를 주웠다'],
      ['related', '관련 인물', '유즈는 쿠레아랑 어떤 사이야?', '유즈–쿠레아 관계를 아직 모름'],
      ['general', '잠긴 칸', '쿠레아, 어릴 때 기억나는 일 있어?', '쿠레아 · 과거 칸이 아직 잠김'],
    ],
  );
  assert.ok(list.every((s) => s.source === 'template'));
});

test('an open thread takes the first card and its reason shows the trigger', () => {
  const entry = codex.emptyEntry('P1');
  entry.threads.push({ id: 't1', character: '쿠레아', title: '공원에 있던 이유', trigger: '공원에 오기 전 일을 물으면', foreshadow: '...', status: 'open', at: 1 });
  const [first] = graph.pickSuggestions(entry, NAMES, PLAYER, []);
  assert.equal(first.kind, 'concept');
  assert.equal(first.target.thread, 't1');
  assert.equal(first.reason, '떡밥 · 공원에 있던 이유 → 공원에 오기 전 일을 물으면');
});

test('a type without candidates gives its card to the next best target', () => {
  const entry = codex.emptyEntry('P1');
  const list = graph.pickSuggestions(entry, NAMES, PLAYER, []);
  assert.deepEqual(
    list.map((s) => s.kind),
    ['related', 'general', 'general'],
    'nothing has been said yet, so there is no "just said" card',
  );
});

test('with every page open the related card asks about known people', () => {
  const entry = codex.emptyEntry('P1');
  for (const name of NAMES) {
    codex.mergeFragments(entry, codex.CATEGORY_IDS.map((category) => ({ character: name, category, fact: `${name} ${category}`, evidence: `${name}-${category}` })), { at: 1 });
  }
  entry.relations.push({ from: '유즈', to: '쿠레아', label: '보호자', evidence: '...' });
  const list = graph.pickSuggestions(entry, NAMES, PLAYER, []);
  assert.deepEqual(list.map((s) => s.kind), ['concept', 'related', 'related']);
  assert.equal(list[1].text, '유즈, 나는 너한테 어떤 사람이야?', 'unknown links come before known ones');
});

test('model suggestions are kept only when their target exists, one per type', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '쿠레아', speaker: '유즈', category: 'likes', fact: '쿠레아는 피 냄새를 좋아한다', evidence: '피 냄새도 좋고' }], { at: 1 });
  entry.threads.push({ id: 't1', character: '유즈', title: '친구가 본 이상한 것', foreshadow: '...', trigger: '친구 얘기를 물으면', status: 'open', at: 1 });
  const fromModel = [
    { text: '쿠레아는 뭘 좋아해?', target: { type: 'category', character: '쿠레아', category: 'likes' } }, // page already open
    { text: '쿠레아, 무서운 거 있어?', target: { type: 'category', character: '쿠레아', category: 'dislikes' } },
    { text: '유즈, 그 친구가 본 게 뭐였어?', target: { type: 'thread', character: '유즈', thread: '친구가 본 이상한 것' } }, // title instead of id
    { text: '쿠레아, 피 냄새 말고 또 좋아하는 냄새 있어?', target: { type: 'fact', character: '쿠레아', fact: '쿠레아는 피 냄새를 좋아한다' } },
    { text: '쿠레아, 나 아직 무서워?', target: { type: 'relation', character: '쿠레아', other: PLAYER } },
    { text: '민수는 누구야?', target: { type: 'relation', character: '쿠레아', other: '민수' } }, // unknown person
    { text: '', target: { type: 'category', character: '유즈', category: 'past' } },
  ];
  const list = graph.pickSuggestions(entry, NAMES, PLAYER, fromModel);
  assert.deepEqual(
    list.map((s) => [s.kind, s.source, s.text]),
    [
      ['concept', 'llm', '유즈, 그 친구가 본 게 뭐였어?'],
      ['related', 'llm', '쿠레아, 나 아직 무서워?'],
      ['general', 'llm', '쿠레아, 무서운 거 있어?'],
    ],
  );
  assert.equal(list[0].target.thread, 't1');
  assert.equal(graph.validSuggestion(fromModel[0], entry, NAMES, PLAYER), null);
  assert.deepEqual(graph.validSuggestion(fromModel[3], entry, NAMES, PLAYER).target, { type: 'fact', character: '쿠레아', fact: '쿠레아는 피 냄새를 좋아한다' });
  assert.equal(graph.validSuggestion(fromModel[5], entry, NAMES, PLAYER), null);
});

test('buildGraph centres one character with six pages, people, threads and labelled relations', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '쿠레아', speaker: '유즈', category: 'likes', fact: 'f', evidence: '피 냄새도 좋고' }], {});
  entry.characters['유즈'] = { name: '유즈', fragments: [] };
  entry.relations.push({ from: '쿠레아', to: PLAYER, label: '경계하는 상대', evidence: '가까이 오지 마' });
  entry.relations.push({ from: '유즈', to: PLAYER, label: '여동생', evidence: '우리 오빠야' });
  entry.threads.push({ id: 't1', character: '쿠레아', title: '송곳니', evidence: '...', status: 'resolved', at: 1, payoff: { category: 'likes' } });

  const g = graph.buildGraph(entry, '쿠레아', PLAYER);
  const ids = g.nodes.map((n) => n.id);
  assert.deepEqual(ids, ['char:쿠레아', 'cat:past', 'cat:likes', 'cat:dislikes', 'cat:secret', 'cat:bond', 'cat:dream', 'person:유즈', 'person:하정', 'thread:t1']);
  const node = (id) => g.nodes.find((n) => n.id === id);
  assert.equal(node('cat:likes').open, true);
  assert.equal(node('cat:likes').count, 1);
  assert.equal(node('cat:bond').open, true, 'opened by the relation to the player');
  assert.equal(node('cat:past').open, false);
  assert.equal(node('person:하정').kind, 'player');
  assert.equal(node('person:하정').label, '나 (하정)');
  const edge = (from, to) => g.edges.find((e) => e.from === from && e.to === to);
  assert.equal(edge('char:쿠레아', 'person:하정').label, '경계하는 상대');
  assert.equal(edge('person:유즈', 'person:하정').label, '여동생', 'relations between other people are drawn too');
  assert.equal(edge('char:쿠레아', 'thread:t1').kind, 'thread-resolved');
  assert.equal(edge('cat:likes', 'thread:t1').kind, 'resolves');
  for (const n of g.nodes) {
    assert.ok(n.x > 20 && n.x < g.view.width - 20 && n.y > 20 && n.y < g.view.height - 20, `${n.id} inside the view`);
  }
});

test('a model suggestion that repeats what the player just asked is dropped', () => {
  const entry = codex.emptyEntry('P1');
  const fromModel = [{ text: '유즈, 너 원래 흡혈귀 같은 거 무서워하지 않았어?', target: { type: 'category', character: '유즈', category: 'dislikes' } }];
  const asked = ['쿠레아는 어디서 데려온 거야? 너는 원래 흡혈귀 같은 거 무서워하지 않았어?'];
  assert.equal(graph.pickSuggestions(entry, NAMES, PLAYER, fromModel, []).some((s) => s.source === 'llm'), true);
  assert.equal(graph.pickSuggestions(entry, NAMES, PLAYER, [{ ...fromModel[0], text: '너는 원래 흡혈귀 같은 거 무서워하지 않았어?' }], asked).some((s) => s.source === 'llm'), false);
});

test('a "just said" model suggestion without a fact text aims at the character’s newest fact', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '유즈', category: 'past', fact: '유즈는 고백을 거절했다', evidence: '거절했어' }], { at: 3 });
  const s = graph.validSuggestion({ text: '고백한 애들 중에 누가 제일 별로였어?', target: { type: 'fact', character: '유즈' } }, entry, NAMES, PLAYER);
  assert.deepEqual(s.target, { type: 'fact', character: '유즈', fact: '유즈는 고백을 거절했다' });
});

test('a thread suggestion with an unknown id falls back to the character’s only open thread', () => {
  const entry = codex.emptyEntry('P1');
  entry.threads.push({ id: 't1', character: '유즈', title: '친구가 본 이상한 것', foreshadow: '...', trigger: '', status: 'open', at: 1 });
  const s = graph.validSuggestion({ text: '그 친구가 공원에서 뭘 봤대?', target: { type: 'thread', character: '유즈', thread: '0' } }, entry, NAMES, PLAYER);
  assert.equal(s.target.thread, 't1');
  assert.equal(graph.validSuggestion({ text: '쿠레아, 그 얘기 더 해줘', target: { type: 'thread', character: '쿠레아', thread: '0' } }, entry, NAMES, PLAYER), null);
});

test('inside "just said" an open thread comes before a new fact, even a model one', () => {
  const entry = codex.emptyEntry('P1');
  codex.mergeFragments(entry, [{ character: '유즈', category: 'past', fact: '유즈는 고백을 거절했다', evidence: '거절했어' }], { at: 3 });
  entry.threads.push({ id: 't1', character: '유즈', title: '친구가 본 이상한 것', foreshadow: '...', trigger: '친구 얘기를 물으면', status: 'open', at: 1 });
  const [first] = graph.pickSuggestions(entry, NAMES, PLAYER, [{ text: '고백한 애들 중에 누가 제일 별로였어?', target: { type: 'fact', character: '유즈' } }]);
  assert.equal(first.target.type, 'thread');
});

test('a payoff keeps its own subject even when it resolves another character’s thread', () => {
  const entry = codex.emptyEntry('P1');
  entry.threads.push({ id: 't1', character: '유즈', title: '공원에서 쿠레아를 발견한 경위', foreshadow: '...', trigger: '', status: 'open', at: 1 });
  // Real reply after "쿠레아, 어릴 때 기억나는 일 있어?" in the test room.
  const reply = { id: 'M2', contents: [{ speaker: '쿠레아', position: 'LEFT', text: '...배고파서 많이 울었어. 아무도 안 왔어. 그래서 공원까지 걸어갔는데, 유즈가... 유즈가 왔어.' }] };
  const result = graph.applyTurn(entry, reply, { resolved: [{ thread: 't1', character: '쿠레아', category: 'past', fact: '쿠레아는 공원까지 걸어갔다', evidence: '그래서 공원까지 걸어갔는데' }] }, ctx('M2'));
  assert.deepEqual(result.resolved.map((t) => t.id), ['t1']);
  assert.equal(entry.threads[0].payoff.character, '쿠레아');
  assert.equal(entry.characters['유즈'], undefined);
  assert.deepEqual(result.unlocked, [{ character: '쿠레아', category: 'past' }]);
});

test('the template thread question quotes the line that raised it', () => {
  const thread = { id: 't1', character: '유즈', title: '친구가 본 것', foreshadow: '친구가 오늘 이상한 거 봤다고 해서 가봤더니', status: 'open' };
  assert.equal(graph.threadQuestion(thread), '유즈, 아까 "친구가 오늘 이상한 거 봤다고 해서 가봤더니"라고 했잖아. 그 얘기 조금만 더 들려줄 수 있어?');
});
