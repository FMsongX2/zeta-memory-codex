// Places the nodes of one character's knowledge graph on two rings for the side panel's SVG:
// the six pages on the inner ring, other characters, the player and the character's
// threads on the outer ring. Pure geometry, so it is tested without a browser.
// Loaded as a classic script (side panel) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codexRules = (root.ZetaCodex && root.ZetaCodex.codexRules) || require('./codexRules.js');
  const knowledgeGraph = (root.ZetaCodex && root.ZetaCodex.knowledgeGraph) || require('./knowledgeGraph.js');

  const VIEW = { width: 360, height: 300, centerX: 180, centerY: 150, innerRadius: 70, outerRadius: 112 };
  // Outer nodes take these angles in order: first between the page nodes, so their edges do not
  // cross page nodes, then in line with the pages. Never under the bottom page (90°): its label
  // hangs below it, right where that node would be.
  const OUTER_SLOT_ANGLES = [-60, 0, 60, 120, 180, 240, -90, 30, 150, -30, 210];
  // More people and threads than slots are counted in hiddenCount and mentioned under the graph.
  const MAX_OUTER_NODES = OUTER_SLOT_ANGLES.length;
  // With many outer nodes their labels get shorter so neighbours do not overlap.
  const CROWDED_OUTER_NODES = 8;

  function pointOnRing(angleDegrees, radius) {
    const radians = (angleDegrees * Math.PI) / 180;
    return { x: Math.round(VIEW.centerX + radius * Math.cos(radians)), y: Math.round(VIEW.centerY + radius * Math.sin(radians)) };
  }

  // A page label normally sits under its node. On the lower half that is toward the outer ring,
  // so when an outer node is in line with the page the label goes above it instead.
  function placesLabelAbove(pageAngle, usedOuterAngles) {
    const isLowerHalf = Math.sin((pageAngle * Math.PI) / 180) > 0.1;
    return isLowerHalf && usedOuterAngles.includes(pageAngle);
  }

  // Returns { view, nodes, edges, hiddenCount, isCrowded }. Node ids: char:, cat:, person:, thread:.
  // Outer nodes in order of interest: people related to the centre, the player, open threads,
  // other people, resolved threads.
  function layoutRadialGraph(graph, centerName, userName) {
    knowledgeGraph.fillMissingGraphFields(graph);
    const character = graph.characters[centerName] || { name: centerName, fragments: [] };
    const nodes = [{ id: `char:${centerName}`, kind: 'center', label: centerName, ...pointOnRing(0, 0) }];
    const edges = [];

    const pageAngle = (index) => -90 + index * 60;
    codexRules.CATEGORIES.forEach((category, index) => {
      const fragmentCount = character.fragments.filter((fragment) => fragment.category === category.id).length;
      const isOpenedByRelation = category.id === 'bond' && knowledgeGraph.listRelationsOf(graph, centerName).length > 0;
      const isOpen = fragmentCount > 0 || isOpenedByRelation;
      const position = pointOnRing(pageAngle(index), VIEW.innerRadius);
      nodes.push({ id: `cat:${category.id}`, kind: 'category', label: category.label, count: fragmentCount, open: isOpen, labelAbove: false, ...position });
      edges.push({ from: `char:${centerName}`, to: `cat:${category.id}`, kind: isOpen ? 'fact' : 'locked' });
    });

    const otherPeople = Object.keys(graph.characters).filter((name) => name !== centerName && name !== userName);
    const isRelated = (name) => knowledgeGraph.listRelationsOf(graph, centerName, name).length > 0;
    const newestFirst = (a, b) => b.at - a.at;
    const threads = graph.threads.filter((thread) => thread.character === centerName);
    const personNode = (name) => ({ id: `person:${name}`, kind: name === userName ? 'player' : 'person', label: name === userName ? `나 (${name})` : name, name });
    const threadNode = (thread) => ({ id: `thread:${thread.id}`, kind: 'thread', label: thread.title, status: thread.status, thread: thread.id });
    const candidates = [
      ...otherPeople.filter(isRelated).map(personNode),
      ...(userName ? [personNode(userName)] : []),
      ...threads.filter((thread) => thread.status === 'open').sort(newestFirst).map(threadNode),
      ...otherPeople.filter((name) => !isRelated(name)).map(personNode),
      ...threads.filter((thread) => thread.status !== 'open').sort(newestFirst).map(threadNode),
    ];
    const outerNodes = candidates.slice(0, MAX_OUTER_NODES);
    const usedAngles = OUTER_SLOT_ANGLES.slice(0, outerNodes.length);
    outerNodes.forEach((node, index) => nodes.push({ ...node, ...pointOnRing(usedAngles[index], VIEW.outerRadius) }));
    nodes.filter((node) => node.kind === 'category').forEach((node, index) => (node.labelAbove = placesLabelAbove(pageAngle(index), usedAngles)));

    const shownIds = new Set(nodes.map((node) => node.id));
    const personNodeId = (name) => (name === centerName ? `char:${centerName}` : `person:${name}`);
    for (const relation of graph.relations) {
      const from = personNodeId(relation.from);
      const to = personNodeId(relation.to);
      if (shownIds.has(from) && shownIds.has(to)) edges.push({ from, to, kind: 'relation', label: relation.label });
    }
    for (const thread of threads) {
      if (!shownIds.has(`thread:${thread.id}`)) continue;
      edges.push({ from: `char:${centerName}`, to: `thread:${thread.id}`, kind: thread.status === 'open' ? 'thread' : 'thread-resolved' });
      if (thread.payoff) edges.push({ from: `cat:${thread.payoff.category}`, to: `thread:${thread.id}`, kind: 'resolves' });
    }
    return { view: VIEW, nodes, edges, hiddenCount: candidates.length - outerNodes.length, isCrowded: outerNodes.length > CROWDED_OUTER_NODES };
  }

  const api = { layoutRadialGraph };
  root.ZetaCodex = root.ZetaCodex || {};
  root.ZetaCodex.graphLayout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
