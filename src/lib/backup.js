/*
 * 전체 백업 · 복원 (JSON 한 파일)
 * 설정(월 기준일) · 카테고리 · 자산 · 고정관리(고정지출 · 월별 결제 체크) · 가계부 내역을 모두 담는다.
 * 가져오기는 지금 계정에 "합치기" — 지우는 것은 없고, 이미 있는 항목은 건너뛰고 없는 것만 추가한다.
 *   카테고리: 구분 + 이름 · 자산: 이름 · 고정지출: 이름 · 결제일 · 금액 · 적용 기간 · 메모 · 내역: 날짜 · 구분 · 금액 · 메모
 */
import { supabase } from './supabase';

/** 같은 날짜 · 구분 · 금액 · 메모인 내역을 같은 내역으로 봄 */
const dupKey = (t) => [t.date, t.type, Number(t.amount), (t.memo ?? '').trim()].join('\u0000');

export function downloadText(text, filename, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const BACKUP_APP = 'tj-debug';
export const BACKUP_VERSION = 1;

const PAGE = 1000;
/** 테이블 전체를 1000행씩 나눠 받기 (RLS 로 내 행만) */
async function fetchAll(table, cols = '*') {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(cols).order('created_at').range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}
async function fetchPayments() {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('fixed_payments').select('fixed_id, period, paid_at, transaction_id')
      .order('period').order('fixed_id').range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
const CAT_KEYS = ['id', 'type', 'name', 'budget', 'sort'];
const ASSET_KEYS = ['id', 'name', 'kind', 'number', 'pay_day', 'base_amount', 'sort'];
const FIXED_KEYS = ['id', 'name', 'day', 'amount', 'category_id', 'asset_id', 'memo', 'start_period', 'end_period', 'series_id'];
const TX_KEYS = ['id', 'type', 'amount', 'date', 'category_id', 'asset_id', 'to_asset_id', 'memo', 'tags', 'is_fixed'];

export async function buildBackup(profile) {
  const [categories, assets, fixed, payments, transactions] = await Promise.all([
    fetchAll('categories'), fetchAll('assets'), fetchAll('fixed_expenses'), fetchPayments(), fetchAll('transactions'),
  ]);
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    settings: {
      period_start_day: profile?.period_start_day ?? 1,
      period_overrides: profile?.period_overrides ?? {},
    },
    categories: categories.map((x) => pick(x, CAT_KEYS)),
    assets: assets.map((x) => pick(x, ASSET_KEYS)),
    fixed_expenses: fixed.map((x) => pick(x, FIXED_KEYS)),
    fixed_payments: payments,
    transactions: transactions.map((x) => pick(x, TX_KEYS)),
  };
}

/** 파일 내용 → 백업 객체 (형식이 아니면 오류) */
export function parseBackup(text) {
  let b;
  try { b = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error('백업 파일(JSON)을 읽을 수 없어요'); }
  if (!b || b.app !== BACKUP_APP || !Array.isArray(b.transactions)) throw new Error('텅장 디버깅 백업 파일이 아니에요');
  if (b.version > BACKUP_VERSION) throw new Error('더 새로운 버전의 백업 파일이에요. 앱을 새로고침한 뒤 다시 시도해 주세요');
  ['categories', 'assets', 'fixed_expenses', 'fixed_payments'].forEach((k) => { if (!Array.isArray(b[k])) b[k] = []; });
  b.settings = b.settings || {};
  return b;
}

const catKey = (c) => `${c.type}\u0000${c.name}`;
const fixedKey = (f) => [f.name, f.day ?? '', Number(f.amount), f.start_period ?? '', f.end_period ?? '', (f.memo ?? '').trim()].join('\u0000');

/**
 * 지금 계정 데이터와 비교해 추가할 것만 계산 (DB 는 건드리지 않음)
 * cur: { categories, assets, fixed_expenses, fixed_payments, transactions } — 지금 계정의 전체 데이터
 */
export function planRestore(b, cur, uuid = () => crypto.randomUUID()) {
  const idMap = {}; // 백업 id → 이 계정 id (이미 있는 항목이면 그 id, 새로 만들면 새 id)

  const haveCat = new Map(cur.categories.map((c) => [catKey(c), c.id]));
  const newCats = [];
  const catSort = {};
  cur.categories.forEach((c) => { catSort[c.type] = Math.max(catSort[c.type] ?? 0, c.sort ?? 0); });
  b.categories.forEach((c) => {
    if (!c.name || !['out', 'in', 'move'].includes(c.type)) return;
    const k = catKey(c);
    if (haveCat.has(k)) { idMap[c.id] = haveCat.get(k); return; }
    const id = uuid();
    catSort[c.type] = (catSort[c.type] ?? 0) + 1;
    newCats.push({ id, type: c.type, name: c.name, budget: c.budget ?? null, sort: catSort[c.type] });
    haveCat.set(k, id);
    idMap[c.id] = id;
  });

  const haveAsset = new Map(cur.assets.map((a) => [a.name, a.id]));
  let assetSort = Math.max(0, ...cur.assets.map((a) => a.sort ?? 0));
  const newAssets = [];
  b.assets.forEach((a) => {
    if (!a.name) return;
    if (haveAsset.has(a.name)) { idMap[a.id] = haveAsset.get(a.name); return; }
    const id = uuid();
    newAssets.push({
      id, name: a.name, kind: a.kind || '입출금', number: a.number ?? null, pay_day: a.pay_day ?? null,
      base_amount: Number(a.base_amount) || 0, sort: ++assetSort,
    });
    haveAsset.set(a.name, id);
    idMap[a.id] = id;
  });
  const ref = (id) => (id ? idMap[id] ?? null : null);

  // 고정지출 — 먼저 id 를 모두 정한 뒤 series_id 를 이어 줌 (묶음의 첫 행이 뒤에 나와도 되게)
  const haveFixed = new Map(cur.fixed_expenses.map((f) => [fixedKey(f), f.id]));
  const fixedNew = [];
  b.fixed_expenses.forEach((f) => {
    if (!f.name || !(Number(f.amount) > 0)) return;
    const k = fixedKey(f);
    if (haveFixed.has(k)) { idMap[f.id] = haveFixed.get(k); return; }
    const id = uuid();
    haveFixed.set(k, id);
    idMap[f.id] = id;
    fixedNew.push(f);
  });
  const newFixed = fixedNew.map((f) => ({
    id: idMap[f.id], name: f.name, day: f.day ?? null, amount: Number(f.amount),
    category_id: ref(f.category_id), asset_id: ref(f.asset_id), memo: f.memo ?? null,
    start_period: f.start_period ?? null, end_period: f.end_period ?? null,
    series_id: f.series_id ? (idMap[f.series_id] ??= uuid()) : null,
  }));

  // 내역 — 같은 키가 지금 n건 있으면 백업의 앞 n건은 그 내역으로 연결 (결제 체크 연결 유지)
  const have = new Map();
  cur.transactions.forEach((t) => {
    const k = dupKey(t);
    if (!have.has(k)) have.set(k, []);
    have.get(k).push(t.id);
  });
  const newTx = [];
  b.transactions.forEach((t) => {
    if (!['out', 'in', 'move'].includes(t.type) || !(Number(t.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) return;
    const same = have.get(dupKey(t));
    if (same?.length) { idMap[t.id] = same.shift(); return; }
    const id = uuid();
    idMap[t.id] = id;
    newTx.push({
      id, type: t.type, amount: Number(t.amount), date: t.date,
      category_id: ref(t.category_id), asset_id: ref(t.asset_id),
      to_asset_id: t.type === 'move' ? ref(t.to_asset_id) : null,
      memo: t.memo ?? null, tags: Array.isArray(t.tags) ? t.tags : [], is_fixed: !!t.is_fixed,
    });
  });

  const havePay = new Set(cur.fixed_payments.map((p) => `${p.fixed_id}\u0000${p.period}`));
  const newPayments = [];
  b.fixed_payments.forEach((p) => {
    const fid = idMap[p.fixed_id];
    if (!fid || !/^\d{4}-\d{2}$/.test(p.period)) return;
    const k = `${fid}\u0000${p.period}`;
    if (havePay.has(k)) return;
    havePay.add(k);
    newPayments.push({ fixed_id: fid, period: p.period, paid_at: p.paid_at || new Date().toISOString(), transaction_id: ref(p.transaction_id) });
  });

  return {
    newCats, newAssets, newFixed, newTx, newPayments,
    skipped: {
      categories: b.categories.length - newCats.length,
      assets: b.assets.length - newAssets.length,
      fixed: b.fixed_expenses.length - newFixed.length,
      transactions: b.transactions.length - newTx.length,
    },
    settings: b.settings,
  };
}

export async function loadCurrent() {
  const [categories, assets, fixed_expenses, fixed_payments, transactions] = await Promise.all([
    fetchAll('categories'), fetchAll('assets'), fetchAll('fixed_expenses'), fetchPayments(), fetchAll('transactions'),
  ]);
  return { categories, assets, fixed_expenses, fixed_payments, transactions };
}

/** 계획대로 DB 에 추가. 순서: 카테고리 → 자산 → 고정지출 → 내역 → 결제 체크 → 월 기준일 */
export async function applyRestore(plan, { profileId, withSettings, curOverrides, onStep = () => {} }) {
  const ins = async (table, rows, label) => {
    for (let i = 0; i < rows.length; i += 500) {
      onStep(`${label} ${Math.min(i + 500, rows.length)}/${rows.length}`);
      const { error } = await supabase.from(table).insert(rows.slice(i, i + 500));
      if (error) throw new Error(`${label} 추가 중 오류: ${error.message}`);
    }
  };
  await ins('categories', plan.newCats, '카테고리');
  await ins('assets', plan.newAssets, '자산');
  await ins('fixed_expenses', plan.newFixed, '고정지출');
  await ins('transactions', plan.newTx, '내역');
  await ins('fixed_payments', plan.newPayments, '결제 체크');
  if (withSettings) {
    const s = plan.settings;
    const day = Number(s.period_start_day);
    const patch = {
      period_overrides: { ...(curOverrides || {}), ...(s.period_overrides || {}) },
      ...(day >= 1 && day <= 28 ? { period_start_day: day } : {}),
    };
    const { error } = await supabase.from('profiles').update(patch).eq('id', profileId);
    if (error) throw new Error(`월 기준일 저장 중 오류: ${error.message}`);
  }
}
