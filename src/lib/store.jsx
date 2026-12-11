import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import { currentPeriod, periodCfg } from './format';

/* ---------------- toast ---------------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [t, setT] = useState(null);
  const timer = useRef();
  const show = useCallback((text, ok = true) => {
    clearTimeout(timer.current);
    setT({ text, ok });
    timer.current = setTimeout(() => setT(null), 2400);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && (
        <div className="toast" role="status">
          <span className={t.ok ? 'tag-ok' : 'tag-err'}>{t.ok ? '[ ok ]' : '[fail]'}</span> {t.text}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/* ---------------- auth ---------------- */
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = loading
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const value = useMemo(
    () => ({ session, user: session?.user ?? null, recovery, setRecovery }),
    [session, recovery]
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

/* ---------------- user data (profile, categories, assets) ---------------- */
const DataCtx = createContext(null);
export const useData = () => useContext(DataCtx);

export function DataProvider({ children }) {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [categories, setCategories] = useState([]);
  const [assets, setAssets] = useState([]);
  const [balances, setBalances] = useState({});
  const [period, setPeriod] = useState(null);
  const [rev, setRev] = useState(0); // bump to refetch transaction-dependent views
  const [error, setError] = useState(null);

  const loadMeta = useCallback(async () => {
    if (!user) return;
    const [p, c, a, b] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      // RLS 와 별개로 계정 id 로 명시 필터 (계정별 데이터만 조회)
      supabase.from('categories').select('*').eq('user_id', user.id).order('sort').order('created_at'),
      supabase.from('assets').select('*').eq('user_id', user.id).order('sort').order('created_at'),
      supabase.from('asset_balances').select('*'),
    ]);
    const e = p.error || c.error || a.error || b.error;
    if (e) { setError(e.message); return; }
    const prof = p.data ?? {
      id: user.id,
      name: user.user_metadata?.name || user.email,
      username: user.user_metadata?.username || '',
      period_start_day: 1,
    };
    setProfile(prof);
    setCategories(c.data);
    setAssets(a.data);
    setBalances(Object.fromEntries(b.data.map((r) => [r.id, Number(r.balance)])));
    setPeriod((cur) => cur ?? currentPeriod(periodCfg(prof)));
    setError(null);
  }, [user]);

  useEffect(() => {
    // 계정이 바뀌면 이전 계정 데이터가 잠깐이라도 보이지 않도록 먼저 비움
    setProfile(null);
    setPeriod(null);
    setCategories([]);
    setAssets([]);
    setBalances({});
    loadMeta();
  }, [loadMeta]);

  const refreshBalances = useCallback(async () => {
    const { data } = await supabase.from('asset_balances').select('*');
    if (data) setBalances(Object.fromEntries(data.map((r) => [r.id, Number(r.balance)])));
  }, []);

  const touch = useCallback(() => {
    setRev((r) => r + 1);
    refreshBalances();
  }, [refreshBalances]);

  // 기간 설정 — 프로필이 바뀔 때만 새 객체 (하위 useMemo 의존성 안정)
  const pcfg = useMemo(() => periodCfg(profile), [profile]);

  const value = useMemo(() => {
    const catMap = Object.fromEntries(categories.map((c) => [c.id, c]));
    const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));
    return {
      profile, setProfile, categories, setCategories, assets, setAssets, balances,
      catMap, assetMap, period, setPeriod, rev, touch, reload: loadMeta, error,
      pcfg,
    };
  }, [profile, pcfg, categories, assets, balances, period, rev, touch, loadMeta, error]);

  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}

/** 기간 내 거래 조회 */
export function useTransactions(start, end) {
  const { rev } = useData();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!start || !end) return;
    let alive = true;
    supabase
      .from('transactions')
      .select('*')
      .gte('date', start)
      .lte('date', end)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .then(({ data, error: e }) => {
        if (!alive) return;
        if (e) setError(e.message);
        else { setRows(data); setError(null); }
      });
    return () => { alive = false; };
  }, [start, end, rev]);
  return { rows, error, setRows };
}

/**
 * 전체 기간 거래 조회 (검색용). enabled 일 때만 불러옴, 불러오기 전에는 rows = null
 * Supabase 는 한 번에 최대 1000행이라 나눠서 받는다
 */
export function useAllTransactions(enabled) {
  const { rev } = useData();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    (async () => {
      const PAGE = 1000;
      const out = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error: e } = await supabase
          .from('transactions')
          .select('*')
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, from + PAGE - 1);
        if (!alive) return;
        if (e) { setError(e.message); return; }
        out.push(...data);
        if (data.length < PAGE) break;
      }
      setRows(out);
      setError(null);
    })();
    return () => { alive = false; };
  }, [enabled, rev]);
  return { rows: enabled ? rows : null, error: enabled ? error : null };
}

/** 고정관리 결제 체크로 가계부에 등록된 내역 id 집합 (불러오기 전에는 null) */
export function useFixedTxIds() {
  const { rev } = useData();
  const [ids, setIds] = useState(null);
  useEffect(() => {
    let alive = true;
    supabase.from('fixed_payments').select('transaction_id').not('transaction_id', 'is', null)
      .then(({ data, error }) => {
        if (!alive) return;
        // 컬럼이 없는 등 오류 시엔 빈 집합으로 취급 (화면은 정상 동작)
        setIds(new Set(error ? [] : data.map((x) => x.transaction_id)));
      });
    return () => { alive = false; };
  }, [rev]);
  return ids;
}

/** 최근에 쓴 해시태그 (많이 쓴 순) — 입력 시 추천용 */
export function useTagList() {
  const { rev } = useData();
  const [tags, setTags] = useState([]);
  useEffect(() => {
    let alive = true;
    supabase.from('transactions').select('tags').order('date', { ascending: false }).limit(1000)
      .then(({ data, error }) => {
        if (!alive || error) return; // tags 컬럼이 없으면 추천 없이 동작
        const cnt = new Map();
        data.forEach((r) => (r.tags || []).forEach((t) => cnt.set(t, (cnt.get(t) || 0) + 1)));
        setTags([...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t));
      });
    return () => { alive = false; };
  }, [rev]);
  return tags;
}

/**
 * 고정지출 내역 판별 함수 (불러오기 전에는 null)
 * 고정관리 결제 체크로 등록된 내역 + 가계부에서 직접 고정지출로 체크한 내역(is_fixed)
 */
export function useIsFixed() {
  const ids = useFixedTxIds();
  return useMemo(() => ids && ((t) => !!t.is_fixed || ids.has(t.id)), [ids]);
}
