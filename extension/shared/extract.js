// Turns one character reply into graph candidates: facts, relations, threads, resolved
// threads and suggested questions. Two extractors:
//   rules  keyword rules for facts and story hooks, no key, nothing leaves the browser
//   LLM    one call per reply that returns everything as one JSON object
// Every candidate still goes through the checks in codex.js / graph.js before it is stored.
// Loaded as a classic script (service worker, options page) and as a CommonJS module (tests).
(function (root) {
  'use strict';

  const codex = root.ZMC && root.ZMC.verifyFragment ? root.ZMC : require('./codex.js');

  const RULE_LIMIT = 2;
  const RULE_THREAD_LIMIT = 1;
  const LIMITS = { facts: 3, relations: 2, threads: 2, resolved: 2, suggestions: 3 };
  const MIN_SENTENCE_LENGTH = 6;
  const MAX_KNOWN_FACTS = 8;

  // Checked in this order; a sentence gets the first category whose keyword it contains.
  const KEYWORDS = [
    ['secret', ['비밀', '사실은', '사실 나', '아무한테도', '솔직히', '털어놓', '말 못', '숨기']],
    ['dream', ['꿈', '언젠가', '나중에', '하고 싶', '되고 싶', '가보고 싶', '소원', '바라는']],
    ['dislikes', ['싫어', '싫은', '질색', '무서워', '무서운', '못 참', '짜증', '안 좋아']],
    ['likes', ['좋아해', '좋아하', '제일 좋', '최고야', '즐겨', '맛있', '빠져 있']],
    ['past', ['어릴 때', '어렸을', '초등학교', '중학교', '고등학교', '예전에', '옛날', '시절', '처음 만났', '했었', '였었', '기억나']],
    ['bond', ['우리 사이', '가족', '소중', '고마워', '믿어', '함께', '곁에', '지켜줄', '약속']],
  ];

  // A character holding something back: the story exists but is not told yet. Such a
  // sentence opens a thread instead of a page ("그건 비밀이야" reveals no secret).
  const THREAD_PATTERNS = [
    /(나중에|언젠가|다음에|때가 되면)\s*(다\s*)?(말해|얘기해|이야기해|알려)\s*줄게/,
    /비밀이야|비밀이거든|비밀인데/,
    /아직은?\s*(말\s*못|말할\s*수\s*없|못\s*말)/,
    /말\s*못\s*해|말하기\s*싫어|묻지\s*마/,
    /(언젠가|곧)\s*알게\s*될/,
    /모르는\s*게\s*나아/,
  ];

  // Dialogue sentences of a reply text, without *action* parts. Each sentence is a
  // contiguous piece of the original text so it can serve as its own evidence.
  function sentences(text) {
    const out = [];
    for (const chunk of String(text || '').split(/\*[^*]*\*/)) {
      for (const piece of chunk.split(/(?<=[.!?…~])\s+|\n+/)) {
        const sentence = piece.replace(/^["“”'‘’\s-]+|["“”'‘’\s]+$/g, '').trim();
        if (sentence.length >= MIN_SENTENCE_LENGTH) out.push(sentence);
      }
    }
    return out;
  }

  // "들켰잖아", "했잖아": a past-tense syllable (final ㅆ) before 잖아 recalls a memory both sides share.
  function recallsSharedPast(sentence) {
    for (let i = sentence.indexOf('잖아'); i > 0; i = sentence.indexOf('잖아', i + 1)) {
      const code = sentence.charCodeAt(i - 1) - 0xac00;
      if (code >= 0 && code <= 11171 && code % 28 === 20) return true;
    }
    return false;
  }

  function isThreadHint(sentence) {
    return THREAD_PATTERNS.some((p) => p.test(sentence));
  }

  function categoryOf(sentence) {
    for (const [category, words] of KEYWORDS) {
      if (words.some((w) => sentence.includes(w))) return category;
    }
    return recallsSharedPast(sentence) ? 'past' : null;
  }

  // Sentences that say something about the speaker: questions ask instead of reveal, and a
  // sentence naming another character is usually about that character (except for "관계").
  function aboutSpeaker(sentence, category, otherNames) {
    if (/[?？]$/.test(sentence)) return false;
    return category === 'bond' || !otherNames.some((n) => sentence.includes(n));
  }

  const shorten = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

  // Keyword extractor: the sentence the character said is both the fact and the evidence.
  // Pages that are still locked are preferred so a turn moves the codex forward.
  function ruleExtract(reply, characterNames, entry) {
    const candidates = [];
    for (const content of reply.contents) {
      if (!characterNames.includes(content.speaker)) continue;
      const known = (entry && entry.characters[content.speaker]) || { fragments: [] };
      const unlocked = new Set(codex.unlockedCategories(known));
      const otherNames = characterNames.filter((n) => n !== content.speaker);
      for (const sentence of sentences(content.text)) {
        if (isThreadHint(sentence)) continue;
        const category = categoryOf(sentence);
        if (!category || !aboutSpeaker(sentence, category, otherNames)) continue;
        const fragment = { character: content.speaker, category, fact: shorten(sentence, 80), evidence: sentence };
        if (codex.isDuplicate(fragment, known.fragments)) continue;
        candidates.push({ fragment, fresh: !unlocked.has(category) });
      }
    }
    candidates.sort((a, b) => Number(b.fresh) - Number(a.fresh));
    const picked = [];
    const used = new Set();
    for (const { fragment } of candidates) {
      const key = `${fragment.character}:${fragment.category}`;
      if (used.has(key)) continue;
      used.add(key);
      picked.push(fragment);
      if (picked.length === RULE_LIMIT) break;
    }
    return picked;
  }

  // Keyword thread detector: the holding-back sentence is the thread title and its evidence.
  function ruleThreads(reply, characterNames) {
    const threads = [];
    for (const content of reply.contents) {
      if (!characterNames.includes(content.speaker)) continue;
      for (const sentence of sentences(content.text)) {
        if (!isThreadHint(sentence) || /[?？]$/.test(sentence)) continue;
        // Rules see that something is held back, not what would unlock it: no trigger.
        threads.push({ character: content.speaker, title: shorten(sentence, 40), foreshadow: sentence, trigger: '' });
        if (threads.length === RULE_THREAD_LIMIT) return threads;
      }
    }
    return threads;
  }

  // Everything the rules can find in one reply, in the same shape the LLM returns.
  // Rules cannot tell when a thread is resolved; that needs the model.
  function ruleAnalysis(reply, characterNames, entry) {
    return {
      facts: ruleExtract(reply, characterNames, entry),
      relations: [],
      threads: ruleThreads(reply, characterNames),
      resolved: [],
      suggestions: [],
    };
  }

  // ---------- LLM ----------

  // Chat-completions endpoints. Every provider except Anthropic uses the OpenAI request shape.
  const PROVIDERS = {
    hive: {
      label: 'DeepSeek (theHive)',
      url: 'https://api-cdn.thehive.ai/api/v3/chat/completions',
      model: 'deepseek-ai/deepseek-v4.1-flash-1017',
      body: { temperature: 0.2, reasoning_effort: 'none', max_completion_tokens: 1500 },
    },
    gemini: {
      label: 'Google Gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-2.5-flash',
    },
    openai: { label: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4.1-mini' },
    anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com/v1/messages', model: 'claude-haiku-4-5' },
    custom: { label: 'OpenAI 호환 (직접 입력)', url: '', model: '' },
  };

  // "https://host/v1" or "https://host/v1/chat/completions" -> the chat-completions URL.
  // Plain http is allowed only for a model served on this computer.
  function customUrl(baseUrl) {
    let url;
    try {
      url = new URL(String(baseUrl || '').trim());
    } catch {
      throw new Error('base URL 형식이 올바르지 않습니다');
    }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('base URL은 https 주소여야 합니다');
    const path = url.pathname.replace(/\/+$/, '');
    url.pathname = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`;
    url.search = '';
    url.hash = '';
    return url.href;
  }

  const SYSTEM_PROMPT = [
    '너는 롤플레이 채팅을 보며 캐릭터 지식 그래프를 갱신하고, 플레이어가 다음에 물어볼 질문을 추천하는 도우미다.',
    '입력은 지금까지의 그래프 요약, 플레이어의 마지막 말, 캐릭터들의 답변이다. 출력은 JSON 하나다:',
    '{"facts":[{"character":"","speaker":"","category":"","fact":"","evidence":""}],',
    ' "relations":[{"from":"","to":"","label":"","evidence":""}],',
    ' "threads":[{"character":"","title":"","foreshadow":"","trigger":""}],',
    ' "resolved":[{"thread":"","character":"","speaker":"","category":"","fact":"","evidence":""}],',
    ' "suggestions":[{"text":"","target":{"type":"","character":"","thread":"","fact":"","category":"","other":""}}]}',
    '',
    '공통 규칙',
    '- evidence 에는 답변 원문에서 근거 구절을 한 글자도 바꾸지 말고 그대로 복사한다.',
    '- 답변에 없는 내용은 어디에도 쓰지 않는다. *...* 안의 지금 장면 행동·표정이나 순간적인 감정은 사실이 아니다.',
    '- 찾은 것이 없으면 빈 배열로 둔다.',
    '',
    `facts (최대 ${LIMITS.facts}개): 답변에서 새로 드러난 캐릭터의 과거, 취향, 싫어하는 것, 속마음, 관계, 꿈.`,
    '- character 는 그 사실의 주인공, speaker 는 그 말을 한 캐릭터다. 유즈가 "쿠레아는 피 냄새를 좋아해"라고 말하면 character 는 쿠레아, speaker 는 유즈다.',
    '- fact 는 character 이름을 주어로 한 80자 이내 한 문장이다. 그래프에 이미 있는 사실은 뺀다.',
    '- bond 는 다른 인물이나 플레이어와 이어진 지속적인 관계, 함께한 추억이다. 지금 장면의 부탁이나 반응은 bond 가 아니다.',
    `relations (최대 ${LIMITS.relations}개): 인물 사이의 지속적인 관계. from, to 는 캐릭터 이름 또는 플레이어 이름이고 label 은 "여동생", "보호자", "경계하는 상대"처럼 12자 이내 명사구다. 한 번 있었던 사건을 label 로 쓰지 않는다. 이미 있는 관계는 뺀다.`,
    `threads (최대 ${LIMITS.threads}개): 캐릭터가 언급만 하고 아직 설명하지 않은 이야기(떡밥). "나중에 말해줄게", "비밀이야", 숨기는 과거, 설명 없이 던진 의미심장한 말.`,
    '- title 은 답변에 나온 내용만으로 30자 이내 명사구로 쓰고 추측을 덧붙이지 않는다.',
    '- foreshadow 는 떡밥을 던진 구절을 원문 그대로 복사한다.',
    '- trigger 는 플레이어가 무엇을 묻거나 어떤 상황이 되면 풀릴 것 같은지 30자 이내로 쓴다. 답이 무엇일지는 쓰지 않는다.',
    'resolved: 그래프의 열린 떡밥 가운데 이번 답변에서 풀린 것(payoff). thread 에 떡밥 id 를 쓰고, 풀어 준 내용을 facts 와 같은 규칙(character 는 그 사실의 주인공)으로 fact, category, evidence 에 쓴다.',
    `suggestions (${LIMITS.suggestions}개, 아래 유형마다 1개씩): 플레이어가 다음에 캐릭터에게 건넬 질문.`,
    '- 방금 나온 이야기: 열린 떡밥이 있으면 type "thread"(thread 에 id, 이번 답변에서 새로 찾은 떡밥이면 그 title)로 그 trigger 를 노린다. 없으면 type "fact"(fact 에 이번 답변에서 드러난 사실)로 그 이야기를 더 파고든다.',
    '- 관련 인물: 그래프에서 이어진 다른 캐릭터나 플레이어와의 관계를 묻는다. type "relation", other 에 상대 이름.',
    '- 잠긴 칸: 아직 잠긴 칸을 여는 넓은 질문. type "category", category 에 잠긴 칸 id.',
    '- 플레이어가 직접 하는 반말 한 문장. 지금 장면과 세계관 안에서 자연스럽게 말하고, 플레이어 자신은 "나"로 부른다. 캐릭터가 플레이어를 부르는 호칭(예: 오빠)으로 플레이어 자신을 부르지 않는다.',
    '- 플레이어가 방금 한 질문을 되풀이하지 않고, 이번 답변으로 풀린 칸이나 떡밥은 노리지 않는다.',
    '- 답변에 나오지 않은 설정을 짐작해 넣거나 앞으로 일어날 일을 미리 말하지 않는다.',
  ].join('\n');

  // A compact view of what is already known, so the model skips it and can name open threads.
  // Only the speakers of this reply and their one-hop neighbours are included (after RoleRAG):
  // fewer tokens, and facts of a character who is not in the scene cannot leak into it.
  function graphSummary(entry, characterNames, speakers) {
    const lines = [];
    const focus = speakers && speakers.length ? speakers : characterNames;
    const relations = ((entry && entry.relations) || []).filter((r) => focus.includes(r.from) || focus.includes(r.to));
    for (const name of focus) {
      const character = (entry && entry.characters[name]) || { name, fragments: [] };
      const open = new Set(codex.unlockedCategories(character, relations));
      const locked = codex.CATEGORY_IDS.filter((id) => !open.has(id));
      lines.push(`[${name}] 잠긴 칸: ${locked.join(', ') || '없음'}`);
      for (const f of character.fragments.slice(-MAX_KNOWN_FACTS)) lines.push(`  - ${f.category}: ${f.fact}`);
    }
    lines.push('관계:');
    for (const r of relations) lines.push(`  - ${r.from} → ${r.to}: ${r.label}`);
    if (!relations.length) lines.push('  - 없음');
    const open = ((entry && entry.threads) || []).filter((t) => t.status === 'open' && focus.includes(t.character));
    lines.push('열린 떡밥:');
    for (const t of open) lines.push(`  - ${t.id} (${t.character}): ${t.title}${t.trigger ? ` / trigger: ${t.trigger}` : ''}`);
    if (!open.length) lines.push('  - 없음');
    return lines.join('\n');
  }

  function buildPrompt({ reply, characterNames, userName, userText, entry }) {
    const categories = codex.CATEGORIES.map((c) => `- ${c.id}: ${c.label} (${c.hint})`).join('\n');
    const label = (c) => (c.position === 'NARRATOR' || !c.speaker ? '내레이션' : c.speaker);
    const transcript = reply.contents.map((c) => `[${label(c)}] ${c.text}`).join('\n\n');
    const speakers = characterNames.filter((n) => reply.contents.some((c) => c.speaker === n));
    const user = [
      `캐릭터: ${characterNames.join(', ')}`,
      `플레이어: ${userName || '플레이어'}`,
      `category 값:\n${categories}`,
      `지금까지의 그래프 (이번 답변 화자와 이웃):\n${graphSummary(entry, characterNames, speakers)}`,
      `플레이어의 말:\n${userText || '(없음)'}`,
      `캐릭터의 답변:\n${transcript}`,
    ].join('\n\n');
    return { system: SYSTEM_PROMPT, user };
  }

  // Models sometimes wrap JSON in a code fence or add a sentence around it.
  function parseAnalysis(text) {
    const raw = String(text || '');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('응답에 JSON이 없습니다');
    const data = JSON.parse(raw.slice(start, end + 1));
    if (!data || typeof data !== 'object' || !Object.keys(LIMITS).some((k) => Array.isArray(data[k]))) {
      throw new Error('응답 JSON에 facts, threads, suggestions 같은 배열이 없습니다');
    }
    const out = {};
    for (const [key, limit] of Object.entries(LIMITS)) out[key] = Array.isArray(data[key]) ? data[key].slice(0, limit) : [];
    return out;
  }

  // Request for the selected provider.
  function llmRequest(settings, prompt) {
    const provider = PROVIDERS[settings.provider];
    if (!provider) throw new Error(`알 수 없는 제공자: ${settings.provider}`);
    const model = settings.model || provider.model;
    if (!model) throw new Error('모델 이름을 입력해 주세요');
    if (settings.provider === 'anthropic') {
      return {
        url: provider.url,
        headers: {
          'content-type': 'application/json',
          'x-api-key': settings.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: { model, max_tokens: 1500, system: prompt.system, messages: [{ role: 'user', content: prompt.user }] },
      };
    }
    return {
      url: settings.provider === 'custom' ? customUrl(settings.baseUrl) : provider.url,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.apiKey}` },
      body: {
        model,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        response_format: { type: 'json_object' },
        ...provider.body,
      },
    };
  }

  function llmResponseText(provider, data) {
    if (provider === 'anthropic') return (data.content || []).map((c) => c.text || '').join('');
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  }

  // One model call for one reply. Used by the service worker and by scripts/verify-llm.cjs,
  // so the script checks exactly what the extension sends.
  async function llmAnalysis(settings, input, fetchImpl) {
    const request = llmRequest(settings, buildPrompt(input));
    const res = await (fetchImpl || fetch)(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body) });
    if (!res.ok) throw new Error(`${PROVIDERS[settings.provider].label} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return parseAnalysis(llmResponseText(settings.provider, await res.json()));
  }

  const api = {
    KEYWORDS,
    THREAD_PATTERNS,
    PROVIDERS,
    sentences,
    categoryOf,
    isThreadHint,
    ruleExtract,
    ruleThreads,
    ruleAnalysis,
    customUrl,
    graphSummary,
    buildPrompt,
    parseAnalysis,
    llmRequest,
    llmResponseText,
    llmAnalysis,
  };
  root.ZMC = Object.assign(root.ZMC || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
