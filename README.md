# no-eng-report

AI의 최종 보고가 **번역이 필요할 만큼 영어로** 나오면, 턴을 끝내지 못하게 하고 한국어로 다시 보고하게 하는 Claude Code / Codex 플러그인.

긴 작업 끝에 도구 출력·코드·로그 같은 영어가 컨텍스트를 채우면, 언어 설정이나 매 턴 리마인더가 있어도 마지막 보고가 영어로 새는 일이 잦습니다. 이 플러그인은 예방 대신 **Stop hook에서 결과를 검사**합니다. 그래서 언제 새든 잡힙니다.

- `Done.`, `All tests pass.` 같은 짧은 영어는 통과합니다.
- 코드블록, 인라인 코드, 경로, URL, 식별자, 인용(`>`)은 세지 않습니다.
- 영어 용어가 섞인 한국어 보고는 통과합니다.
- 한 번 다시 쓰게 한 뒤에는 또 막지 않습니다(`stop_hook_active`).
- 오류가 나면 조용히 통과합니다. 이 플러그인 때문에 작업이 멈추지 않습니다.

> 이미 화면에 나온 영어 메시지를 지우지는 못합니다. 그 아래에 한국어 보고가 새로 붙습니다.

## 설치

**Claude Code**

```bash
claude plugin marketplace add namsic6460/no-eng-report
claude plugin install no-eng-report@no-eng-report
```

**Codex**

```bash
codex plugin marketplace add namsic6460/no-eng-report
codex plugin add no-eng-report@no-eng-report
```

Codex는 플러그인 훅을 사용자가 승인해야 실행합니다. `codex`를 열고 `/hooks`에서 no-eng-report의 Stop 훅을 신뢰(trust)하세요. 스크립트를 고친 뒤에는 다시 승인해야 합니다.

요구 사항: Node.js 18 이상.

## 업데이트

**Claude Code**

```bash
claude plugin marketplace update no-eng-report
```

**Codex**

```bash
codex plugin marketplace upgrade no-eng-report
```

```bash
codex plugin add no-eng-report@no-eng-report
```

업데이트하면 Codex가 훅을 다시 승인받으려 합니다. `/hooks`에서 다시 신뢰하세요.

## 차단할 때 뜨는 알림

Claude Code는 Stop hook이 턴을 이어 가게 할 때 `stop hook problem · ctrl+o to see` 알림을 띄웁니다. 오류가 아니라, 이 플러그인이 영어 보고를 막았다는 뜻입니다.

## 판정 기준

1. 메시지에서 코드, 경로, URL, 식별자(`snake_case`, `camelCase`, `kebab-case`, 약어, 숫자 섞인 토큰), 인용을 지웁니다.
2. 남은 본문에서 영어 단어가 `minEnglishWords`(기본 30) 이상이고,
3. 한글 글자 수가 `영어 단어 수 × hangulPerEnglishWord`(기본 1.5) 미만이면 영어 보고로 보고 다시 쓰게 합니다.

## 설정

아래 순서로 찾은 첫 파일이 기본값 위에 덮어씌워집니다.

1. 저장소의 `.claude/no-eng-report.json` 또는 `.codex/no-eng-report.json`
2. 홈의 `~/.claude/no-eng-report.json` 또는 `~/.codex/no-eng-report.json`

```json
{
  "minEnglishWords": 30,
  "hangulPerEnglishWord": 1.5,
  "reason": "직전 최종 보고가 영어로 작성되었습니다. 추가 작업 없이 같은 내용을 한국어로 다시 보고하세요. 코드, 명령어, 경로, 식별자, 기술 용어는 원문 그대로 둡니다."
}
```

- 놓치는 영어 보고가 있으면 `minEnglishWords`를 낮추세요. 예를 들어 20으로 하면 "테스트가 끝나길 기다리는 중" 같은 두 문장짜리 영어 상태 메시지도 잡힙니다.
- 한국어 보고가 잘못 막히면 `hangulPerEnglishWord`를 낮추세요.

임계값을 조정할 때는 텍스트를 직접 넣어 수치를 볼 수 있습니다.

```bash
echo "I've finished the refactor and all tests pass ..." | node plugins/no-eng-report/scripts/check.mjs --explain
```

## 개발

```bash
npm test
```

## 라이선스

[Unlicense](LICENSE) (퍼블릭 도메인)
