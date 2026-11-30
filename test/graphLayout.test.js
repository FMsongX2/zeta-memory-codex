const test = require('node:test');
const assert = require('node:assert/strict');
const graphLayout = require('../extension/shared/graphLayout.js');
const knowledgeGraph = require('../extension/shared/knowledgeGraph.js');
const { PLAYER_NAME } = require('./fixtureLoader.js');

test('layoutRadialGraph centres one character with six pages, people, threads and labelled relations', () => {
  const graph = knowledgeGraph.createEmptyGraph('P1');
  knowledgeGraph.addFragments(graph, [{ character: '쿠레아', speaker: '유즈', category: 'likes', fact: 'f', evidence: '피 냄새도 좋고' }], {});
  graph.characters['유즈'] = { name: '유즈', fragments: [] };
  graph.relations.push({ from: '쿠레아', to: PLAYER_NAME, label: '경계하는 상대', evidence: '가까이 오지 마' });
  graph.relations.push({ from: '유즈', to: PLAYER_NAME, label: '여동생', evidence: '우리 오빠야' });
  graph.threads.push({ id: 't1', character: '쿠레아', title: '송곳니', evidence: '...', status: 'resolved', at: 1, payoff: { category: 'likes' } });

  const layout = graphLayout.layoutRadialGraph(graph, '쿠레아', PLAYER_NAME);
  const ids = layout.nodes.map((node) => node.id);
  // 유즈 has no relation with 쿠레아 herself, so she comes after the player.
  assert.deepEqual(ids, ['char:쿠레아', 'cat:past', 'cat:likes', 'cat:dislikes', 'cat:secret', 'cat:bond', 'cat:dream', 'person:하정', 'person:유즈', 'thread:t1']);
  const node = (id) => layout.nodes.find((node) => node.id === id);
  assert.equal(node('cat:likes').open, true);
  assert.equal(node('cat:likes').count, 1);
  assert.equal(node('cat:bond').open, true, 'opened by the relation to the player');
  assert.equal(node('cat:past').open, false);
  assert.equal(node('person:하정').kind, 'player');
  assert.equal(node('person:하정').label, '나 (하정)');
  const edge = (from, to) => layout.edges.find((item) => item.from === from && item.to === to);
  assert.equal(edge('char:쿠레아', 'person:하정').label, '경계하는 상대');
  assert.equal(edge('person:유즈', 'person:하정').label, '여동생', 'relations between other people are drawn too');
  assert.equal(edge('char:쿠레아', 'thread:t1').kind, 'thread-resolved');
  assert.equal(edge('cat:likes', 'thread:t1').kind, 'resolves');
  for (const node of layout.nodes) {
    assert.ok(node.x > 20 && node.x < layout.view.width - 20 && node.y > 20 && node.y < layout.view.height - 20, `${node.id} inside the view`);
  }
});
