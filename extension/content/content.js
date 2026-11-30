// Isolated-world content script on zeta-ai.io (top frame).
// Receives API responses from hook.js, asks the service worker to extract memories,
// and draws the codex panel from chrome.storage.
(() => {
  'use strict';
  if (window.top !== window) return;

  const ZMC = globalThis.ZMC;
  const LOCK_ICON =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 1 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5zm1.5 0h3V5a1.5 1.5 0 1 0-3 0v2z"/></svg>';

  const PROVIDER_LABELS = { gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic' };

  const state = {
    roomId: roomIdFromUrl(),
    plot: null, // { id, name, imageUrl, characters: [{ name, imageUrl }] }
    userName: '',
    entry: null, // stored codex for the plot
    history: new Map(), // messageId -> Zeta message, from the messages API
    selected: null, // character name shown in the panel
    collapsed: window.innerWidth < 1100,
    openQuotes: new Set(),
    fresh: new Set(), // "name:category" pages unlocked a moment ago (for the highlight)
    status: '',
    busy: false,
    settings: { mode: 'rules', provider: 'gemini' },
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
      if (kind.roomId === roomIdFromUrl()) state.userName = data.name || '';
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
    state.entry = (await chrome.storage.local.get(key))[key] || null;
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
    state.entry = entry;
    render();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) state.settings = { ...state.settings, ...changes.settings.newValue };
    const key = state.plot && `codex:${state.plot.id}`;
    if (key && changes[key]) state.entry = changes[key].newValue || null;
    if (changes.settings || (key && changes[key])) render();
  });
  chrome.storage.local.get('settings').then(({ settings }) => {
    state.settings = { ...state.settings, ...settings };
    render();
  });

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
      for (const u of result.unlocked) {
        state.fresh.add(`${u.character}:${u.category}`);
        toast(u);
      }
      if (result.unlocked.length) state.selected = result.unlocked[result.unlocked.length - 1].character;
      const found = `${result.added.length}개 기억 조각`;
      state.status = doneLabel ? `${doneLabel}: 답변 ${result.processed}개에서 ${found}을 찾았습니다.` : `마지막 답변에서 ${found}을 찾았습니다.`;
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

  async function ask(category) {
    const name = state.selected;
    const text = ZMC.CATEGORIES.find((c) => c.id === category).ask(name);
    const result = await send({ type: 'ask', text });
    state.status = result.filled ? `입력창에 질문을 넣었습니다. 다듬어서 보내 보세요.` : `입력창을 찾지 못했습니다. 이렇게 물어보세요: ${text}`;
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
    document.documentElement.appendChild(host);
    render();
  }

  function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, name, category, key } = button.dataset;
    if (action === 'collapse') state.collapsed = true;
    else if (action === 'expand') state.collapsed = false;
    else if (action === 'select') state.selected = name;
    else if (action === 'options') send({ type: 'openOptions' });
    else if (action === 'backfill') return backfill();
    else if (action === 'ask') return ask(category);
    else if (action === 'quote') state.openQuotes.has(key) ? state.openQuotes.delete(key) : state.openQuotes.add(key);
    render();
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  }

  function seen(messageId) {
    return Boolean(state.entry && state.entry.seen.includes(messageId));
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
    const unlocked = list.reduce((sum, c) => sum + ZMC.unlockedCategories(c).length, 0);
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
    const mode = state.settings.mode === 'llm' && state.settings.apiKey ? `LLM 추출 (${PROVIDER_LABELS[state.settings.provider] || state.settings.provider})` : '규칙 기반 추출';
    return `<header><div class="title"><strong>기억 도감</strong><span>${esc(state.plot.name)}</span></div>${tools}</header>
      <div class="body">
        <nav class="tabs" role="tablist">${list.map(tabHtml).join('')}</nav>
        ${current ? roadmapHtml(current) + cardsHtml(current) : '<p class="empty">아직 등장한 캐릭터가 없습니다.</p>'}
      </div>
      <footer>
        <button class="backfill" data-action="backfill" ${pending && !state.busy ? '' : 'disabled'}>
          ${state.busy ? '기억을 찾는 중' : pending ? `지난 대화에서 찾기 (${pending})` : '지난 대화를 모두 확인했습니다'}
        </button>
        <p class="status">${esc(mode)}${state.status ? ` · ${esc(state.status)}` : ''}</p>
      </footer>`;
  }

  function tabHtml(c) {
    const avatar = c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="">` : '<span class="avatar"></span>';
    const count = ZMC.unlockedCategories(c).length;
    return `<button class="tab" role="tab" aria-selected="${c.name === state.selected}" data-action="select" data-name="${esc(c.name)}">
      ${avatar}<span>${esc(c.name)}</span><span class="count">${count}/${ZMC.CATEGORIES.length}</span></button>`;
  }

  function roadmapHtml(c) {
    const count = ZMC.unlockedCategories(c).length;
    const stage = ZMC.stageOf(count);
    const next = ZMC.nextStage(count);
    const steps = ZMC.STAGES.map((s) => {
      const cls = s === stage ? 'current' : s.min <= count ? 'reached' : '';
      return `<li class="${cls}">${esc(s.name)}</li>`;
    }).join('');
    const percent = Math.round((count / ZMC.CATEGORIES.length) * 100);
    const nextText = next ? `'${next.name}'까지 ${next.min - count}칸 남았습니다.` : '모든 칸을 채웠습니다.';
    return `<section class="roadmap" aria-label="관계 로드맵">
      <ol>${steps}</ol>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${ZMC.CATEGORIES.length}" aria-valuenow="${count}"><div style="width:${percent}%"></div></div>
      <p class="next">${esc(c.name)} · ${esc(stage.name)} · ${esc(nextText)}</p>
    </section>`;
  }

  function cardsHtml(c) {
    return `<ul class="cards">${ZMC.CATEGORIES.map((cat) => {
      const fragments = c.fragments.filter((f) => f.category === cat.id);
      if (!fragments.length) {
        return `<li class="card locked"><div class="card-head">${LOCK_ICON}<span>${esc(cat.label)}</span></div>
          <p class="hint">${esc(cat.hint)}</p>
          <button class="ask" data-action="ask" data-category="${cat.id}">물어보기</button></li>`;
      }
      const fresh = state.fresh.has(`${c.name}:${cat.id}`) ? ' fresh' : '';
      const items = fragments
        .map((f) => {
          const key = `${c.name}:${f.messageId}:${f.evidence}`;
          if (f.fact === f.evidence) return `<li><blockquote>${esc(f.evidence)}</blockquote></li>`;
          const open = state.openQuotes.has(key);
          return `<li><p class="fact">${esc(f.fact)}</p>
            <button class="quote-toggle" data-action="quote" data-key="${esc(key)}" aria-expanded="${open}">${open ? '원문 닫기' : '원문 보기'}</button>
            ${open ? `<blockquote>${esc(f.evidence)}</blockquote>` : ''}</li>`;
        })
        .join('');
      return `<li class="card open${fresh}"><div class="card-head"><span>${esc(cat.label)}</span></div><ul class="frags">${items}</ul></li>`;
    }).join('')}</ul>`;
  }

  function toast(unlock) {
    if (!toastBox) return;
    const label = ZMC.CATEGORIES.find((c) => c.id === unlock.category).label;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<strong>새 기억 해금</strong>${esc(unlock.character)} · ${esc(label)}`;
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
