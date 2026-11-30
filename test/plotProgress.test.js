const test = require('node:test');
const assert = require('node:assert/strict');
const plotProgress = require('../extension/shared/plotProgress.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');

const PLOT = { id: 'P1', name: '여동생이 흡혈귀를 주워왔다', characters: [{ name: '유즈', imageUrl: 'yuzu.png' }, { name: '쿠레아', imageUrl: '' }, { name: '하정', imageUrl: '' }] };

test('the codex covers the plot characters and those the graph met, not the player', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '미아', category: 'past', fact: '미아는 옆집에 산다', evidence: '옆집 살아' }], { at: 1 });
  const characters = plotProgress.listPlotCharacters(PLOT, graph, '하정');
  assert.deepEqual(characters.map((character) => character.name), ['유즈', '쿠레아', '미아']);
  assert.equal(characters[0].imageUrl, 'yuzu.png');
  assert.equal(characters[2].fragments.length, 1);
});

test('open pages are counted over all characters, with a key per open page', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '유즈', category: 'past', fact: '유즈는 공원에서 쿠레아를 주웠다', evidence: '공원에서 주웠어' }], { at: 1 });
  graph.relations.push({ from: '유즈', to: '쿠레아', label: '보호자', evidence: '내가 데려왔어' });
  const characters = plotProgress.listPlotCharacters(PLOT, graph, '하정');
  assert.deepEqual(plotProgress.summarizeOpenPages(characters, graph), { openPages: 3, totalPages: 12 });
  assert.deepEqual(plotProgress.listOpenPageKeys(characters, graph).sort(), ['유즈:bond', '유즈:past', '쿠레아:bond']);
  assert.deepEqual(plotProgress.summarizeOpenPages(plotProgress.listPlotCharacters(PLOT, null, '하정'), null), { openPages: 0, totalPages: 12 });
});
