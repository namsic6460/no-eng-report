#!/usr/bin/env node
/**
 * no-eng-report — Stop hook.
 *
 * AI 가 턴을 끝내려 할 때 마지막 메시지를 검사해, 번역이 필요할 만큼 영어로 쓴 보고면
 * 멈춤을 막고(decision: block) 한국어로 다시 보고하게 한다.
 * "Done." 같은 짧은 영어, 코드·경로·식별자가 대부분인 메시지, 영어 용어가 섞인 한국어 보고는 통과시킨다.
 *
 * Claude Code 와 Codex 모두 Stop 입력에 last_assistant_message·stop_hook_active 를 주고,
 * {"decision":"block","reason":...} 를 같은 뜻으로 받는다.
 *
 *   node check.mjs              hook 모드 (stdin 으로 이벤트 JSON)
 *   node check.mjs --explain    stdin 의 일반 텍스트를 판정하고 수치를 출력 (임계값 조정용)
 *
 * 어떤 오류가 나도 조용히 통과시킨다 — 이 hook 때문에 작업이 멈추면 안 된다.
 */

import {existsSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const DEFAULTS = {
  /** 노이즈를 걷어낸 본문의 영어 단어가 이보다 적으면 검사하지 않는다. */
  minEnglishWords: 30,
  /** 한글 글자 수가 (영어 단어 수 × 이 값) 미만이면 영어 보고로 본다. */
  hangulPerEnglishWord: 1.5,
  reason:
    '직전 최종 보고가 영어로 작성되었습니다. 추가 작업 없이 같은 내용을 한국어로 다시 보고하세요. ' +
    '코드, 명령어, 경로, 식별자, 기술 용어는 원문 그대로 둡니다.',
};

/** 영어 단어로 세면 안 되는 부분을 지운다. 순서가 중요하다: 블록 → 인라인 → 토큰. */
export function stripNoise(text) {
  return text
    .replace(/```[\s\S]*?(```|$)/g, ' ') // 펜스 코드블록 (닫히지 않은 것 포함)
    .replace(/~~~[\s\S]*?(~~~|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ') // 인라인 코드
    .replace(/^ {4,}\S.*$/gm, ' ') // 들여쓴 코드
    .replace(/^\s*>.*$/gm, ' ') // 인용 (그대로 옮긴 영어 오류 메시지 등)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // 마크다운 링크는 표시 텍스트만
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ') // URL
    .replace(/\S*[\\/]\S*/g, ' ') // 경로처럼 / 나 \ 가 든 토큰
    .replace(/\S+\.[A-Za-z0-9]{1,5}\b/g, ' ') // 파일명·점 표기 (a.b, foo.mjs)
    .replace(/\b\w*[_$]\w*\b/g, ' ') // snake_case, $var
    .replace(/\b[a-z]+[A-Z]\w*\b/g, ' ') // camelCase
    .replace(/\b[A-Z]{2,}[a-z]*\b/g, ' ') // 약어 (API, JSON, PRs)
    .replace(/\b\w+(?:-\w+)+\b/g, ' ') // kebab-case, --flag
    .replace(/\b\w*\d\w*\b/g, ' '); // 숫자가 든 토큰 (v2, 0x1f, sha)
}

export function measure(text) {
  const prose = stripNoise(text);
  const englishWords = (prose.match(/\b[A-Za-z]{2,}\b/g) || []).length;
  const hangul = (prose.match(/[가-힣]/g) || []).length;
  return {englishWords, hangul};
}

export function isEnglishReport(text, cfg = DEFAULTS) {
  if (!text) return false;
  const {englishWords, hangul} = measure(text);
  return englishWords >= cfg.minEnglishWords && hangul < englishWords * cfg.hangulPerEnglishWord;
}

/**
 * last_assistant_message 가 없는 오래된 호스트용: transcript(JSONL)를 거꾸로 읽어
 * 마지막 user 항목(프롬프트든 tool_result 든) 이후의 assistant 텍스트를 모은다 — 곧 최종 보고.
 * Claude Code 형식만 읽는다. Codex 는 transcript 형식을 안정 인터페이스로 보장하지 않으므로 기대지 않는다.
 */
export function lastAssistantTextFromTranscript(path) {
  if (!path || !existsSync(path)) return null;
  const lines = readFileSync(path, 'utf8').split('\n');
  const parts = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (!lines[i].trim()) continue;
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (entry.type === 'user') break;
    if (entry.type !== 'assistant') continue;
    const content = entry.message?.content;
    if (typeof content === 'string') parts.unshift(content);
    else if (Array.isArray(content)) {
      const texts = content.filter((c) => c?.type === 'text' && c.text).map((c) => c.text);
      parts.unshift(...texts);
    }
  }
  return parts.length ? parts.join('\n') : null;
}

/** 저장소 → 홈 순으로 설정 파일을 찾아 기본값 위에 덮는다. */
export function loadConfig(cwd) {
  const candidates = [];
  if (cwd) candidates.push(join(cwd, '.claude', 'no-eng-report.json'), join(cwd, '.codex', 'no-eng-report.json'));
  candidates.push(join(homedir(), '.claude', 'no-eng-report.json'), join(homedir(), '.codex', 'no-eng-report.json'));
  for (const file of candidates) {
    try {
      if (existsSync(file)) return {...DEFAULTS, ...JSON.parse(readFileSync(file, 'utf8'))};
    } catch {
      // 깨진 설정은 무시하고 다음 후보로
    }
  }
  return {...DEFAULTS};
}

export function decide(input, cfg) {
  if (!input || input.stop_hook_active) return null; // 이미 한 번 이어 쓰게 했다 — 무한 루프 방지
  const message =
    typeof input.last_assistant_message === 'string'
      ? input.last_assistant_message
      : lastAssistantTextFromTranscript(input.transcript_path);
  if (!isEnglishReport(message, cfg)) return null;
  return {decision: 'block', reason: cfg.reason};
}

function readStdin(timeoutMs = 3000) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      process.stdin.destroy();
      resolve(data);
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

async function main() {
  const raw = await readStdin();
  if (process.argv.includes('--explain')) {
    const cfg = loadConfig(process.cwd());
    const m = measure(raw);
    console.log(JSON.stringify({...m, threshold: cfg.minEnglishWords, ratio: cfg.hangulPerEnglishWord, block: isEnglishReport(raw, cfg)}));
    return;
  }
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return;
  }
  const result = decide(input, loadConfig(input.cwd));
  // Codex 는 Stop 이 exit 0 일 때 stdout 을 JSON 으로만 받는다 — 통과면 아무것도 쓰지 않는다.
  if (result) process.stdout.write(JSON.stringify(result));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(() => {}).finally(() => process.exit(0));
}
