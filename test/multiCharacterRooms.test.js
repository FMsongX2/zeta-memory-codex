// Rooms other than the recorded one: one character, nine characters, a speaker missing from
// the plot list, narrator-only replies, name variants, another persona, and moving between
// rooms. The messages are synthetic but in the exact shape Zeta's messages API returns.
const test = require('node:test');
const assert = require('node:assert/strict');
const zetaApi = require('../extension/shared/zetaApi.js');
const characterNames = require('../extension/shared/characterNames.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const questionSuggestions = require('../extension/shared/questionSuggestions.js');
const graphLayout = require('../extension/shared/graphLayout.js');
const plotProgress = require('../extension/shared/plotProgress.js');
require('../extension/shared/ruleAnalyzer.js');
require('../extension/shared/llmProviders.js');
require('../extension/shared/llmAnalyzer.js');

// The nine women of the plot "자러 온 여동생의 친구들".
const NINE_NAMES = ['유리', '히카리', '카나', '미리아', '메이나', '유카', '미나', '아이노', '하루카'];
const NINE_PLOT = { id: 'PLOT-9', name: '자러 온 여동생의 친구들', characters: NINE_NAMES.map((name) => ({ name, imageUrl: '' })) };
const SOLO_PLOT = { id: 'PLOT-1', name: '혼자 사는 선배', characters: [{ name: '서윤', imageUrl: '' }] };

let messageCounter = 0;
// One message of Zeta's messages API. lines: [speakerName, text] pairs; null speaker = narrator.
function botMessage(roomId, lines) {
  messageCounter += 1;
  return {
    id: `MESSAGE-${messageCounter}`,
    roomId,
    sender: { type: 'BOT' },
    contents: lines.map(([speakerName, text]) => ({ type: 'TEXT', speakerName: speakerName || '내레이터', position: speakerName ? 'LEFT' : 'NARRATOR', text })),
    isIntro: false,
    messageTime: new Date(Date.UTC(2026, 10, 30, 12, 0, messageCounter)).toISOString(),
  };
}
function playerMessage(roomId, text) {
  messageCounter += 1;
  return { id: `MESSAGE-${messageCounter}`, roomId, sender: { type: 'USER' }, contents: [{ type: 'TEXT', speakerName: '', position: 'RIGHT', text }], messageTime: new Date(Date.UTC(2026, 10, 30, 12, 0, messageCounter)).toISOString() };
}

// The service worker's analysis with chrome.storage replaced by a Map.
function loadReplyAnalysis() {
  const storage = new Map([['settings', { mode: 'rules' }]]);
  globalThis.chrome = {
    storage: {
      local: {
        get: async (key) => (storage.has(key) ? { [key]: structuredClone(storage.get(key)) } : {}),
        set: async (items) => Object.entries(items).forEach(([key, value]) => storage.set(key, structuredClone(value))),
      },
    },
  };
  require('../extension/background/graphStorage.js');
  require('../extension/background/replyAnalysis.js');
  return { analyzeTurns: globalThis.ZetaCodex.replyAnalysis.analyzeTurns, storage };
}

test('resolveCharacterName maps family names, titles and vocatives to the plot name', () => {
  const resolve = (name) => characterNames.resolveCharacterName(name, NINE_NAMES, '하정');
  assert.equal(resolve('미시마 히카리'), '히카리');
  assert.equal(resolve('히카리 언니'), '히카리');
  assert.equal(resolve('히카리언니'), '히카리');
  assert.equal(resolve('유리야'), '유리', 'vocative after a vowel');
  assert.equal(resolve(' 하루카 '), '하루카');
  assert.equal(resolve('Guest'), '하정', 'the player under a placeholder');
  assert.equal(resolve('하정 오빠'), '하정');
  assert.equal(resolve('유리아'), '유리아', '아 does not follow a vowel: another person, not 유리');
  assert.equal(resolve('점원'), '점원', 'someone outside the plot keeps their name');
  assert.equal(characterNames.resolveCharacterName('하은아', ['하은'], ''), '하은', 'vocative after a final consonant');
  assert.equal(characterNames.resolveCharacterName('지양', ['지양', '지'], ''), '지양', 'a name ending like a title stays whole');
});

test('listCharactersInReply counts a speaker once, skips the narrator and adds speakers missing from the plot', () => {
  const message = botMessage('ROOM-B', [
    [null, '*거실에 아이들이 모여 있다.*'],
    ['히카리', '안녕하세요!'],
    ['카나', '오빠 왔다~'],
    ['히카리', '*손을 흔든다* 오늘 신세 질게요.'],
    ['편의점 점원', '봉투 필요하세요?'],
  ]);
  const reply = zetaApi.convertMessageToReply(message);
  assert.deepEqual(zetaApi.listCharactersInReply(reply, [], '하정'), ['히카리', '카나', '편의점 점원']);
  const narratorOnly = zetaApi.convertMessageToReply(botMessage('ROOM-B', [[null, '*밤이 깊어 간다.*']]));
  assert.deepEqual(zetaApi.listCharactersInReply(narratorOnly, ['유리'], '하정'), ['유리'], 'only the known names');
});

test('alignReplySpeakers relabels a name variant and leaves the narrator alone', () => {
  const reply = zetaApi.convertMessageToReply(botMessage('ROOM-B', [[null, '*미시마 히카리가 웃었다.*'], ['미시마 히카리', '나 사실 어릴 때 피아노 쳤었어.']]));
  const aligned = characterNames.alignReplySpeakers(reply, NINE_NAMES);
  assert.equal(aligned.contents[0].position, 'NARRATOR');
  assert.equal(aligned.contents[0].speaker, '내레이터');
  assert.equal(aligned.contents[1].speaker, '히카리');
});

test('applyReplyFindings stores model findings written with name variants under the plot names', () => {
  const graph = knowledgeGraph.createEmptyGraph(NINE_PLOT.id);
  const reply = zetaApi.convertMessageToReply(botMessage('ROOM-B', [['히카리', '하정 오빠는 유리 언니 오빠잖아. 나 사실 어릴 때 피아노 쳤었어.']]));
  const findings = {
    facts: [{ character: '미시마 히카리', speaker: '히카리 언니', category: 'past', fact: '히카리는 어릴 때 피아노를 쳤다', evidence: '어릴 때 피아노 쳤었어' }],
    relations: [{ from: '히카리', to: 'Guest', label: '친구의 오빠', evidence: '하정 오빠는 유리 언니 오빠잖아' }],
    threads: [],
    resolved: [],
  };
  const changes = knowledgeGraph.applyReplyFindings(graph, reply, findings, { characterNames: NINE_NAMES, userName: '하정', source: { at: 1 } });
  assert.deepEqual(changes.rejected, []);
  assert.equal(graph.characters['히카리'].fragments[0].category, 'past');
  assert.equal(graph.characters['미시마 히카리'], undefined, 'no second entry for the same person');
  assert.deepEqual(graph.relations.map(({ from, to }) => [from, to]), [['히카리', '하정']]);
});

test('adoptPlayerName moves relations and suggestions to the persona of another room of the plot', () => {
  const graph = knowledgeGraph.createEmptyGraph(NINE_PLOT.id);
  knowledgeGraph.adoptPlayerName(graph, '하정');
  graph.relations.push({ from: '유리', to: '하정', label: '오빠', evidence: '우리 오빠' });
  graph.suggestions.push({ text: '유리한테 나는 어떤 사람이야?', target: { type: 'relation', character: '유리', other: '하정' } });
  knowledgeGraph.adoptPlayerName(graph, '민준');
  assert.equal(graph.relations[0].to, '민준');
  assert.equal(graph.suggestions[0].target.other, '민준');
  assert.equal(graph.playerName, '민준');
  knowledgeGraph.adoptPlayerName(graph, '');
  assert.equal(graph.playerName, '민준', 'an unknown persona keeps the last one');
});

test('a one-character plot gets cards without pairs between characters', () => {
  const graph = knowledgeGraph.createEmptyGraph(SOLO_PLOT.id);
  graph.characters['서윤'] = { name: '서윤', fragments: [] };
  const cards = questionSuggestions.chooseSuggestions(graph, ['서윤'], '하정', []);
  assert.equal(cards.length, 3);
  for (const card of cards) assert.equal(card.target.character, '서윤');
  const relationCard = cards.find((card) => card.target.type === 'relation');
  assert.ok(!relationCard || relationCard.target.other === '하정', 'the only relation to ask about is with the player');
});

test('with nine characters the cards are about the speakers of the last reply', () => {
  const graph = knowledgeGraph.createEmptyGraph(NINE_PLOT.id);
  for (const name of NINE_NAMES) graph.characters[name] = { name, fragments: [] };
  const cards = questionSuggestions.chooseSuggestions(graph, NINE_NAMES, '하정', [], [], ['하루카', '미나']);
  const people = cards.flatMap((card) => [card.target.character, card.target.other].filter(Boolean));
  assert.ok(people.length > 0);
  for (const name of people) assert.ok(['하루카', '미나', '하정'].includes(name), `${name} is in the scene`);
});

test('the graph of a nine-character plot keeps every node and page label apart', () => {
  const graph = knowledgeGraph.createEmptyGraph(NINE_PLOT.id);
  for (const name of NINE_NAMES) graph.characters[name] = { name, fragments: [] };
  graph.relations.push({ from: '유리', to: '하정', label: '여동생', evidence: '우리 오빠' });
  graph.threads.push({ id: 't1', character: '유리', title: '숨긴 이야기', evidence: '...', status: 'open', at: 1 });
  const layout = graphLayout.layoutRadialGraph(graph, '유리', '하정');
  const outer = layout.nodes.filter((node) => ['person', 'player', 'thread'].includes(node.kind));
  assert.equal(outer.length, 10, 'eight other girls, the player and the thread');
  assert.equal(layout.hiddenCount, 0);
  assert.equal(layout.isCrowded, true);
  const NODE_RADIUS = 18;
  for (const [index, node] of layout.nodes.entries()) {
    assert.ok(node.x - NODE_RADIUS >= 0 && node.x + NODE_RADIUS <= layout.view.width && node.y - NODE_RADIUS >= 0 && node.y + NODE_RADIUS <= layout.view.height, `${node.id} inside the view`);
    for (const other of layout.nodes.slice(index + 1)) {
      assert.ok(Math.hypot(node.x - other.x, node.y - other.y) >= 2 * NODE_RADIUS, `${node.id} and ${other.id} do not overlap`);
    }
  }
  // A page label (up to six characters, about 60px wide) sits 17-30px under its node, or as
  // far above it when the layout moved it there. No outer node may cover it.
  for (const page of layout.nodes.filter((node) => node.kind === 'category')) {
    const top = page.labelAbove ? page.y - 32 : page.y + 17;
    const box = { left: page.x - 30, right: page.x + 30, top, bottom: top + 14 };
    for (const node of outer) {
      const isClear = node.x + NODE_RADIUS < box.left || node.x - NODE_RADIUS > box.right || node.y - NODE_RADIUS > box.bottom || node.y + NODE_RADIUS < box.top;
      assert.ok(isClear, `${node.id} leaves the label of ${page.id} visible`);
    }
  }
});

test('more outer nodes than fit are counted instead of drawn', () => {
  const graph = knowledgeGraph.createEmptyGraph('P');
  const names = Array.from({ length: 14 }, (_, index) => `인물${index}`);
  for (const name of names) graph.characters[name] = { name, fragments: [] };
  const layout = graphLayout.layoutRadialGraph(graph, names[0], '하정');
  assert.equal(layout.nodes.filter((node) => node.kind === 'person' || node.kind === 'player').length, 11);
  assert.equal(layout.hiddenCount, 3, '13 other people and the player, 11 places');
});

test('listPlotCharacters lists the plot, characters met later, and never the persona', () => {
  const graph = knowledgeGraph.createEmptyGraph(SOLO_PLOT.id);
  graph.characters['편의점 점원'] = { name: '편의점 점원', fragments: [] };
  graph.characters['하정'] = { name: '하정', fragments: [] };
  const names = plotProgress.listPlotCharacters(SOLO_PLOT, graph, '하정').map((character) => character.name);
  assert.deepEqual(names, ['서윤', '편의점 점원']);
});

test('analyzeTurns handles nine characters, a new speaker, a narrator-only reply and a second room with another persona', async () => {
  const { analyzeTurns, storage } = loadReplyAnalysis();
  const roomA = 'ROOM-NINE-A';
  const messagesA = [
    playerMessage(roomA, '다들 왔어?'),
    botMessage(roomA, [
      [null, '*현관이 시끌벅적하다.*'],
      ['히카리', '나 사실 어릴 때 피아노 쳤었어.'],
      ['미시마 하루카', '나는 공포 영화가 제일 무서워.'],
      ['히카리', '*고개를 끄덕인다* 그건 나중에 말해줄게.'],
    ]),
    playerMessage(roomA, '그렇구나.'),
    botMessage(roomA, [[null, '*밤이 깊어 간다. 아무도 말이 없다.*']]),
    playerMessage(roomA, '편의점 다녀올게.'),
    botMessage(roomA, [['편의점 점원', '저는 고양이를 정말 좋아해요.']]),
  ];
  const summaryA = await analyzeTurns({ plot: NINE_PLOT, roomId: roomA, userName: '하정', turns: zetaApi.pairRepliesWithPlayerLines(messagesA) });
  assert.equal(summaryA.processed, 3);
  const graph = storage.get(`codex:${NINE_PLOT.id}`);
  assert.deepEqual(Object.keys(graph.characters).slice(0, 9), NINE_NAMES, 'every plot character has an entry');
  assert.equal(graph.characters['히카리'].fragments[0].category, 'past');
  assert.equal(graph.characters['하루카'].fragments[0].category, 'dislikes', '"미시마 하루카" is 하루카');
  assert.equal(graph.characters['미시마 하루카'], undefined);
  assert.equal(graph.characters['편의점 점원'].fragments[0].category, 'likes', 'a speaker missing from the plot list is kept');
  assert.equal(graph.threads[0].character, '히카리');
  assert.equal(graph.playerName, '하정');
  assert.equal(storage.get(`room:${roomA}`), NINE_PLOT.id);

  // The same reply again (a reload) is not counted twice.
  const again = await analyzeTurns({ plot: NINE_PLOT, roomId: roomA, userName: '하정', turns: zetaApi.pairRepliesWithPlayerLines(messagesA) });
  assert.equal(again.processed, 0);

  // Another room of the same plot, with another persona: same graph, player relations follow.
  const roomB = 'ROOM-NINE-B';
  storage.get(`codex:${NINE_PLOT.id}`).relations.push({ from: '유리', to: '하정', label: '오빠', evidence: '우리 오빠' });
  const messagesB = [playerMessage(roomB, '안녕'), botMessage(roomB, [['유리', '민준 오빠, 나는 언젠가 파리에 가보고 싶어.']])];
  const summaryB = await analyzeTurns({ plot: NINE_PLOT, roomId: roomB, userName: '민준', turns: zetaApi.pairRepliesWithPlayerLines(messagesB) });
  assert.equal(summaryB.processed, 1);
  const shared = storage.get(`codex:${NINE_PLOT.id}`);
  assert.equal(shared.characters['유리'].fragments[0].category, 'dream');
  assert.equal(shared.characters['히카리'].fragments.length, 1, 'what room A found is still there');
  assert.deepEqual(shared.relations.map(({ from, to }) => [from, to]), [['유리', '민준']]);
  assert.equal(shared.characters['민준'], undefined, 'the persona is not a character');
  assert.equal(storage.get(`room:${roomB}`), NINE_PLOT.id);
});

test('a one-character plot is analysed without any other character', async () => {
  const { analyzeTurns, storage } = loadReplyAnalysis();
  const messages = [playerMessage('ROOM-SOLO', '뭐 해?'), botMessage('ROOM-SOLO', [['서윤', '나 사실 비 오는 날을 좋아해.']])];
  const summary = await analyzeTurns({ plot: SOLO_PLOT, roomId: 'ROOM-SOLO', userName: '하정', turns: zetaApi.pairRepliesWithPlayerLines(messages) });
  assert.equal(summary.processed, 1);
  const graph = storage.get(`codex:${SOLO_PLOT.id}`);
  assert.deepEqual(Object.keys(graph.characters), ['서윤']);
  assert.equal(graph.suggestions.length, 3);
  for (const card of graph.suggestions) assert.equal(card.target.character, '서윤');
});

test('with several characters a model question that names nobody is addressed to its target', () => {
  const graph = knowledgeGraph.createEmptyGraph(NINE_PLOT.id);
  for (const name of NINE_NAMES) graph.characters[name] = { name, fragments: [] };
  graph.threads.push({ id: 't1', character: '유리', title: '중요한 회의', foreshadow: '지금 중요한 회의 중이야', status: 'open', at: 1 });
  const model = [{ text: '무슨 중요한 회의 중이었어?', target: { type: 'thread', character: '유리', thread: 't1' } }];
  const [first] = questionSuggestions.chooseSuggestions(graph, NINE_NAMES, '하정', model, ['오빠 자랑은 또 뭐 있어?'], ['유리']);
  assert.equal(first.text, '유리, 무슨 중요한 회의 중이었어?');
  const named = [{ text: '오빠 자랑은 그만하고, 유리 너는 뭐 좋아해?', target: { type: 'category', character: '유리', category: 'likes' } }];
  const cards = questionSuggestions.chooseSuggestions(graph, NINE_NAMES, '하정', named, [], ['유리']);
  assert.ok(cards.some((card) => card.text === '오빠 자랑은 그만하고, 유리 너는 뭐 좋아해?'), 'a question that already names her stays as it is');
  const solo = questionSuggestions.chooseSuggestions(graph, ['유리'], '하정', model, [], []);
  assert.equal(solo[0].text, '무슨 중요한 회의 중이었어?', 'with one character there is nobody else to mean');
});
