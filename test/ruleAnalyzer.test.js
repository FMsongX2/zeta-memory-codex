const test = require('node:test');
const assert = require('node:assert/strict');
const ruleAnalyzer = require('../extension/shared/ruleAnalyzer.js');
const evidenceCheck = require('../extension/shared/evidenceCheck.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const zetaApi = require('../extension/shared/zetaApi.js');
const { CHARACTER_NAMES, PLAYER_NAME, streamedReply: reply, loadRealRoomTurns, replyWithOneLine: line } = require('./fixtureLoader.js');

test('splitSpokenSentences drops *action* parts and keeps spoken sentences whole', () => {
  const list = ruleAnalyzer.splitSpokenSentences(reply.contents[0].text);
  assert.deepEqual(list, ['아, 오빠가 초등학교 때 나 울린 거?', '내 아이스크림 몰래 먹고 아니라고 했다가 들켰잖아.', '그때 오빠 진짜 바보 같았는데.']);
  assert.deepEqual(ruleAnalyzer.splitSpokenSentences(reply.contents[1].text), []);
});

test('findFragmentsByKeywords turns the real reply into a verified "past" page for 유즈', () => {
  const fragments = ruleAnalyzer.findFragmentsByKeywords(reply, CHARACTER_NAMES, knowledgeGraph.createEmptyGraph('P1'));
  const sentence = '내 아이스크림 몰래 먹고 아니라고 했다가 들켰잖아.';
  assert.deepEqual(fragments, [{ character: '유즈', category: 'past', fact: sentence, evidence: sentence }]);
  for (const f of fragments) assert.equal(evidenceCheck.checkFragment(f, reply, CHARACTER_NAMES).isValid, true);
});

test('findFragmentsByKeywords ignores the narrator and actions, even with keywords', () => {
  const testReply = { id: 'M', roomId: 'R', contents: [{ speaker: '', position: 'NARRATOR', text: '유즈는 어릴 때부터 고양이를 좋아해 왔다.' }, line('유즈', '*좋아하는 인형을 꼭 끌어안는다*').contents[0]] };
  assert.deepEqual(ruleAnalyzer.findFragmentsByKeywords(testReply, CHARACTER_NAMES, null), []);
});

test('findFragmentsByKeywords returns at most two fragments and prefers locked pages', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'likes', fact: '유즈는 딸기를 좋아한다', evidence: '딸기 좋아해' }], {});
  const testReply = line('유즈', '나 민트초코 진짜 좋아해. 천둥 치는 밤은 너무 싫어. 언젠가 바다에 꼭 가보고 싶어.');
  const fragments = ruleAnalyzer.findFragmentsByKeywords(testReply, CHARACTER_NAMES, graph);
  assert.equal(fragments.length, 2);
  assert.deepEqual(
    fragments.map((fragment) => fragment.category),
    ['dislikes', 'dream'],
    'the already open "likes" page comes last and is cut',
  );
});

test('findFragmentsByKeywords skips sentences already in the codex', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const testReply = line('쿠레아', '나는 햇빛이 정말 싫어.');
  knowledgeGraph.addFragments(graph, ruleAnalyzer.findFragmentsByKeywords(testReply, CHARACTER_NAMES, graph), {});
  assert.deepEqual(ruleAnalyzer.findFragmentsByKeywords(testReply, CHARACTER_NAMES, graph), []);
});

test('findFragmentsByKeywords skips questions and sentences about another character', () => {
  const testReply = line('유즈', '음, 쿠레아 뭐 좋아해? 쿠레아는 나만 좋아해. 쿠레아는 내 소중한 가족이야.');
  assert.deepEqual(
    ruleAnalyzer.findFragmentsByKeywords(testReply, CHARACTER_NAMES, null).map((fragment) => [fragment.category, fragment.evidence]),
    [['bond', '쿠레아는 내 소중한 가족이야.']],
  );
});

test('categorizeSentence reads "…했잖아" as a shared memory', () => {
  assert.equal(ruleAnalyzer.categorizeSentence('그때 같이 바다 갔잖아.'), 'past');
  assert.equal(ruleAnalyzer.categorizeSentence('그거 내 거잖아.'), null);
});

test('categorizeSentence checks dislikes before likes', () => {
  assert.equal(ruleAnalyzer.categorizeSentence('나 그거 안 좋아해'), 'dislikes');
  assert.equal(ruleAnalyzer.categorizeSentence('나 그거 좋아해'), 'likes');
  assert.equal(ruleAnalyzer.categorizeSentence('오늘 날씨 맑네'), null);
});

test('a holding-back sentence opens a thread instead of a page', () => {
  const testReply = line('쿠레아', '그건 비밀이야. 나중에 말해줄게. 나는 밤하늘을 좋아해.');
  assert.deepEqual(
    ruleAnalyzer.findFragmentsByKeywords(testReply, CHARACTER_NAMES, null).map((fragment) => fragment.category),
    ['likes'],
  );
  assert.deepEqual(ruleAnalyzer.findThreadsByKeywords(testReply, CHARACTER_NAMES), [{ character: '쿠레아', title: '그건 비밀이야.', foreshadow: '그건 비밀이야.', trigger: '' }]);
  assert.equal(ruleAnalyzer.isHoldingBackSentence('아직은 말 못 해'), true);
  assert.equal(ruleAnalyzer.isHoldingBackSentence('언젠가 알게 될 거야'), true);
  assert.equal(ruleAnalyzer.isHoldingBackSentence('언젠가 바다에 가보고 싶어'), false);
});

test('findThreadsByKeywords skips questions, the narrator and actions', () => {
  const testReply = {
    id: 'M',
    contents: [
      { speaker: '유즈', position: 'LEFT', text: '그거 비밀이야? *비밀이야, 라고 속삭인다*' },
      { speaker: '', position: 'NARRATOR', text: '그건 비밀이야.' },
    ],
  };
  assert.deepEqual(ruleAnalyzer.findThreadsByKeywords(testReply, CHARACTER_NAMES), []);
});

test('ruleAnalyzer.analyzeReply returns the same shape as the model', async () => {
  const data = await ruleAnalyzer.analyzeReply({ reply, characterNames: CHARACTER_NAMES, graph: knowledgeGraph.createEmptyGraph('P1') });
  assert.deepEqual(Object.keys(data).sort(), ['facts', 'relations', 'resolved', 'suggestions', 'threads']);
  assert.equal(data.facts[0].category, 'past');
});

test('findFragmentsByKeywords on the real room history opens 과거 and 꿈 for 유즈', () => {
  const turns = loadRealRoomTurns();
  assert.equal(turns.length, 4);
  const graph = knowledgeGraph.createEmptyGraph('P1');
  const picked = turns.map((turn) => {
    const names = zetaApi.listCharactersInReply(turn.reply, CHARACTER_NAMES, PLAYER_NAME);
    const fragments = ruleAnalyzer.findFragmentsByKeywords(turn.reply, names, graph);
    knowledgeGraph.addFragments(graph, fragments, {});
    return fragments.map((fragment) => `${fragment.character}/${fragment.category}`);
  });
  assert.deepEqual(picked[1], ['유즈/past']);
  assert.deepEqual(picked[3], ['유즈/dream']);
});
