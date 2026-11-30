// Service worker: runs extraction, verifies fragments and owns chrome.storage writes.
// Storage keys:
//   codex:{plotId}  -> { plotId, plotName, characters: { name: { name, imageUrl, fragments } }, seen }
//   room:{roomId}   -> plotId (lets the panel show the codex right after a reload)
//   settings        -> { mode: 'rules' | 'llm', provider, apiKey, model }
importScripts('shared/codex.js', 'shared/extract.js');

const DEFAULT_SETTINGS = { mode: 'rules', provider: 'gemini', apiKey: '', model: '' };

// Storage updates are read-modify-write, so requests run one at a time.
let queue = Promise.resolve();
function serial(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...settings };
}

async function loadEntry(plot) {
  const key = `codex:${plot.id}`;
  const stored = (await chrome.storage.local.get(key))[key];
  const entry = stored || ZMC.emptyEntry(plot.id, plot.name);
  entry.plotName = plot.name || entry.plotName;
  for (const c of plot.characters || []) {
    const character = entry.characters[c.name] || (entry.characters[c.name] = { name: c.name, fragments: [] });
    if (c.imageUrl) character.imageUrl = c.imageUrl;
  }
  return entry;
}

async function saveEntry(entry, roomId) {
  const items = { [`codex:${entry.plotId}`]: entry };
  if (roomId) items[`room:${roomId}`] = entry.plotId;
  await chrome.storage.local.set(items);
}

async function llmExtract(settings, turn, names, entry) {
  const known = names.flatMap((n) => (entry.characters[n] ? entry.characters[n].fragments : []));
  const prompt = ZMC.buildPrompt({ reply: turn.reply, characterNames: names, userText: turn.userText, known });
  const request = ZMC.llmRequest(settings, prompt);
  const res = await fetch(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body) });
  if (!res.ok) throw new Error(`${ZMC.PROVIDERS[settings.provider].label} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ZMC.parseFragments(ZMC.llmResponseText(settings.provider, await res.json()));
}

// turns: [{ reply, userText }] in conversation order. Already processed replies are skipped.
async function extractTurns({ plot, roomId, userName, turns }) {
  const settings = await getSettings();
  const useLlm = settings.mode === 'llm' && Boolean(settings.apiKey);
  const entry = await loadEntry(plot);
  const result = { mode: useLlm ? 'llm' : 'rules', processed: 0, added: [], unlocked: [], rejected: [], error: '' };
  const knownNames = (plot.characters || []).map((c) => c.name);

  for (const turn of turns) {
    if (ZMC.markSeen(entry, turn.reply.id)) continue;
    result.processed += 1;
    const names = ZMC.replyCharacters(turn.reply, knownNames, userName);
    let candidates;
    if (useLlm) {
      try {
        candidates = await llmExtract(settings, turn, names, entry);
      } catch (err) {
        result.error = `${err.message} (이번 답변은 규칙 기반으로 처리)`;
        candidates = ZMC.ruleExtract(turn.reply, names, entry);
      }
    } else {
      candidates = ZMC.ruleExtract(turn.reply, names, entry);
    }
    const verified = [];
    for (const candidate of candidates) {
      const check = ZMC.verifyFragment(candidate, turn.reply, names);
      if (check.ok) verified.push(check.fragment);
      else result.rejected.push({ candidate, reason: check.reason });
    }
    const meta = { roomId: turn.reply.roomId || roomId, messageId: turn.reply.id, at: Date.now() };
    const merged = ZMC.mergeFragments(entry, verified, meta);
    result.added.push(...merged.added);
    result.unlocked.push(...merged.unlocked);
  }

  await saveEntry(entry, roomId);
  return result;
}

async function rememberPlot({ plot, roomId }) {
  const entry = await loadEntry(plot);
  await saveEntry(entry, roomId);
  return { plotId: entry.plotId };
}

// The chat input lives in the frame.pingpong.ai iframe; a tab message reaches its content script.
async function askInChat({ text }, sender) {
  try {
    const answer = await chrome.tabs.sendMessage(sender.tab.id, { type: 'zmc-fill', text });
    return { filled: Boolean(answer && answer.filled) };
  } catch {
    return { filled: false };
  }
}

const handlers = {
  extract: (msg) => serial(() => extractTurns(msg)),
  plot: (msg) => serial(() => rememberPlot(msg)),
  ask: askInChat,
  openOptions: () => chrome.runtime.openOptionsPage().then(() => ({ ok: true })),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return false;
  handler(msg, sender).then(sendResponse, (err) => sendResponse({ error: String((err && err.message) || err) }));
  return true;
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
