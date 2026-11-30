// The graph tab: an SVG drawing of one character's knowledge graph (no chart library) and
// the details of the node the player clicked, with the original lines.
(function (root) {
  'use strict';

  const { codexRules, knowledgeGraph, graphLayout } = root.ZetaCodex;
  const { escapeHtml, shortenText, renderQuote, renderAskButton, renderRelationItem, renderThreadDetail } = root.ZetaCodex.panel;

  const NODE_RADIUS = { center: 26, category: 17, person: 18, player: 18, thread: 15 };

  function renderEdge(edge, nodesById) {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    const line = `<line class="edge ${edge.kind}" x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}"/>`;
    if (!edge.label) return line;
    // Labels on edges from the centre sit past the inner ring so they do not cover page nodes.
    const position = from.kind === 'center' ? 0.62 : 0.5;
    const x = Math.round(from.x + (to.x - from.x) * position);
    const y = Math.round(from.y + (to.y - from.y) * position);
    return `${line}<text class="edge-label" x="${x}" y="${y + 3}">${escapeHtml(shortenText(edge.label, 8))}</text>`;
  }

  // Page labels sit under their node, or above it when the layout says an outer node is in the
  // way. Outer labels point away from the centre so they stay clear of the edges and the edge
  // labels. Only outer labels are shortened when crowded; page labels stay whole.
  function renderNodeLabel(node, radius, view, isCrowded) {
    const maxLength = node.kind === 'category' ? 8 : isCrowded ? 5 : node.kind === 'thread' ? 7 : 8;
    // "나 (하정)" cut to five characters would end in the middle of the name.
    const label = isCrowded && node.kind === 'player' ? '나' : node.label;
    const text = escapeHtml(shortenText(label, maxLength));
    if (node.kind === 'category') return `<text class="label" x="${node.x}" y="${node.labelAbove ? node.y - radius - 5 : node.y + radius + 11}">${text}</text>`;
    const offsetX = node.x - view.centerX;
    const offsetY = node.y - view.centerY;
    const distance = Math.hypot(offsetX, offsetY) || 1;
    const [directionX, directionY] = [offsetX / distance, offsetY / distance];
    const x = Math.round(node.x + directionX * (radius + 4));
    const y = Math.round(node.y + directionY * (radius + 4) + (directionY > 0.5 ? 9 : directionY < -0.5 ? -2 : 3));
    const anchor = directionX > 0.5 ? 'start' : directionX < -0.5 ? 'end' : 'middle';
    return `<text class="label" x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
  }

  function renderNode(node, { characterName, selectedNodeId, freshPageKeys, view, isCrowded }) {
    const radius = NODE_RADIUS[node.kind];
    const stateClass = node.kind === 'category' ? (node.open ? 'open' : 'locked') : node.kind === 'thread' ? node.status : '';
    const selectedClass = selectedNodeId === node.id ? ' selected' : '';
    const freshClass = node.kind === 'category' && freshPageKeys.has(`${characterName}:${node.id.slice(4)}`) ? ' fresh' : '';
    const innerText = node.kind === 'center' ? shortenText(node.label, 4) : node.kind === 'category' ? (node.count ? String(node.count) : '') : node.kind === 'thread' ? '?' : '';
    const label = node.kind === 'center' ? '' : renderNodeLabel(node, radius, view, isCrowded);
    return `<g class="node ${node.kind} ${stateClass}${selectedClass}${freshClass}" data-action="toggleNode" data-node-id="${escapeHtml(node.id)}" role="button" tabindex="0" aria-label="${escapeHtml(node.label)}">
      <circle cx="${node.x}" cy="${node.y}" r="${radius}"/>
      <text class="inner" x="${node.x}" y="${node.y + 4}">${escapeHtml(innerText)}</text>${label}</g>`;
  }

  // What the selected node knows, with the original lines it came from.
  function renderNodeDetail({ graph, character, userName, selectedNodeId }) {
    const nodeId = selectedNodeId || '';
    if (nodeId.startsWith('cat:')) {
      const category = codexRules.findCategory(nodeId.slice(4));
      const fragments = character.fragments.filter((fragment) => fragment.category === category.id);
      const relations = category.id === 'bond' ? knowledgeGraph.listRelationsOf(graph, character.name) : [];
      if (!fragments.length && !relations.length) {
        return `<h3>${escapeHtml(category.label)} · 잠김</h3><p class="hint">${escapeHtml(category.hint)}</p>${renderAskButton(category.buildQuestion(character.name))}`;
      }
      const fragmentItems = fragments.map((fragment) => `<li><p class="fact">${escapeHtml(fragment.fact)}</p>${renderQuote(fragment.evidence, fragment.speaker)}</li>`);
      return `<h3>${escapeHtml(category.label)}</h3><ul class="frags">${fragmentItems.join('')}${relations.map(renderRelationItem).join('')}</ul>`;
    }
    if (nodeId.startsWith('person:')) {
      const otherName = nodeId.slice(7);
      const heading = `<h3>${escapeHtml(character.name)} – ${escapeHtml(otherName)}</h3>`;
      const relations = knowledgeGraph.listRelationsOf(graph, character.name, otherName);
      if (relations.length) return `${heading}<ul class="frags">${relations.map(renderRelationItem).join('')}</ul>`;
      const aboutWhom = otherName === userName ? '나는' : codexRules.nameWithParticle(otherName, '는', '은');
      return `${heading}<p class="hint">아직 드러난 관계가 없습니다.</p>${renderAskButton(`${character.name}, ${aboutWhom} 너한테 어떤 존재야?`)}`;
    }
    if (nodeId.startsWith('thread:')) {
      const thread = graph.threads.find((item) => item.id === nodeId.slice(7));
      return thread ? renderThreadDetail(thread) : '';
    }
    return '<p class="hint">노드를 누르면 근거가 된 원문을 볼 수 있습니다.</p>';
  }

  // character: { name, fragments }. freshPageKeys: "name:category" pages opened a moment ago.
  function renderGraphView({ graph, character, userName, selectedNodeId, freshPageKeys }) {
    const layout = graphLayout.layoutRadialGraph(graph, character.name, userName);
    const nodesById = new Map(layout.nodes.map((node) => [node.id, node]));
    const edges = layout.edges.map((edge) => renderEdge(edge, nodesById)).join('');
    const nodeContext = { characterName: character.name, selectedNodeId, freshPageKeys, view: layout.view, isCrowded: layout.isCrowded };
    const hiddenNote = layout.hiddenCount ? `<span class="hidden-count">자리가 모자라 관계가 드러나지 않은 인물과 해소된 떡밥 ${layout.hiddenCount}개는 생략했습니다</span>` : '';
    const nodes = layout.nodes.map((node) => renderNode(node, nodeContext)).join('');
    return `<figure class="graph">
      <svg viewBox="0 0 ${layout.view.width} ${layout.view.height}" role="group" aria-label="${escapeHtml(character.name)} 지식 그래프">${edges}${nodes}</svg>
      <figcaption class="legend"><span class="k open">열린 칸</span><span class="k locked">잠긴 칸</span><span class="k thread">떡밥</span><span class="k resolved">해소</span>${hiddenNote}</figcaption>
    </figure>
    <div class="detail">${renderNodeDetail({ graph, character, userName, selectedNodeId })}</div>`;
  }

  root.ZetaCodex.panel.renderGraphView = renderGraphView;
})(globalThis);
