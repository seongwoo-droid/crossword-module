# Crossword Module — 플랫폼 임베드용

## 개요

영어 어휘 학습용 크로스워드 미니게임. TDEA 플랫폼(`tdea-web.dev.kitkit.us`)에 iframe으로 임베드되도록 모듈화한 버전.

- 순수 HTML/CSS/JS (외부 라이브러리 없음)
- 플랫폼과 postMessage로 통신
- 결과 화면 없음 — 완료 시 플랫폼에 이벤트만 발신

## 파일 구조

```
crossword-module/
├── index.html       # 게임 진입점 (플랫폼 iframe src)
├── crossword.js     # 크로스워드 자동 배치 엔진
├── game.js          # 게임 로직 + 플랫폼 연동
├── style.css        # UI 스타일 (반응형)
├── data/
│   └── stages.json  # 72스테이지 단어 데이터 (독립 실행용)
└── README.md        # 본 문서
```

## 플랫폼 연동 (postMessage)

### 플랫폼 → 게임

| 메시지 타입 | payload | 설명 |
|---|---|---|
| `START_GAME` | `{ stageData, settings? }` | 게임 시작. stageData에 단어 데이터 포함 |
| `PAUSE_GAME` | — | 타이머 일시정지 |
| `RESUME_GAME` | — | 타이머 재개 |

### 게임 → 플랫폼

| 메시지 타입 | payload | 설명 |
|---|---|---|
| `GAME_READY` | — | 게임 로드 완료, 데이터 요청 |
| `GAME_COMPLETE` | `{ score, stars, correctCount, totalCount, timeSpent, details }` | 게임 완료 |
| `GAME_EXIT` | — | Back 버튼 클릭 |

### stageData 형식

```json
{
  "id": "L1-U01-S1",
  "words": [
    {
      "lemma": "swim",
      "definition": "to move your body through water",
      "meaning_ko": "수영하다",
      "meaning_ja": "泳ぐ",
      "pos": "동사",
      "hint": "s"
    }
  ]
}
```

### settings 옵션

| 키 | 값 | 설명 |
|---|---|---|
| `clueLang` | `"en"` / `"ja"` | 단서 언어 (기본: en) |

## 플랫폼 임베드 방법

### 1. 파일 배포

`crossword-module/` 폴더를 플랫폼 정적 파일 서버에 배포.
예: `https://tdea-web.dev.kitkit.us/activity/crossword/index.html`

### 2. iframe 로드

```html
<iframe
  id="activityFrame"
  class="h-full w-full"
  src="/activity/crossword/index.html"
></iframe>
```

### 3. 플랫폼 쪽 연동 코드 (예시)

```javascript
const iframe = document.getElementById('activityFrame');

// 게임 준비 완료 수신 → 스테이지 데이터 전송
window.addEventListener('message', (e) => {
  if (e.data?.type === 'GAME_READY') {
    // 서버에서 스테이지 데이터를 가져온 후 전달
    const stageData = await fetchStageData(stageId);
    iframe.contentWindow.postMessage({
      type: 'START_GAME',
      payload: {
        stageData: stageData,
        settings: { clueLang: 'en' }
      }
    }, '*');
  }

  if (e.data?.type === 'GAME_COMPLETE') {
    const { score, stars, timeSpent } = e.data.payload;
    // 플랫폼 결과 처리
  }

  if (e.data?.type === 'GAME_EXIT') {
    // 게임 종료 처리
  }
});
```

## 독립 실행 (디버그)

`data/stages.json`이 있으면 URL 파라미터로 직접 실행 가능:

```
index.html?stage=L1-U01-S1
```

postMessage가 500ms 내에 오지 않으면 자동으로 로컬 JSON 폴백.

## TDEA 플랫폼 구조 메모

디버그 페이지 크롤링으로 파악한 내용 (2026-03-27):

- 디버그 URL: `https://tdea-web.dev.kitkit.us/debug/activity`
- 패널 URL 패턴: `/panel?name={게임명}&type=web&stage={스테이지}&subjectType=ENG`
- 게임 로드: `iframe#activityFrame` → `/activity/{폴더}/index.html`
- 기존 GAME 타입은 Godot 웹 빌드 (`index.wasm` + `index.pck`)
- WEB 타입 (wordquiz, unitcheck, levelcheck, leveltest)은 아직 미구현 — 크로스워드가 첫 순수 웹 게임
- 서버 통신: 미확인 (추후 가이드 수신 예정)

## 게임 스펙

- 대상: 일본 초등학교 5학년
- 총 72스테이지 (L1-U01-S1 ~ L2-U12-S3)
- 스테이지당 8~10단어
- 반응형: 520px 기준 좌우↔세로 전환
- 모바일: 온스크린 키보드 자동 표시 (터치 기기)
- 언어 토글: English ↔ 日本語
