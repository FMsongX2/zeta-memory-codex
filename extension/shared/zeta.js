// Knows the shape of Zeta's web API (api.zeta-ai.io) as seen by the page's fetch calls.
// Loaded as a classic script (content script) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  // Which API call a fetch record is. Unknown calls return null and are ignored.
  function apiKind(method, url) {
    let path;
    try {
      path = new URL(url).pathname;
    } catch {
      return null;
    }
    const m = String(method || 'GET').toUpperCase();
    let match;
    if (m === 'GET' && (match = path.match(/^\/v1\/rooms\/([^/]+)$/))) return { type: 'room', roomId: match[1] };
    if (m === 'GET' && (match = path.match(/^\/v1\/rooms\/([^/]+)\/messages$/))) return { type: 'messages', roomId: match[1] };
    if (m === 'POST' && (match = path.match(/^\/v1\/rooms\/([^/]+)\/messages\/stream$/))) return { type: 'stream', roomId: match[1] };
    if (m === 'GET' && (match = path.match(/^\/v1\/plots\/([^/]+)\/rooms\/([^/]+)\/user-personas\/selected$/))) {
      return { type: 'persona', plotId: match[1], roomId: match[2] };
    }
    return null;
  }

  // The chat reply arrives as text/event-stream. Every IN_PROGRESS event repeats the
  // text so far; only the final CHAT_COMPLETE event carries the finished message.
  function parseSse(body) {
    const events = [];
    for (const block of String(body || '').split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      try {
        events.push(JSON.parse(data));
      } catch {
        // keep-alive comments or a cut-off last chunk
      }
    }
    return events;
  }

  function completedMessage(body) {
    const done = parseSse(body).filter((e) => e && e.event === 'CHAT_COMPLETE' && e.replyMessage);
    return done.length ? done[done.length - 1].replyMessage : null;
  }

  // Zeta message -> the reply shape the codex rules use.
  function toReply(message) {
    return {
      id: message.id,
      roomId: message.roomId,
      contents: (message.contents || [])
        .filter((c) => c && c.type === 'TEXT' && c.text)
        .map((c) => ({ speaker: c.speakerName || '', position: c.position || '', text: c.text })),
    };
  }

  function toPlot(room) {
    const plot = (room && room.plot) || {};
    return {
      id: plot.id,
      name: plot.name || '',
      imageUrl: plot.imageUrl || '',
      characters: (plot.characters || []).map((c) => ({ name: c.name, imageUrl: c.imageUrl || '' })),
    };
  }

  function messageText(message) {
    return (message.contents || []).map((c) => c.text || '').join('\n');
  }

  // Past messages -> bot turns with the player's line that prompted them, oldest first.
  function historyTurns(messages) {
    const time = (m) => (typeof m.messageTime === 'number' ? m.messageTime : Date.parse(m.messageTime) || 0);
    const sorted = [...messages].sort((a, b) => time(a) - time(b));
    const turns = [];
    let userText = '';
    for (const message of sorted) {
      const type = message.sender && message.sender.type;
      if (type === 'USER') userText = messageText(message);
      if (type !== 'BOT' || message.isIntro) continue;
      turns.push({ reply: toReply(message), userText });
      userText = '';
    }
    return turns;
  }

  const api = { apiKind, parseSse, completedMessage, toReply, toPlot, historyTurns };
  root.ZMC = Object.assign(root.ZMC || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
