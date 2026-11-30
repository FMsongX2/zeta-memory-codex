# 제타 캐릭터 기억 도감

제타(zeta-ai.io) 웹용 크롬 익스텐션. 대화에서 캐릭터가 밝힌 과거·취향·관계·떡밥을 지식 그래프로 그리고, 다음에 물어볼 질문을 추천한다. 도감 6칸과 관계 로드맵으로 알아 가는 과정을 게임처럼 보여 준다.

사용자는 제타에서 채팅에 집중하므로 화면은 채팅을 가리지 않게 짰다. 대화 화면에는 작은 배지 하나와, 입력이 멈췄을 때만 잠깐 뜨는 추천 카드만 둔다. 그래프와 도감은 Chrome 사이드 패널에 있다.

| 입력창 위 추천 카드(9명 방) | 사이드 패널: 9명 방의 그래프 | 사이드 패널: 떡밥 |
| --- | --- | --- |
| ![](docs/screenshots/01-chat-suggestion-notice.png) | ![](docs/screenshots/03-side-panel-graph.png) | ![](docs/screenshots/04-side-panel-threads.png) |

스크린샷은 모두 로그인한 실제 제타 대화방에서 LLM 분석(DeepSeek)으로 찍었다. 위쪽 광고 배너만 잘라 냈다. 대화방은 캐릭터 2명인 「여동생이 흡혈귀를 주워왔다」와 9명인 「자러 온 여동생의 친구들」 두 곳이다.

## 기획 의도

캐릭터와 관계를 이어 가려면 나도 캐릭터를 하루하루 알아가야 하는데, 대화만으로는 무엇을 알았고 무엇을 모르는지 보이지 않는다. 그래서 캐릭터의 이야기를 도감과 로드맵으로 만들고, 알게 된 것을 그래프로 그려 다음에 물어볼 질문을 추천한다. 다만 사용자가 머무는 곳은 채팅이라, 익스텐션은 필요할 때만 눈에 띄게 했다.

## 기능

- **기억 배지**: 대화방 오른쪽 위, 채팅 칸 밖에 "기억 4/12"(열린 칸 / 전체 칸) 칩 하나. 새 기억이 생기면 점이 붙고, 누르면 사이드 패널이 열린다.
- **추천 알림 카드**: 답변이 끝나고 8초 동안 입력이 없을 때만 입력창 바로 위, 채팅 칸 폭 안에 얇은 카드 1장이 뜬다. 3장(방금 나온 이야기 · 관련 인물 · 잠긴 칸)을 좌우 드래그·트랙패드 스와이프·화살표·방향키로 넘긴다. 누르면 입력창에 채워지고 전송은 사용자가 한다. 입력을 시작하면 바로 사라지고, 30초 뒤 저절로 사라지며, 답변 하나에 한 번만 뜬다.
- **짧은 알림**: 새 기억 해금과 떡밥 해소는 같은 자리에 1.8초 동안 칩으로 뜬다.
- **사이드 패널**: 툴바 아이콘이나 배지로 연다. 지금 탭의 대화방을 보여 주고 저장소가 바뀌면 바로 다시 그린다.
  - 그래프 탭: 캐릭터를 가운데 두고 도감 6칸, 다른 인물, 떡밥을 SVG로 그린다. 노드를 누르면 근거 원문과 말한 사람이 나온다.
  - 도감 탭: 6칸(과거, 좋아하는 것, 싫어하는 것, 속마음, 관계, 꿈)과 관계 로드맵.
  - 떡밥 탭: 떡밥을 던진 원문, 풀릴 조건(추정), 풀린 내용.
  - 맨 위에 추천 질문 3장, 맨 아래에 **지난 대화에서 찾기**.
- **원문 대조**: 사실·관계·떡밥은 답변 원문에 근거가 그대로 있을 때만 저장한다.
- **저장 유지**: 플롯 단위로 `chrome.storage.local`에 남는다.
- **여러 캐릭터·여러 방**: 캐릭터 수나 이름을 코드에 정해 두지 않고 방마다 플롯 정보에서 읽는다. 9명 플롯이면 배지는 "기억 0/54", 캐릭터 탭은 한 줄로 두고 옆으로 넘기며, 그래프는 바깥 고리에 11자리까지 겹치지 않게 놓는다. 플롯 목록에 없는 화자가 답변에 나오면 새 캐릭터로 더하고, "미시마 히카리"·"히카리 언니"·"유리야"처럼 부른 이름은 플롯 이름으로 맞춘다. 같은 플롯의 다른 방에서 페르소나 이름이 달라도 플레이어와의 관계는 그 방의 이름으로 보인다. 방을 옮기면(페이지 이동 없는 SPA 이동 포함) 이전 방의 플롯·페르소나·메시지는 버리고, 이전 방에서 늦게 도착한 응답은 무시한다. 캐릭터가 여럿인 방에서 모델이 이름 없이 낸 질문은 앞에 대상 이름을 붙인다.

| 새 기억 알림 | 노드 원문 | 제타 화면과 비교 |
| --- | --- | --- |
| ![](docs/screenshots/02-new-memory-note.png) | ![](docs/screenshots/05-side-panel-node-quote.png) | ![](docs/screenshots/07-zeta-style-comparison.png) |

## 디자인

배지, 카드, 사이드 패널, 설정 페이지는 제타 웹의 실제 CSS에서 뽑은 값을 쓴다. 값은 `extension/theme/zetaTheme.css` 한 파일에 의미 있는 이름(`--zeta-surface`, `--zeta-primary` 등)으로 모았고, 줄마다 출처(제타 Tailwind 빌드의 클래스 이름, `<body>` 속성, 로그인한 채팅 화면의 픽셀)를 적었다.

| 토큰 | 값 | 제타에서 쓰는 곳 |
| --- | --- | --- |
| `--zeta-primary` | `#6728ff` (`bg-primary-400`) | 보내기 버튼, 동의하기 버튼 |
| `--zeta-bg` | `#151516` (`bg-gray-main`) | 페이지 배경 |
| `--zeta-surface` | `#212122` (`bg-gray-sub1`) | 입력창 상자, 바텀시트 |
| `--zeta-surface-raised` | `#2c2c2d` | '무료' 칩, 입력창 버튼 |
| `--zeta-font` | Pretendard Variable, Pretendard JP Variable | `<body>`의 `--font-pretendard` |
| `--zeta-radius-*` | 6px · 12px · 16px · 원형 | `rounded-6`, `rounded-12`, `rounded-16`, `rounded-full` |

배지는 입력창 위 '스냅샷' 칩, 추천 카드는 입력창 상자, 카드 안 종류 표시는 '무료' 칩 모양을 따랐다.

## 설치

빌드 단계가 없다. 저장소의 `extension/` 폴더를 그대로 불러온다.

1. 이 저장소를 내려받는다.
   ```bash
   git clone https://github.com/FMsongX2/zeta-memory-codex.git
   ```
2. Chrome에서 `chrome://extensions`를 연다.
3. 오른쪽 위 **개발자 모드**를 켠다. 개발자 모드가 꺼져 있으면 압축 해제된 익스텐션이 비활성화된다.
4. **압축해제된 확장 프로그램을 로드합니다**를 누르고 저장소 안의 `extension/` 폴더를 선택한다.
5. 제타(https://zeta-ai.io)에 로그인한 뒤 대화방(`/ko/rooms/...`)을 연다. 이미 열어 둔 탭이 있으면 새로고침한다.
6. 툴바의 퍼즐 아이콘에서 익스텐션을 고정해 두면 아이콘으로 사이드 패널을 열 수 있다.

## 사용법

1. 대화방을 열면 오른쪽 위에 "기억 0/12" 배지가 나타난다. 그대로 대화하면 된다.
2. 캐릭터가 답하면 그래프에 사실, 관계, 떡밥이 더해진다. 새 칸이 열리거나 떡밥이 풀리면 입력창 위에 짧은 알림이 뜬다.
3. 무엇을 물어볼지 고민하며 잠시 손을 멈추면(기본 8초) 입력창 위에 추천 카드가 뜬다. 옆으로 넘겨 고르고 누르면 입력창에 채워진다. 다듬어 보내거나, 직접 입력하기 시작하면 카드는 사라진다.
4. 배지나 툴바 아이콘을 누르면 사이드 패널이 열린다. 캐릭터 탭으로 캐릭터를 바꾸고, 그래프·도감·떡밥 탭으로 보기를 바꾼다.
5. 설치 전에 나눈 대화가 있으면 사이드 패널의 **지난 대화에서 찾기**를 누른다.

## 설정 (선택)

사이드 패널의 **설정**을 누르면 설정 페이지가 열린다.

![설정 페이지](docs/screenshots/06-options.png)

| 항목 | 설명 |
| --- | --- |
| 분석 방식 | 규칙 기반(기본) 또는 LLM |
| 제공자 | DeepSeek(theHive, 기본 선택), Google Gemini(OpenAI 호환 엔드포인트), OpenAI, Anthropic, OpenAI 호환 주소 직접 입력 |
| base URL | 직접 입력할 때만. `https://host/v1` 또는 `.../chat/completions`. 저장할 때 그 주소에 대한 권한을 브라우저가 묻는다(`optional_host_permissions`). 로컬 모델은 `http://localhost`도 허용 |
| API 키 | 이 브라우저의 `chrome.storage.local`에만 저장되고 선택한 제공자 API로만 전송된다 |
| 모델 | 비워 두면 기본값을 쓴다 (`deepseek-ai/deepseek-v4.1-flash-1017`, `gemini-2.5-flash`, `gpt-4.1-mini`, `claude-haiku-4-5`). 직접 입력한 주소는 모델 이름이 필수 |
| 추천 알림 끄기 | 입력창 위 추천 카드를 띄우지 않는다. 추천 질문은 사이드 패널에서 계속 보인다 |
| 대기 시간(초) | 답변이 끝나고 입력 없이 기다리는 시간. 3~60초, 기본 8초 |

| 방식 | 동작 |
| --- | --- |
| 규칙 기반 | 캐릭터 본인 대사에서 `*행동 묘사*`를 뺀 문장을 키워드로 분류해 사실로 저장한다. "나중에 말해줄게", "비밀이야", "아직 말 못 해", "언젠가 알게 될 거야" 같은 문장은 떡밥으로 저장한다. 추천 질문은 정해진 문장(떡밥은 그 원문을 인용)으로 만든다. 관계와 떡밥 해소는 찾지 못한다 |
| LLM | 답변 하나당 한 번 호출해 `{facts, relations, threads, resolved, suggestions}` JSON 하나를 받는다. 입력은 이번 답변 화자와 그 한 단계 이웃만 담은 그래프 요약, 플레이어의 마지막 말, 답변 원문이다. 호출이 실패하면 그 답변은 규칙 기반으로 처리하고 사이드 패널에 오류를 표시한다 |

## 코드 지도

제타의 채팅 화면은 `frame.pingpong.ai`의 cross-origin iframe 안에 그려지므로 최상위 페이지에서 메시지 DOM을 읽을 수 없다. 대신 최상위 페이지가 `api.zeta-ai.io`를 `window.fetch`로 호출한다는 점을 이용해, 페이지의 MAIN world에서 fetch를 감싸 응답 사본을 읽는다. 파일은 아래 데이터 흐름 순서대로 하나의 역할씩 맡는다.

```mermaid
flowchart LR
  intercept["응답 가로채기<br/>content/fetchInterceptor.js<br/>(MAIN world)"]
  session["방 정보 보관<br/>content/roomSession.js"]
  analyze["답변 분석<br/>shared/ruleAnalyzer.js 또는<br/>shared/llmAnalyzer.js"]
  check["원문 근거 확인<br/>shared/evidenceCheck.js"]
  merge["그래프에 반영·저장<br/>shared/knowledgeGraph.js<br/>background/graphStorage.js"]
  suggest["추천 질문 고르기<br/>shared/questionSuggestions.js"]
  page["배지·추천 카드<br/>content/main.js<br/>content/memoryBadge.js<br/>content/chatNotices.js"]
  side["사이드 패널<br/>sidepanel/*.js"]
  fill["입력창 채우기·입력 감지<br/>content/chatInputFiller.js<br/>(채팅 iframe)"]

  intercept -- "postMessage" --> session
  session -- "analyzeTurns (서비스 워커)" --> analyze
  analyze --> check --> merge --> suggest
  suggest -- "storage.onChanged" --> page
  suggest -- "storage.onChanged" --> side
  fill -- "입력 중 · 입력창 위치 (postMessage)" --> page
  page -- "카드 클릭 → tabs.sendMessage" --> fill
  side -- "방 정보 요청 (tabs.sendMessage)" --> page
```

| 파일 | 역할 |
| --- | --- |
| `extension/manifest.json` | MV3 설정. 콘텐츠 스크립트 3묶음(MAIN world 가로채기, 배지·카드, 채팅 iframe), 서비스 워커, 사이드 패널, 설정 페이지 |
| `extension/theme/zetaTheme.css` | 제타 CSS에서 뽑은 색·글꼴·모서리·그림자 토큰과 출처 |
| **shared/** | 서비스 워커, 콘텐츠 스크립트, 사이드 패널, Node 테스트가 같은 코드를 그대로 불러 쓰는 규칙들 |
| `shared/codexRules.js` | 도감 6칸(카테고리), 관계 단계, 열린 칸 계산, 이름 뒤 조사 |
| `shared/zetaApi.js` | 제타 API 응답 해석: 어떤 호출인지, SSE에서 완성된 답변 꺼내기, 플롯·지난 메시지 형식, 답변 속 캐릭터 목록 |
| `shared/characterNames.js` | 답변과 모델이 쓴 이름 변형(성+이름, 호칭, 부름말, Guest)을 플롯의 캐릭터 이름이나 페르소나 이름으로 맞추기 |
| `shared/evidenceCheck.js` | 원문 근거 확인: 기억 조각·관계·떡밥·떡밥 해소가 답변 원문에 그대로 있는지 대조 |
| `shared/knowledgeGraph.js` | 지식 그래프 구조, 답변 하나의 분석 결과를 확인 후 반영(`applyReplyFindings`), 처리한 답변 기록 |
| `shared/questionSuggestions.js` | 추천 질문 3장 고르기(방금 나온 이야기 / 관련 인물 / 잠긴 칸), 정해진 질문 문장 |
| `shared/plotProgress.js` | 플롯의 캐릭터 목록과 열린 칸 수(배지와 사이드 패널이 함께 씀) |
| `shared/suggestionNoticeRules.js` | 추천 카드를 언제 띄울지(분석 완료, 대기 시간, 입력 중·초안 있음, 답변당 한 번)와 카드 넘기기·스와이프 판정 |
| `shared/graphLayout.js` | 그래프 탭의 노드 좌표 계산(방사형 두 고리) |
| `shared/ruleAnalyzer.js` | 규칙 기반 분석기: 키워드로 기억 조각과 떡밥 찾기 |
| `shared/llmAnalyzer.js` | LLM 분석기: 프롬프트, 그래프 요약(화자의 한 단계 이웃), 응답 JSON 해석 |
| `shared/llmProviders.js` | 제공자별 요청 형식(OpenAI 호환, Anthropic)과 엔드포인트, 직접 입력 주소 처리 |
| **background/** | 서비스 워커가 쓰는 부분 |
| `background.js` | 서비스 워커 진입점: 스크립트 불러오기, 메시지 처리, 요청을 하나씩 순서대로 실행, 사이드 패널 열기 |
| `background/replyAnalysis.js` | 분석기 선택(LLM 실패 시 규칙), 그래프 반영, 추천 질문 저장 |
| `background/graphStorage.js` | `chrome.storage.local` 읽기·쓰기(그래프, 방–플롯 연결, 설정) |
| **content/** | 제타 페이지에서 도는 부분 |
| `content/fetchInterceptor.js` | MAIN world에서 `window.fetch`를 감싸 응답 사본을 넘긴다. 원래 응답은 건드리지 않는다 |
| `content/roomSession.js` | 지금 방의 플롯, 페르소나, 지난 메시지, 저장된 그래프, 설정을 보관하고 아직 분석하지 않은 답변을 고른다 |
| `content/memoryBadge.js` | 오른쪽 위 "기억 n/12" 배지와 새 기억 점 |
| `content/chatNotices.js` | 입력창 위 알림 자리: 추천 카드(넘기기, 스와이프, 자동 사라짐)와 짧은 알림. 채팅 iframe 위치에 맞춰 놓는다 |
| `content/pageWidgets.css` | 배지와 알림 자리의 스타일(shadow root 안) |
| `content/main.js` | 진입점: 방 정보, 서비스 워커, 배지, 알림, 사이드 패널 요청을 연결 |
| `content/chatInputFiller.js` | 채팅 iframe 안에서 입력창에 질문을 채우고(보내지는 않음), 입력 중인지와 입력창 위치를 제타 페이지에 알린다 |
| **sidepanel/** | 사이드 패널 페이지 |
| `sidepanel/sidepanel.js` | 진입점: 지금 탭에 방 정보를 묻고, 저장소의 그래프를 읽어 그리며, 버튼 동작을 처리 |
| `sidepanel/panelModel.js` | 패널이 보여 줄 값 계산(캐릭터 목록, 추천 카드, 아직 분석하지 않은 답변 수) |
| `sidepanel/sections/*.js` | 패널 섹션별 HTML: `panelLayout`(전체 틀), `suggestionCards`, `roadmap`, `graphView`(SVG), `codexCards`, `threadList`, `htmlHelpers` |
| `extension/options/` | 설정 페이지 |
| `scripts/verify-llm.cjs` | 실제 대화 기록으로 익스텐션과 같은 LLM 경로를 실행해 결과를 출력 |
| `test/` | `node --test` 단위 테스트(모듈마다 한 파일)와 실제 응답 형식의 fixture |

왜 이렇게 나눴는지:

- **분석기 두 개를 같은 모양으로**: `ruleAnalyzer.analyzeReply`와 `llmAnalyzer.analyzeReply`는 같은 입력을 받아 같은 모양(`{ facts, relations, threads, resolved, suggestions }`)을 돌려준다. 서비스 워커는 설정에 따라 하나를 고르고, LLM이 실패하면 같은 답변을 규칙으로 다시 분석한다.
- **제공자별 요청 형식 분리**: 제공자마다 다른 것은 HTTP 요청 모양뿐이라 `llmProviders.js`의 두 형식(`openAiChatCompletions`, `anthropicMessages`)에만 그 차이를 모았다. 새 제공자는 `PROVIDERS`에 한 줄로 추가한다.
- **원문 근거 확인을 따로**: 어떤 분석기가 무엇을 내든 저장 전에 같은 대조를 거치게 하려고 분석과 확인을 다른 파일로 뒀다.
- **화면은 채팅 밖으로**: 그래프·도감·떡밥은 사이드 패널로 옮기고 제타 페이지에는 배지와 알림 자리만 남겼다. 사이드 패널은 방 정보를 탭의 콘텐츠 스크립트에 묻고 그래프는 저장소에서 직접 읽으므로, 같은 그래프를 두 곳에서 따로 계산하지 않는다.
- **알림 조건은 순수 함수**: 언제 카드를 띄울지는 `suggestionNoticeRules.js`가 상태와 현재 시각만 받아 계산한다. 화면 코드(`chatNotices.js`)는 그 결과대로 그리기만 해서 조건을 브라우저 없이 테스트한다.
- **패널은 값 → HTML**: `panelModel.js`가 화면에 쓸 값을 모으고, `sidepanel/sections/`의 함수들은 그 값을 받아 HTML 문자열만 만든다. 클릭 처리와 상태는 `sidepanel.js` 한 곳에 있다.
- **빌드 없음**: `shared/` 파일은 classic script(콘텐츠 스크립트, `importScripts`)와 CommonJS(`require`)를 겸한다. 각 파일은 `globalThis.ZetaCodex.<파일 이름>`에 자신을 등록하고, Node에서는 `module.exports`로 내보낸다. 그래서 `manifest.json`, `background.js`, `sidepanel.html`의 불러오는 순서가 의존 순서다.

### 저장 형식

```js
// chrome.storage.local
{
  "codex:{plotId}": {
    plotId, plotName,
    playerName,                    // 플레이어와의 관계에 쓴 페르소나 이름(방마다 다르면 바꿔 쓴다)
    characters: { "쿠레아": { name, imageUrl, fragments: [
      { character, speaker?, category, fact, evidence, roomId, messageId, at }   // 기억 조각(사실 노드): 분석기가 낸 facts 중 근거 확인을 통과한 것
    ] } },
    relations: [{ from, to, label, evidence, messageId, at }],                   // 이름 붙은 엣지
    threads: [{ id, character, title, foreshadow, trigger, status, payoff?, messageId, at }], // 떡밥
    suggestions: [{ text, kind, kindLabel, reason, target, source }],            // 마지막 추천
    seen: ["MESSAGE-..."]          // 이미 분석한 답변 id (최근 500개)
  },
  "room:{roomId}": "{plotId}",
  "settings": { mode, provider, apiKey, model, baseUrl, suggestionNoticeEnabled, suggestionDelaySeconds }
}
```

### 참고한 연구

| 출처 | 반영한 것 |
| --- | --- |
| Hu et al., Asking Follow-up Questions for Information Elicitation (CSCW 2024) | 추천 카드 3유형 |
| Yun et al., CFPG (arXiv 2601.07033) | 떡밥 = foreshadow · trigger · payoff, 질문은 trigger를 겨냥 |
| Wang et al., RoleRAG (arXiv 2505.18541) | LLM 입력을 이번 화자와 한 단계 이웃으로 제한 |
| GUIDELLM (NAACL 2025), PGMem (EMNLP 2026), Decomposed Entailment (arXiv 2608.05823) | 고정 질문과 그래프 질문 병행, 노드마다 원문 보관, 원문 그대로 복사해 대조 |

Chaotic Lorebooks(AGPL-3.0)는 규칙/LLM 두 단계 구조만 참고했고 코드는 가져오지 않았다.

## LLM 실제 검증

테스트 대화방의 실제 기록(`test/fixtures/history-real.json`, 답변 4개)을 익스텐션과 같은 함수로 DeepSeek(theHive)에 보내 3회 실행했다. 원본 출력은 `docs/llm-check/`.

```bash
LLM_API_KEY=... node scripts/verify-llm.cjs            # 기본 제공자 hive
LLM_API_KEY=... node scripts/verify-llm.cjs openai gpt-4.1-mini
```

| 통과 / 탈락 | 1회 | 2회 | 3회 |
| --- | --- | --- | --- |
| 사실 | 10 / 0 | 12 / 0 | 12 / 0 |
| 관계 | 3 / 0 | 2 / 0 | 1 / 0 |
| 떡밥 | 2 / 0 | 1 / 0 | 1 / 0 |
| 떡밥 해소 | 0 / 1 | 0 / 0 | 0 / 0 |

- 유즈가 쿠레아에 대해 한 "피 냄새도 좋고…"는 3회 모두 쿠레아의 "좋아하는 것"(말한 사람 유즈)으로 저장됐다. 탈락 1건은 근거에 원문 대신 요약문을 낸 경우다.
- 모델이 낸 추천 질문 36개 중 26개가 쓰였다. 호출 하나에 2.4~7.9초.
- 화면 개편 뒤 로그인한 실제 대화방 두 곳(캐릭터 2명, 9명)에서 LLM 방식으로 방마다 메시지 2개를 보내 확인했다. 배지 위치, 답변 뒤 대기 시 입력창 바로 위 추천 카드(입력하면 사라짐, 누르면 입력창 채움), 새 기억 알림, 9명 탭 가로 스크롤과 그래프 배치, 두 방 사이 SPA 이동 때 데이터가 섞이지 않는지를 봤다.

## 테스트

Node.js 20 이상, 외부 패키지 없음. 모듈마다 테스트 파일 하나, 82개. 추천 카드의 표시 조건(대기, 입력 중이면 숨김, 답변당 한 번, 설정)과 카드 넘기기는 `test/suggestionNoticeRules.test.js`에 있다. 캐릭터 1명·9명 플롯, 목록에 없는 화자, 내레이터만 있는 답변, 이름 변형, 다른 페르소나, 같은 플롯 다른 방은 `test/multiCharacterRooms.test.js`, 방 이동은 `test/roomSession.test.js`에 실제 응답 형식의 합성 메시지로 있다.

```bash
node --test test/
```

## 한계

- 원문 대조는 지어낸 근거를 막지만 해석까지 검사하지는 못한다(피를 주는 이야기가 "뽀뽀"로 요약된 사례).
- 떡밥 해소와 관계는 LLM 방식에서만 찾고, 풀릴 조건은 모델의 추정이다.
- 제타 웹의 API 경로나 응답 형식이 바뀌면 `shared/zetaApi.js`를 고쳐야 한다.
- 추천 카드는 채팅 iframe 안 입력창 위치를 기준으로 놓는다. 채팅 화면 구조가 바뀌어 입력창(`textarea[name="message"]`)을 못 찾으면 화면 아래쪽 가운데 480px 칸으로 가정한다.
- 그래프 바깥 고리는 11자리다. 그보다 많으면 관계가 드러나지 않은 인물과 해소된 떡밥부터 빼고 그 수를 그래프 아래에 적는다.
- 모델 질문 앞에 대상 이름을 붙이는 처리는 실제 방 확인 뒤에 더해 단위 테스트로만 확인했다.
