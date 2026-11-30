const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../extension/shared/suggestionNoticeRules.js');

const DEFAULT_SETTINGS = rules.readNoticeSettings({});

function analysedReply(replyId, finishedAt) {
  return rules.recordAnalysisFinished(rules.recordReplyFinished(rules.createNoticeState(), replyId, finishedAt), replyId);
}

test('the notice waits for the analysis and then for 8 idle seconds after the reply', () => {
  const finished = rules.recordReplyFinished(rules.createNoticeState(), 'r1', 1000);
  assert.equal(rules.millisecondsUntilNotice(finished, 1000, DEFAULT_SETTINGS), null, 'no suggestions before the analysis');
  const analysed = rules.recordAnalysisFinished(finished, 'r1');
  assert.equal(rules.millisecondsUntilNotice(analysed, 3000, DEFAULT_SETTINGS), 6000);
  assert.equal(rules.millisecondsUntilNotice(analysed, 9000, DEFAULT_SETTINGS), 0);
  assert.equal(rules.millisecondsUntilNotice(analysed, 20000, DEFAULT_SETTINGS), 0);
});

test('an analysis of an older reply does not unlock the notice of the newer one', () => {
  const state = rules.recordAnalysisFinished(rules.recordReplyFinished(rules.createNoticeState(), 'r2', 0), 'r1');
  assert.equal(rules.millisecondsUntilNotice(state, 60000, DEFAULT_SETTINGS), null);
});

test('typing restarts the wait, and a draft in the box keeps the notice away', () => {
  const typed = rules.recordPlayerTyping(analysedReply('r1', 0), 5000, false);
  assert.equal(rules.millisecondsUntilNotice(typed, 6000, DEFAULT_SETTINGS), 7000, 'idle time counts from the last keystroke');
  const drafting = rules.recordPlayerTyping(analysedReply('r1', 0), 5000, true);
  assert.equal(rules.millisecondsUntilNotice(drafting, 60000, DEFAULT_SETTINGS), null);
  const nextReply = rules.recordReplyFinished(drafting, 'r2', 70000);
  assert.equal(nextReply.hasDraft, false, 'sending the message empties the box');
});

test('the notice appears once per reply', () => {
  const shown = rules.recordNoticeShown(analysedReply('r1', 0));
  assert.equal(rules.millisecondsUntilNotice(shown, 60000, DEFAULT_SETTINGS), null);
  const afterTyping = rules.recordPlayerTyping(shown, 61000, false);
  assert.equal(rules.millisecondsUntilNotice(afterTyping, 90000, DEFAULT_SETTINGS), null, 'idle again after typing, still the same reply');
  const nextReply = rules.recordAnalysisFinished(rules.recordReplyFinished(shown, 'r2', 100000), 'r2');
  assert.equal(rules.millisecondsUntilNotice(nextReply, 108000, DEFAULT_SETTINGS), 0);
});

test('settings can turn the notice off and change the wait within 3 to 60 seconds', () => {
  assert.deepEqual(rules.readNoticeSettings({}), { isEnabled: true, delayMilliseconds: 8000 });
  assert.equal(rules.readNoticeSettings({ suggestionNoticeEnabled: false }).isEnabled, false);
  assert.equal(rules.readNoticeSettings({ suggestionDelaySeconds: 15 }).delayMilliseconds, 15000);
  assert.equal(rules.readNoticeSettings({ suggestionDelaySeconds: 1 }).delayMilliseconds, 3000);
  assert.equal(rules.readNoticeSettings({ suggestionDelaySeconds: 600 }).delayMilliseconds, 60000);
  assert.equal(rules.readNoticeSettings({ suggestionDelaySeconds: 'abc' }).delayMilliseconds, 8000);
  assert.equal(rules.readNoticeSettings({ suggestionDelaySeconds: '' }).delayMilliseconds, 8000, 'an emptied field means the default');
  assert.equal(rules.readNoticeSettings({ suggestionDelaySeconds: '12' }).delayMilliseconds, 12000);
  const off = rules.readNoticeSettings({ suggestionNoticeEnabled: false });
  assert.equal(rules.millisecondsUntilNotice(analysedReply('r1', 0), 60000, off), null);
});

test('cards page around in both directions', () => {
  assert.equal(rules.stepCardIndex(0, 3, 1), 1);
  assert.equal(rules.stepCardIndex(2, 3, 1), 0);
  assert.equal(rules.stepCardIndex(0, 3, -1), 2);
  assert.equal(rules.stepCardIndex(0, 0, 1), 0);
  assert.equal(rules.stepCardIndex(1, 1, 1), 0);
});

test('a swipe to the left shows the next card, a short movement does nothing', () => {
  assert.equal(rules.readSwipeStep(-80), 1);
  assert.equal(rules.readSwipeStep(80), -1);
  assert.equal(rules.readSwipeStep(-20), 0);
  assert.equal(rules.readSwipeStep(39), 0);
});
