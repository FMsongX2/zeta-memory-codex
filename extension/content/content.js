// Isolated-world content script on zeta-ai.io (top frame).
// Receives API responses from hook.js, asks the service worker to extract memories,
// and draws the panel (suggested questions, graph, codex, threads) from chrome.storage.
(() => {
  'use strict';
  if (window.top !== window) return;

  const ZMC = globalThis.ZMC;
  const LOCK_ICON =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 1 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5zm1.5 0h3V5a1.5 1.5 0 1 0-3 0v2z"/></svg>';

  const PROVIDER_LABELS = { hive: 'DeepSeek', gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic', custom: '직접 입력' };

  const state = {
    roomId: roomIdFromUrl(),
    plot: null, // { id, name, imageUrl, characters: [{ name, imageUrl }] }
    userName: '',
    entry: null, // stored codex and knowledge graph for the plot
    history: new Map(), // messageId -> Zeta message, from the messages API
    selected: null, // character name shown in the panel
    tab: 'graph', // graph | codex | threads
    node: null, // graph node whose details are open
    collapsed: window.innerWidth < 1100,
    openQuotes: new Set(),
    fresh: new Set(), // "name:category" pages unlocked a moment ago (for the highlight)
    status: '',
    busy: false,
    settings: { mode: 'rules', provider: 'hive' },
  };

  // ---------- data in ----------

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'zmc-hook') return;
    handleRecord(event.data.record);
  });
  // hook.js may have seen the first API calls before this listener existed.
  window.postMessage({ source: 'zmc-content', type: 'replay' }, location.origin);

  function parseJson(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function handleRecord(record) {
    const kind = record && ZMC.apiKind(record.method, record.url);
    if (!kind) return;
    if (kind.type === 'stream') return handleStream(kind, record);
    const data = parseJson(record.body);
    if (!data) return;
    if (kind.type === 'room') {
      const plot = ZMC.toPlot(data);
      if (!plot.id || kind.roomId !== roomIdFromUrl()) return;
      setPlot(plot, kind.roomId);
      send({ type: 'plot', plot, roomId: kind.roomId });
    } else if (kind.type === 'persona') {
      if (kind.roomId !== roomIdFromUrl()) return;
      state.userName = data.name || '';
      render();
    } else if (kind.type === 'messages') {
      if (kind.roomId !== roomIdFromUrl()) return;
      for (const message of data.messages || []) state.history.set(message.id, message);
      render();
    }
  }

  function handleStream(kind, record) {
    const message = ZMC.completedMessage(record.body);
    if (!message) return;
    state.history.set(message.id, message);
    const request = parseJson(record.requestBody) || {};
    extract([{ reply: ZMC.toReply(message), userText: request.text || '' }], null);
  }

  function setPlot(plot, roomId) {
    const changed = !state.plot || state.plot.id !== plot.id;
    state.plot = plot;
    state.roomId = roomId;
    if (changed) {
      state.selected = null;
      loadEntry();
    }
    render();
  }

  async function loadEntry() {
    const key = `codex:${state.plot.id}`;
    const stored = (await chrome.storage.local.get(key))[key];
    state.entry = stored ? ZMC.upgradeEntry(stored) : null;
    render();
  }

  // After a reload the panel can draw the stored codex before the room API answers.
  async function restoreFromStorage(roomId) {
    const roomKey = `room:${roomId}`;
    const plotId = (await chrome.storage.local.get(roomKey))[roomKey];
    if (!plotId || state.plot || roomId !== roomIdFromUrl()) return;
    const key = `codex:${plotId}`;
    const entry = (await chrome.storage.local.get(key))[key];
    if (!entry || state.plot) return;
    const characters = Object.values(entry.characters).map((c) => ({ name: c.name, imageUrl: c.imageUrl || '' }));
    state.plot = { id: plotId, name: entry.plotName, imageUrl: '', characters };
    state.roomId = roomId;
    state.entry = ZMC.upgradeEntry(entry);
    render();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) state.settings = { ...state.settings, ...changes.settings.newValue };
    const key = state.plot && `codex:${state.plot.id}`;
    if (key && changes[key]) state.entry = changes[key].newValue ? ZMC.upgradeEntry(changes[key].newValue) : null;
    if (changes.settings || (key && changes[key])) render();
  });
  chrome.storage.local.get('settings').then(({ settings }) => {
    state.settings = { ...state.settings, ...settings };
    render();
  });

  // ---------- actions ----------

  // ---------- actions ----------

  function send(message) {
    return chrome.runtime.sendMessage(message).catch((err) => ({ error: err.message }));
  }

  async function extract(turns, doneLabel) {
    if (!state.plot) await restoreFromStorage(state.roomId || roomIdFromUrl());
    if (!state.plot) {
      state.status = '방 정보를 아직 받지 못해 이번 답변을 건너뛰었습니다. 새로고침 후 다시 시도해 주세요.';
      return render();
    }
    state.busy = true;
    render();
    const result = await send({ type: 'extract', plot: state.plot, roomId: state.roomId, userName: state.userName, turns });
    state.busy = false;
    if (result.error && !result.processed) {
      state.status = `추출 실패: ${result.error}`;
    } else {
      for (const u of result.unlocked) state.fresh.add(`${u.character}:${u.category}`);
      const pagesText = (u) => `${u.character} · ${categoryLabel(u.category)}`;
      // A backfill can open many pages at once; one toast is enough then.
      if (result.unlocked.length > 2) toast('새 기억 해금', `${pagesText(result.unlocked[0])} 외 ${result.unlocked.length - 1}칸`);
      else for (const u of result.unlocked) toast('새 기억 해금', pagesText(u));
      for (const t of result.threads) toast('새 떡밥', `${t.character} · ${t.title}`, 'thread');
      for (const t of result.resolved) toast('떡밥 해소', `${t.character} · ${t.title}`, 'resolved');
      const last = [...result.unlocked, ...result.resolved].pop();
      if (last) state.selected = last.character;
      const found = `기억 ${result.added.length}개, 관계 ${result.relations.length}개, 떡밥 ${result.threads.length}개`;
      state.status = doneLabel ? `${doneLabel}: 답변 ${result.processed}개에서 ${found}를 찾았습니다.` : `마지막 답변에서 ${found}를 찾았습니다.`;
      if (result.error) state.status += ` ${result.error}`;
      setTimeout(() => {
        state.fresh.clear();
      }, 1500);
    }
    render();
  }

  function backfill() {
    const turns = ZMC.historyTurns([...state.history.values()]).filter((t) => !seen(t.reply.id));
    if (!turns.length) return;
    state.status = `지난 대화 ${turns.length}개를 살펴보는 중입니다.`;
    extract(turns, '지난 대화');
  }

  // Puts a question into the chat box. The player edits and sends it; nothing is sent here.
  async function fill(text) {
    const result = await send({ type: 'ask', text });
    state.status = result.filled ? '입력창에 질문을 넣었습니다. 다듬어서 보내 보세요.' : `입력창을 찾지 못했습니다. 이렇게 물어보세요: ${text}`;
    render();
  }

  // ---------- panel ----------

  let view = null;
  let toastBox = null;

  function mount() {
    const host = document.createElement('div');
    host.id = 'zeta-memory-codex';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('content/panel.css')}">
      <div class="view"></div><div class="toasts" role="status"></div>`;
    view = shadow.querySelector('.view');
    toastBox = shadow.querySelector('.toasts');
    shadow.addEventListener('click', onClick);
    shadow.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role="button"][data-action]')) {
        event.preventDefault();
        onClick(event);
      }
    });
    document.documentElement.appendChild(host);
    render();
  }

  function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, name, key, tab, node, text } = button.dataset;
    if (action === 'collapse') state.collapsed = true;
    else if (action === 'expand') state.collapsed = false;
    else if (action === 'select') {
      state.selected = name;
      state.node = null;
    } else if (action === 'tab') state.tab = tab;
    else if (action === 'node') state.node = state.node === node ? null : node;
    else if (action === 'options') send({ type: 'openOptions' });
    else if (action === 'backfill') return backfill();
    else if (action === 'fill') return fill(text);
    else if (action === 'quote') state.openQuotes.has(key) ? state.openQuotes.delete(key) : state.openQuotes.add(key);
    render();
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  }

  function seen(messageId) {
    return Boolean(state.entry && state.entry.seen.includes(messageId));
  }

  function categoryLabel(id) {
    return ZMC.CATEGORIES.find((c) => c.id === id).label;
  }

  // The stored graph, or an empty one before the first extraction.
  function graphEntry() {
    return state.entry ? ZMC.upgradeEntry(state.entry) : ZMC.emptyEntry(state.plot.id, state.plot.name);
  }

  // Characters of the current plot, minus the player's persona, with their stored pages.
  function characters() {
    const stored = (state.entry && state.entry.characters) || {};
    const names = [...state.plot.characters.map((c) => c.name), ...Object.keys(stored)];
    const unique = [...new Set(names)].filter((n) => n && n !== state.userName);
    return unique.map((name) => {
      const meta = state.plot.characters.find((c) => c.name === name) || {};
      const data = stored[name] || { fragments: [] };
      return { name, imageUrl: meta.imageUrl || data.imageUrl || '', fragments: data.fragments || [] };
    });
  }

  function pages(c) {
    return ZMC.unlockedCategories(c, graphEntry().relations);
  }

  // Stored suggestions come from the last extraction; before that, templates fill in.
  function suggestions() {
    const entry = graphEntry();
    if (entry.suggestions.length) return entry.suggestions;
    return ZMC.pickSuggestions(entry, characters().map((c) => c.name), state.userName, []);
  }

  const fillButton = (text, label = '물어보기') => `<button class="ask" data-action="fill" data-text="${esc(text)}">${esc(label)}</button>`;

  function render() {
    if (!view) return;
    if (!roomIdFromUrl()) {
      view.innerHTML = '';
      return;
    }
    toastBox.classList.toggle('below', state.collapsed);
    view.innerHTML = state.collapsed
      ? `<button class="launcher" data-action="expand">기억 도감 ${esc(totalLabel())}</button>`
      : `<aside class="panel" aria-label="캐릭터 기억 도감">${panelHtml()}</aside>`;
  }

  function totalLabel() {
    if (!state.plot) return '';
    const list = characters();
    const unlocked = list.reduce((sum, c) => sum + pages(c).length, 0);
    return `${unlocked}/${list.length * ZMC.CATEGORIES.length}`;
  }

  function panelHtml() {
    const tools = `<div class="tools"><button data-action="options">설정</button><button data-action="collapse" aria-label="도감 접기">접기</button></div>`;
    if (!state.plot) {
      return `<header><div class="title"><strong>기억 도감</strong><span>방 정보를 불러오는 중</span></div>${tools}</header>
        <div class="body"><p class="empty">대화방을 열면 캐릭터 도감이 나타납니다.</p></div>`;
    }
    const list = characters();
    if (!list.some((c) => c.name === state.selected)) state.selected = list.length ? list[0].name : null;
    const current = list.find((c) => c.name === state.selected);
    const pending = ZMC.historyTurns([...state.history.values()]).filter((t) => !seen(t.reply.id)).length;
    const llm = state.settings.mode === 'llm' && state.settings.apiKey;
    const mode = llm ? `LLM 분석 (${PROVIDER_LABELS[state.settings.provider] || state.settings.provider})` : '규칙 기반 분석';
    return `<header><div class="title"><strong>기억 도감</strong><span>${esc(state.plot.name)}</span></div>${tools}</header>
      <div class="body">
        ${suggestionsHtml()}
        <nav class="tabs" aria-label="캐릭터">${list.map(characterTabHtml).join('')}</nav>
        ${current ? characterHtml(current) : '<p class="empty">아직 등장한 캐릭터가 없습니다.</p>'}
      </div>
      <footer>
        <button class="backfill" data-action="backfill" ${pending && !state.busy ? '' : 'disabled'}>
          ${state.busy ? '대화를 분석하는 중' : pending ? `지난 대화에서 찾기 (${pending})` : '지난 대화를 모두 확인했습니다'}
        </button>
        <p class="status">${esc(mode)}${state.status ? ` · ${esc(state.status)}` : ''}</p>
      </footer>`;
  }

  function suggestionsHtml() {
    const list = suggestions();
    if (!list.length) return '';
    const items = list
      .map(
        (s) => `<li><button class="suggestion ${esc(s.kind)}" data-action="fill" data-text="${esc(s.text)}">
          <span class="kind">${esc(s.kindLabel)}</span><span class="q">${esc(s.text)}</span><span class="why">${esc(s.reason)}</span></button></li>`,
      )
      .join('');
    return `<section class="suggest" aria-label="추천 질문"><h2>다음에 물어볼 만한 것</h2><ol>${items}</ol>
      <p class="note">누르면 입력창에 채워집니다. 보내기 전에 다듬어 보세요.</p></section>`;
  }

  function characterTabHtml(c) {
    const avatar = c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="">` : '<span class="avatar"></span>';
    return `<button class="tab" aria-pressed="${c.name === state.selected}" data-action="select" data-name="${esc(c.name)}">
      ${avatar}<span>${esc(c.name)}</span><span class="count">${pages(c).length}/${ZMC.CATEGORIES.length}</span></button>`;
  }

  function characterHtml(c) {
    const open = graphEntry().threads.filter((t) => t.character === c.name && t.status === 'open').length;
    const tabs = [
      ['graph', '그래프'],
      ['codex', '도감'],
      ['threads', open ? `떡밥 ${open}` : '떡밥'],
    ]
      .map(([id, label]) => `<button role="tab" aria-selected="${state.tab === id}" data-action="tab" data-tab="${id}">${esc(label)}</button>`)
      .join('');
    const body = state.tab === 'codex' ? cardsHtml(c) : state.tab === 'threads' ? threadsHtml(c) : graphHtml(c);
    return `${roadmapHtml(c)}<div class="views" role="tablist">${tabs}</div><div role="tabpanel">${body}</div>`;
  }

  function roadmapHtml(c) {
    const count = pages(c).length;
    const stage = ZMC.stageOf(count);
    const next = ZMC.nextStage(count);
    const steps = ZMC.STAGES.map((s) => {
      const cls = s === stage ? 'current' : s.min <= count ? 'reached' : '';
      return `<li class="${cls}">${esc(s.name)}</li>`;
    }).join('');
    const percent = Math.round((count / ZMC.CATEGORIES.length) * 100);
    const nextText = next ? `'${next.name}'까지 ${next.min - count}칸 남았습니다.` : '모든 칸을 채웠습니다.';
    return `<section class="roadmap" aria-label="관계 로드맵">
      <ol aria-hidden="true">${steps}</ol>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${ZMC.CATEGORIES.length}" aria-valuenow="${count}"><div style="width:${percent}%"></div></div>
      <p class="next">${esc(c.name)} · ${esc(stage.name)} · ${esc(nextText)}</p>
    </section>`;
  }

  // ---------- graph tab ----------

  const RADIUS = { center: 26, category: 17, person: 18, player: 18, thread: 15 };

  function shortLabel(text, max) {
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  function graphHtml(c) {
    const graph = ZMC.buildGraph(graphEntry(), c.name, state.userName);
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const edges = graph.edges
      .map((e) => {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        const line = `<line class="edge ${e.kind}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
        if (!e.label) return line;
        // Labels on edges from the centre sit past the inner ring so they do not cover page nodes.
        const t = a.kind === 'center' ? 0.62 : 0.5;
        const x = Math.round(a.x + (b.x - a.x) * t);
        const y = Math.round(a.y + (b.y - a.y) * t);
        return `${line}<text class="edge-label" x="${x}" y="${y + 3}">${esc(shortLabel(e.label, 8))}</text>`;
      })
      .join('');
    const nodes = graph.nodes.map((n) => nodeSvg(n, c, graph.view)).join('');
    const { width, height } = graph.view;
    return `<figure class="graph">
      <svg viewBox="0 0 ${width} ${height}" role="group" aria-label="${esc(c.name)} 지식 그래프">${edges}${nodes}</svg>
      <figcaption class="legend"><span class="k open">열린 칸</span><span class="k locked">잠긴 칸</span><span class="k thread">떡밥</span><span class="k resolved">해소</span></figcaption>
    </figure>
    <div class="detail">${nodeDetailHtml(c)}</div>`;
  }

  // Page labels sit under their node; outer labels point away from the centre so they
  // stay clear of the edges and their labels.
  function labelSvg(n, r, view) {
    const max = n.kind === 'thread' ? 7 : 8;
    const text = esc(shortLabel(n.label, max));
    if (n.kind === 'category') return `<text class="label" x="${n.x}" y="${n.y + r + 11}">${text}</text>`;
    const dx = n.x - view.cx;
    const dy = n.y - view.cy;
    const len = Math.hypot(dx, dy) || 1;
    const [ux, uy] = [dx / len, dy / len];
    const x = Math.round(n.x + ux * (r + 4));
    const y = Math.round(n.y + uy * (r + 4) + (uy > 0.5 ? 9 : uy < -0.5 ? -2 : 3));
    const anchor = ux > 0.5 ? 'start' : ux < -0.5 ? 'end' : 'middle';
    return `<text class="label" x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
  }

  function nodeSvg(n, c, view) {
    const r = RADIUS[n.kind];
    const state_ = n.kind === 'category' ? (n.open ? 'open' : 'locked') : n.kind === 'thread' ? n.status : '';
    const selected = state.node === n.id ? ' selected' : '';
    const fresh = n.kind === 'category' && state.fresh.has(`${c.name}:${n.id.slice(4)}`) ? ' fresh' : '';
    const inner = n.kind === 'center' ? shortLabel(n.label, 4) : n.kind === 'category' ? (n.count ? String(n.count) : '') : n.kind === 'thread' ? '?' : '';
    const below = n.kind === 'center' ? '' : labelSvg(n, r, view);
    return `<g class="node ${n.kind} ${state_}${selected}${fresh}" data-action="node" data-node="${esc(n.id)}" role="button" tabindex="0" aria-label="${esc(n.label)}">
      <circle cx="${n.x}" cy="${n.y}" r="${r}"/>
      <text class="inner" x="${n.x}" y="${n.y + 4}">${esc(inner)}</text>${below}</g>`;
  }

  function quoteHtml(text, speaker) {
    const by = speaker ? `<cite>${esc(speaker)}의 말</cite>` : '';
    return `<blockquote>${esc(text)}${by}</blockquote>`;
  }

  function relationsOf(entry, a, b) {
    return entry.relations.filter((r) => (r.from === a && (!b || r.to === b)) || (r.to === a && (!b || r.from === b)));
  }

  function relationLine(r) {
    return `<li><p class="fact">${esc(r.from)} → ${esc(r.to)}: ${esc(r.label)}</p>${quoteHtml(r.evidence)}</li>`;
  }

  // What a clicked node knows, with the original lines it came from.
  function nodeDetailHtml(c) {
    const entry = graphEntry();
    const id = state.node || '';
    if (id.startsWith('cat:')) {
      const category = ZMC.CATEGORIES.find((x) => x.id === id.slice(4));
      const facts = c.fragments.filter((f) => f.category === category.id);
      const relations = category.id === 'bond' ? relationsOf(entry, c.name) : [];
      if (!facts.length && !relations.length) {
        return `<h3>${esc(category.label)} · 잠김</h3><p class="hint">${esc(category.hint)}</p>${fillButton(category.ask(c.name))}`;
      }
      const items = facts.map((f) => `<li><p class="fact">${esc(f.fact)}</p>${quoteHtml(f.evidence, f.speaker)}</li>`).join('') + relations.map(relationLine).join('');
      return `<h3>${esc(category.label)}</h3><ul class="frags">${items}</ul>`;
    }
    if (id.startsWith('person:')) {
      const other = id.slice(7);
      const relations = relationsOf(entry, c.name, other);
      if (!relations.length) {
        const question = `${c.name}, ${other === state.userName ? '나는' : ZMC.josa(other, '는', '은')} 너한테 어떤 존재야?`;
        return `<h3>${esc(c.name)} – ${esc(other)}</h3><p class="hint">아직 드러난 관계가 없습니다.</p>${fillButton(question)}`;
      }
      return `<h3>${esc(c.name)} – ${esc(other)}</h3><ul class="frags">${relations.map(relationLine).join('')}</ul>`;
    }
    if (id.startsWith('thread:')) {
      const thread = entry.threads.find((t) => t.id === id.slice(7));
      return thread ? threadHtml(thread) : '';
    }
    return '<p class="hint">노드를 누르면 근거가 된 원문을 볼 수 있습니다.</p>';
  }

  // ---------- codex tab ----------

  function cardsHtml(c) {
    const relations = relationsOf(graphEntry(), c.name);
    return `<ul class="cards">${ZMC.CATEGORIES.map((cat) => {
      const fragments = c.fragments.filter((f) => f.category === cat.id);
      const links = cat.id === 'bond' ? relations : [];
      if (!fragments.length && !links.length) {
        return `<li class="card locked"><div class="card-head">${LOCK_ICON}<span>${esc(cat.label)}</span></div>
          <p class="hint">${esc(cat.hint)}</p>${fillButton(cat.ask(c.name))}</li>`;
      }
      const fresh = state.fresh.has(`${c.name}:${cat.id}`) ? ' fresh' : '';
      const items = fragments
        .map((f) => {
          const key = `${c.name}:${f.messageId}:${f.evidence}`;
          if (f.fact === f.evidence) return `<li>${quoteHtml(f.evidence, f.speaker)}</li>`;
          const open = state.openQuotes.has(key);
          return `<li><p class="fact">${esc(f.fact)}</p>
            <button class="quote-toggle" data-action="quote" data-key="${esc(key)}" aria-expanded="${open}">${open ? '원문 닫기' : '원문 보기'}</button>
            ${open ? quoteHtml(f.evidence, f.speaker) : ''}</li>`;
        })
        .join('');
      return `<li class="card open${fresh}"><div class="card-head"><span>${esc(cat.label)}</span></div><ul class="frags">${items}${links.map(relationLine).join('')}</ul></li>`;
    }).join('')}</ul>`;
  }

  // ---------- threads tab ----------

  // A thread reads as foreshadow (the line that raised it), trigger (what may unlock it,
  // a guess) and payoff (the fact that resolved it).
  function threadHtml(t) {
    const status = t.status === 'open' ? '<span class="badge open">열림</span>' : '<span class="badge resolved">해소</span>';
    const trigger = t.trigger ? `<p class="trigger">풀릴 조건(추정): ${esc(t.trigger)}</p>` : '';
    const payoff = t.payoff
      ? `<p class="fact">풀린 내용: ${esc(t.payoff.fact)}</p>${quoteHtml(t.payoff.evidence, t.payoff.speaker)}`
      : fillButton(ZMC.threadQuestion(t), '이어서 묻기');
    return `<h3>${status}${esc(t.title)}</h3>${quoteHtml(t.foreshadow)}${trigger}${payoff}`;
  }

  function threadsHtml(c) {
    const threads = graphEntry()
      .threads.filter((t) => t.character === c.name)
      .sort((a, b) => (a.status === b.status ? b.at - a.at : a.status === 'open' ? -1 : 1));
    if (!threads.length) return `<p class="empty">${esc(ZMC.josa(c.name, '는', '은'))} 아직 숨긴 이야기를 꺼내지 않았습니다. "나중에 말해줄게", "비밀이야" 같은 말이 나오면 여기에 남습니다.</p>`;
    return `<ul class="threads">${threads.map((t) => `<li class="thread-item ${t.status}">${threadHtml(t)}</li>`).join('')}</ul>`;
  }

  function toast(title, text, kind) {
    if (!toastBox) return;
    const el = document.createElement('div');
    el.className = `toast${kind ? ` ${kind}` : ''}`;
    el.innerHTML = `<strong>${esc(title)}</strong>${esc(text)}`;
    toastBox.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  // ---------- routing (Zeta is a single-page app) ----------

  function roomIdFromUrl() {
    const match = location.pathname.match(/\/rooms\/([^/]+)/);
    return match ? match[1] : null;
  }

  let lastRoomId = state.roomId;
  function checkRoute() {
    const roomId = roomIdFromUrl();
    if (roomId === lastRoomId) return;
    lastRoomId = roomId;
    state.plot = null;
    state.entry = null;
    state.roomId = roomId;
    state.history.clear();
    state.status = '';
    if (roomId) restoreFromStorage(roomId);
    render();
  }

  if (state.roomId) restoreFromStorage(state.roomId);

  function start() {
    mount();
    setInterval(checkRoute, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
