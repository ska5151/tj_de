/*
 * 가계부 내역 CSV 내보내기 · 가져오기
 * - 내보낸 파일을 그대로 다시 가져올 수 있는 같은 양식 (백업 · 다른 계정으로 옮기기 · 엑셀 정리 후 다시 넣기)
 * - 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM 을 붙임. 가져올 때는 UTF-8 / EUC-KR(엑셀 기본 저장) 모두 읽음
 */
import { mergeTags, TYPE_LABEL } from './format';

export const CSV_HEADERS = ['날짜', '구분', '금액', '카테고리', '자산', '받는 자산', '메모', '태그', '고정'];

/* ---------- 쓰기 ---------- */
const esc = (v) => {
  const s = v == null ? '' : String(v);
  // 엑셀이 수식으로 실행하지 않도록 = + - @ 로 시작하는 글자는 앞에 ' 를 붙임 (금액 칸은 숫자라 해당 없음)
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};

export function toCsv(rows, { catMap, assetMap, isFixed }) {
  const lines = [CSV_HEADERS.join(',')];
  rows.forEach((t) => {
    lines.push([
      t.date,
      TYPE_LABEL[t.type],
      t.amount,
      catMap[t.category_id]?.name ?? '',
      assetMap[t.asset_id]?.name ?? '',
      t.type === 'move' ? assetMap[t.to_asset_id]?.name ?? '' : '',
      t.memo ?? '',
      (t.tags || []).map((x) => '#' + x).join(' '),
      isFixed?.(t) ? 'Y' : '',
    ].map(esc).join(','));
  });
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export const TEMPLATE_ROWS = [
  ['2026-12-01', '수입', '3000000', '월급', '월급통장', '', '12월 월급', '', ''],
  ['2026-12-03', '지출', '12000', '식비', '체크카드', '', '점심', '#회사', ''],
  ['2026-12-05', '이체', '500000', '저축', '월급통장', '적금', '', '', ''],
  ['2026-12-10', '지출', '55000', '통신', '체크카드', '', '휴대폰 요금', '', 'Y'],
];
export const templateCsv = () =>
  '﻿' + [CSV_HEADERS, ...TEMPLATE_ROWS].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';

export function downloadText(text, filename, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- 읽기 ---------- */
/** 파일 → 문자열. UTF-8 로 읽다가 깨진 글자가 있으면 EUC-KR 로 다시 읽음 */
export async function readFileText(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

/** RFC 4180 CSV 파서 (따옴표 안 쉼표 · 줄바꿈 · "" 처리). 빈 줄은 건너뜀 */
export function parseCsv(text) {
  const s = text.replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const HEADER_ALIAS = {
  date: ['날짜', '일자', '거래일', 'date'],
  type: ['구분', '유형', '타입', 'type'],
  amount: ['금액', 'amount'],
  category: ['카테고리', '분류', 'category'],
  asset: ['자산', '출금 자산', '결제수단', 'asset'],
  to: ['받는 자산', '받는자산', '입금 자산', 'to'],
  memo: ['메모', '내용', 'memo'],
  tags: ['태그', '해시태그', 'tags'],
  fixed: ['고정', '고정지출', 'fixed'],
};
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');

const TYPE_IN = { 지출: 'out', 수입: 'in', 이체: 'move', out: 'out', in: 'in', move: 'move' };

/** 2026-12-01 · 2026.12.01 · 2026/12/1 · 20261201 → 'YYYY-MM-DD' (잘못된 날짜면 null) */
export function parseDate(raw) {
  const s = String(raw).trim().replace(/\.$/, '');
  const m = s.match(/^(\d{4})[-./ ]\s*(\d{1,2})[-./ ]\s*(\d{1,2})/) || s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const unquoteExcel = (s) => String(s ?? '').trim().replace(/^'(?=[=+\-@])/, '');

/**
 * CSV 행 → 등록할 내역 미리보기
 * 카테고리 · 자산은 이름으로 찾고, 없는 이름은 새로 만들 목록(newCats · newAssets)에 모음
 * @returns {{ items, errors, newCats: {type,name}[], newAssets: string[] }}
 */
export function buildImport(records, { categories, assets }) {
  if (!records.length) return { items: [], errors: [{ line: 1, msg: '파일이 비어 있어요' }], newCats: [], newAssets: [] };
  const head = records[0].map(norm);
  const col = {};
  Object.entries(HEADER_ALIAS).forEach(([k, names]) => {
    const i = head.findIndex((h) => names.some((n) => norm(n) === h));
    if (i >= 0) col[k] = i;
  });
  const missing = ['date', 'type', 'amount'].filter((k) => col[k] == null).map((k) => HEADER_ALIAS[k][0]);
  if (missing.length) {
    return { items: [], errors: [{ line: 1, msg: `첫 줄에 ${missing.join(' · ')} 칸이 필요해요` }], newCats: [], newAssets: [] };
  }

  const catKey = (type, name) => `${type}\u0000${name}`;
  const haveCat = new Set(categories.map((c) => catKey(c.type, c.name)));
  const haveAsset = new Set(assets.map((a) => a.name));
  const newCats = new Map();
  const newAssets = new Set();
  const items = [];
  const errors = [];

  records.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (k) => (col[k] == null ? '' : unquoteExcel(r[col[k]]));
    const date = parseDate(get('date'));
    const type = TYPE_IN[get('type')] ?? TYPE_IN[get('type').toLowerCase()];
    const amount = Math.abs(Math.round(Number(get('amount').replace(/[^\d.-]/g, ''))));
    const err = !date ? `날짜 '${get('date')}' 를 읽을 수 없어요`
      : !type ? `구분 '${get('type')}' — 지출 · 수입 · 이체 중 하나여야 해요`
      : !(amount > 0) ? `금액 '${get('amount')}' 이(가) 올바르지 않아요`
      : null;
    if (err) { errors.push({ line, msg: err }); return; }

    const cat = get('category').slice(0, 20);
    const asset = get('asset').slice(0, 30);
    const to = type === 'move' ? get('to').slice(0, 30) : '';
    if (cat && !haveCat.has(catKey(type, cat))) newCats.set(catKey(type, cat), { type, name: cat });
    [asset, to].forEach((a) => a && !haveAsset.has(a) && newAssets.add(a));

    items.push({
      line, date, type, amount,
      category: cat || null, asset: asset || null, to: to || null,
      memo: get('memo').slice(0, 200) || null,
      tags: mergeTags([], get('tags')),
      is_fixed: type === 'out' && /^(y|yes|o|true|1|고정|✓|v)$/i.test(get('fixed')),
    });
  });

  return { items, errors, newCats: [...newCats.values()], newAssets: [...newAssets] };
}

/** 같은 날짜 · 구분 · 금액 · 메모인 내역을 같은 내역으로 봄 (백업 파일을 두 번 넣는 실수 방지) */
export const dupKey = (t) => [t.date, t.type, Number(t.amount), (t.memo ?? '').trim()].join('\u0000');
