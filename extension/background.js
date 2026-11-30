// Service worker: the only place that analyses replies and writes chrome.storage, and the
// one that opens the side panel. Content scripts talk to it with chrome.runtime messages.
importScripts(
  'shared/codexRules.js',
  'shared/zetaApi.js',
  'shared/evidenceCheck.js',
  'shared/characterNames.js',
  'shared/knowledgeGraph.js',
  'shared/questionSuggestions.js',
  'shared/ruleAnalyzer.js',
  'shared/llmProviders.js',
  'shared/llmAnalyzer.js',
  'background/graphStorage.js',
  'background/replyAnalysis.js',
);

const { replyAnalysis } = globalThis.ZetaCodex;

// Storage updates are read-modify-write, so two replies analysed at the same time would
// overwrite each other. Requests therefore run one at a time.
let lastQueuedTask = Promise.resolve();
function runOneAtATime(task) {
  const run = lastQueuedTask.then(task, task);
  lastQueuedTask = run.catch(() => {});
  return run;
}

// The chat input lives in the frame.pingpong.ai iframe, which the zeta-ai.io page cannot
// reach. A tab message goes to every frame of the tab, where chatInputFiller.js answers.
async function forwardQuestionToChatFrame({ text }, sender) {
  try {
    const answer = await chrome.tabs.sendMessage(sender.tab.id, { type: 'fillChatInput', text });
    return { filled: Boolean(answer && answer.filled) };
  } catch {
    return { filled: false };
  }
}

const messageHandlers = {
  analyzeTurns: (message) => runOneAtATime(() => replyAnalysis.analyzeTurns(message)),
  rememberPlot: (message) => runOneAtATime(() => replyAnalysis.rememberRoomPlot(message)),
  putQuestionInChatBox: forwardQuestionToChatFrame,
  // Called from the badge click; Chrome only opens the panel while that click's user gesture
  // lasts, so nothing may be awaited before open().
  openSidePanel: (message, sender) => chrome.sidePanel.open({ tabId: sender.tab.id }).then(() => ({ opened: true })),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = message && messageHandlers[message.type];
  if (!handler) return false;
  handler(message, sender).then(sendResponse, (error) => sendResponse({ error: String((error && error.message) || error) }));
  return true; // keeps sendResponse valid until the async handler finishes
});

// The toolbar icon opens the side panel as well; settings are a button inside it.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
