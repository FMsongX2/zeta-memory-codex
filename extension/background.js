// Service worker: runs extraction, verifies candidates and owns chrome.storage writes.
// Storage keys:
//   codex:{plotId}  -> { plotId, plotName, characters: { name: { name, imageUrl, fragments } },
//                        relations, threads, suggestions, seen }
//   room:{roomId}   -> plotId (lets the panel show the codex right after a reload)
//   settings        -> { mode: 'rules' | 'llm', provider, apiKey, model, baseUrl }
importScripts('shared/codex.js', 'shared/extract.js', 'shared/graph.js');

const DEFAULT_SETTINGS = { mode: 'rules', provider: 'hive', apiKey: '', model: '', baseUrl: '' };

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
  const entry = ZMC.upgradeEntry(stored || ZMC.emptyEntry(plot.id, plot.name));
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

// A custom base URL is reachable only after the player granted that origin on the options page.
async function checkCustomPermission(settings) {
  if (settings.provider !== 'custom') return;
  const origin = new URL(ZMC.customUrl(settings.baseUrl)).origin;
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) {
    throw new Error(`${origin} 접근 권한이 없습니다. 설정에서 다시 저장해 주세요`);
  }
}

// turns: [{ reply, userText }] in conversation order. Already processed replies are skipped.
async function extractTurns({ plot, roomId, userName, turns }) {
  const settings = await getSettings();
  const useLlm = settings.mode === 'llm' && Boolean(settings.apiKey);
  const entry = await loadEntry(plot);
  const result = { mode: useLlm ? 'llm' : 'rules', processed: 0, added: [], unlocked: [], relations: [], threads: [], resolved: [], rejected: [], error: '' };
  const knownNames = (plot.characters || []).map((c) => c.name).filter((n) => n !== userName);
  let modelSuggestions = [];
  let asked = [];
  let names = knownNames;

  for (const turn of turns) {
    if (ZMC.markSeen(entry, turn.reply.id)) continue;
    result.processed += 1;
    names = ZMC.replyCharacters(turn.reply, knownNames, userName);
    let found;
    if (useLlm) {
      try {
        await checkCustomPermission(settings);
        found = await ZMC.llmAnalysis(settings, { reply: turn.reply, characterNames: names, userName, userText: turn.userText, entry });
      } catch (err) {
        result.error = `${err.message} (이번 답변은 규칙 기반으로 처리)`;
        found = ZMC.ruleAnalysis(turn.reply, names, entry);
      }
    } else {
      found = ZMC.ruleAnalysis(turn.reply, names, entry);
    }
    const meta = { roomId: turn.reply.roomId || roomId, messageId: turn.reply.id, at: Date.now() };
    const changes = ZMC.applyTurn(entry, turn.reply, found, { names, userName, meta });
    for (const key of ['added', 'unlocked', 'relations', 'threads', 'resolved', 'rejected']) result[key].push(...changes[key]);
    modelSuggestions = found.suggestions;
    asked = [turn.userText];
  }

  if (result.processed) entry.suggestions = ZMC.pickSuggestions(entry, names, userName, modelSuggestions, asked);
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
