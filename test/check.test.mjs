import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

import {DEFAULTS, decide, isEnglishReport, lastAssistantTextFromTranscript} from '../plugins/no-eng-report/scripts/check.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/no-eng-report/scripts/check.mjs', import.meta.url));

const ENGLISH_REPORT = `I've finished the refactor. The login flow now validates the token before it reaches the session store, and the retry logic was moved into a single helper so both callers share it.

All existing tests pass, and I added two new cases that cover the expired token path. One thing to watch: the old config key is still read as a fallback, so you may want to remove it once every environment has been migrated.`;

const KOREAN_REPORT = `리팩터링을 마쳤습니다. 로그인 흐름에서 token을 session store에 넣기 전에 검증하도록 바꿨고, retry 로직은 helper 하나로 모아 두 호출부가 같이 쓰게 했습니다.

기존 테스트는 모두 통과했고, expired token 경로를 다루는 케이스 두 개를 추가했습니다. 다만 예전 config key를 fallback으로 아직 읽고 있으니, 모든 environment 마이그레이션이 끝나면 지우는 게 좋습니다. Pull request와 integration test, deployment pipeline도 함께 확인했습니다.`;

const CODE_HEAVY = `수정했습니다.

\`\`\`ts
export function validateToken(token: string): boolean {
  // Check the signature and the expiry before trusting the token in the session store
  return verifySignature(token) && !isExpired(token) && token.length > 0 && allowedIssuers.includes(issuer(token));
}
\`\`\`

\`src/auth/session.ts\`, \`src/auth/retry.ts\` 를 바꿨습니다.`;

test('번역이 필요한 영어 보고는 막는다', () => {
  assert.equal(isEnglishReport(ENGLISH_REPORT), true);
});

test('영어 용어가 섞인 한국어 보고는 통과', () => {
  assert.equal(isEnglishReport(KOREAN_REPORT), false);
});

test('짧은 영어 메시지는 통과', () => {
  for (const msg of ['Done.', 'All tests pass.', 'Fixed the typo in README.', 'No changes needed — the config is already correct.']) {
    assert.equal(isEnglishReport(msg), false, msg);
  }
});

test('코드블록·경로가 대부분인 한국어 메시지는 통과', () => {
  assert.equal(isEnglishReport(CODE_HEAVY), false);
});

test('인용한 영어 오류 메시지는 세지 않는다', () => {
  const quoted = `빌드가 실패했습니다.\n\n${ENGLISH_REPORT.split('\n').map((l) => `> ${l}`).join('\n')}\n\n원인은 의존성 버전 충돌입니다.`;
  assert.equal(isEnglishReport(quoted), false);
});

test('stop_hook_active 면 다시 막지 않는다 (무한 루프 방지)', () => {
  assert.equal(decide({stop_hook_active: true, last_assistant_message: ENGLISH_REPORT}, DEFAULTS), null);
});

test('decide 는 block 결정과 한국어 사유를 돌려준다', () => {
  const r = decide({stop_hook_active: false, last_assistant_message: ENGLISH_REPORT}, DEFAULTS);
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /한국어/);
});

test('last_assistant_message 가 없으면 transcript 의 마지막 보고를 읽는다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-eng-report-'));
  const path = join(dir, 't.jsonl');
  const lines = [
    {type: 'user', message: {role: 'user', content: '작업해줘'}},
    {type: 'assistant', message: {content: [{type: 'text', text: '시작합니다.'}, {type: 'tool_use', id: 'x', name: 'Bash', input: {}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'x', content: 'ok'}]}},
    {type: 'assistant', message: {content: [{type: 'thinking', thinking: '...'}]}},
    {type: 'assistant', message: {content: [{type: 'text', text: ENGLISH_REPORT}]}},
  ];
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  assert.equal(lastAssistantTextFromTranscript(path), ENGLISH_REPORT);
  assert.equal(decide({transcript_path: path}, DEFAULTS)?.decision, 'block');
});

function runHook(input) {
  return spawnSync(process.execPath, [SCRIPT], {input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8'});
}

test('hook 프로세스: 영어 보고면 block JSON 을 stdout 에 쓰고 exit 0', () => {
  const r = runHook({hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: ENGLISH_REPORT});
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).decision, 'block');
});

test('hook 프로세스: 통과면 stdout 이 비어 있다 (Codex 는 비JSON 출력을 거부)', () => {
  const r = runHook({hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: KOREAN_REPORT});
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('hook 프로세스: 깨진 입력에도 조용히 통과', () => {
  const r = runHook('not json');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
