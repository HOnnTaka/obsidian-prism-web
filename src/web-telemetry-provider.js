// Obsidian Prism Web — 纯浏览器 world:MAIN 只读 React Fiber / LS RPC 遥测提供者（默认未激活，仅在用户开启遥测时工作）
(function (root) {
  'use strict';

  const win = typeof window !== 'undefined' ? window : root;
  const doc = typeof document !== 'undefined' ? document : null;
  const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const URL_GUID_RE = /\/(?:c|r)\/([0-9a-f-]{36})/i;
  const QUERY_GUID_RE = /[?&](?:cascadeId|conversationId)=([0-9a-f-]{36})/i;
  const QUOTA_TTL_MS = 60000;
  const QUOTA_FORCE_COOLDOWN_MS = 15000;
  const TRAJ_TTL_MS = 2500;
  const SUB_TTL_MS = 30000;
  const MAX_CACHE_ENTRIES = 16;
  const MAX_SUBAGENTS = 8;

  let installed = false;
  let sessionEpoch = 0;
  let rpcCalls = 0;
  let lastFetchAt = 0;

  let cachedLsRef = null;
  let cachedMgrRef = null;
  let cachedStoreRef = null;

  let quotaCache = null;
  let quotaAt = 0;
  let quotaForceAt = 0;
  let quotaPending = null;
  let userStatusCache = null;
  let modelLabelMap = new Map();
  let quotaScopeHash = 'local';

  const trajCache = new Map();
  const trajInflight = new Map();
  const subCache = new Map();
  let metricsBridgeFn = null;

  function safeCall(fn) {
    try {
      return typeof fn === 'function' ? fn() : undefined;
    } catch {
      return undefined;
    }
  }

  function wrapWeak(obj) {
    if (!obj || typeof WeakRef !== 'function') return obj;
    try {
      return new WeakRef(obj);
    } catch {
      return obj;
    }
  }

  function unwrapWeak(ref) {
    if (!ref) return null;
    try {
      return typeof ref.deref === 'function' ? ref.deref() : ref;
    } catch {
      return null;
    }
  }

  function getCore() {
    return root.__agPrismWebTelemetryCore || win.__agPrismWebTelemetryCore || null;
  }

  function isLs(v) {
    return Boolean(
      v &&
        typeof v === 'object' &&
        typeof v.getUserStatus === 'function' &&
        typeof v.getCascadeTrajectory === 'function'
    );
  }

  function isAgentMgr(v) {
    return Boolean(
      v &&
        typeof v === 'object' &&
        typeof v.peek === 'function' &&
        typeof v.getAgentStates === 'function'
    );
  }

  function isReduxStore(v) {
    if (!v || typeof v !== 'object' || typeof v.getState !== 'function') return false;
    const st = safeCall(() => v.getState());
    return Boolean(
      st &&
        typeof st === 'object' &&
        ('conversation' in st || 'trajectorySummaries' in st || 'modelQuotaApi' in st)
    );
  }

  function inspectFiberProps(f, found) {
    if (!f || typeof f !== 'object') return;
    const mp = f.memoizedProps;
    if (mp && typeof mp === 'object') {
      const val = mp.value;
      if (!found.ls && isLs(val)) found.ls = val;
      if (!found.mgr && isAgentMgr(val)) found.mgr = val;
      if (!found.store && isReduxStore(mp.store)) found.store = mp.store;
    }
    for (let dep = f.dependencies && f.dependencies.firstContext; dep; dep = dep.next) {
      const mv = dep.memoizedValue;
      if (!found.ls && isLs(mv)) found.ls = mv;
      if (!found.mgr && isAgentMgr(mv)) found.mgr = mv;
      if (mv && typeof mv === 'object') {
        if (!found.store && isReduxStore(mv.store)) found.store = mv.store;
        if (!found.store && isReduxStore(mv)) found.store = mv;
      }
    }
  }

  function scanReactInternals(forceRescan = false) {
    const found = {
      ls: !forceRescan ? unwrapWeak(cachedLsRef) : null,
      mgr: !forceRescan ? unwrapWeak(cachedMgrRef) : null,
      store: !forceRescan ? unwrapWeak(cachedStoreRef) : null,
    };
    if (!isLs(found.ls)) found.ls = null;
    if (!isAgentMgr(found.mgr)) found.mgr = null;
    if (!isReduxStore(found.store)) found.store = null;

    if (found.ls && found.mgr && found.store) return found;
    if (!doc) return found;

    // 1. 优先从页面核心交互锚点向上溯源 React Fiber
    const anchors = safeCall(() =>
      doc.querySelectorAll(
        '[data-testid="conversation-view"],[data-testid="agent-input-box"],[data-testid="new-conversation-button"],[data-testid="home-greeting"],[data-testid="conversation-row-sidebar"],.agy-shell'
      )
    );
    if (anchors && anchors.length) {
      for (let i = 0; i < anchors.length; i++) {
        const el = anchors[i];
        if (!el) continue;
        const fk = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
        for (let f = fk && el[fk], depth = 0; f && depth < 120; f = f.return, depth++) {
          inspectFiberProps(f, found);
          if (found.ls && found.mgr && found.store) break;
        }
        if (found.ls && found.mgr && found.store) break;
      }
    }

    // 2. 兜底：从 #root / <ga-root> / body 子节点做有界 BFS（最多 4000 节点）
    if (!found.ls || !found.mgr || !found.store) {
      const roots = [];
      const rootEl = safeCall(() => doc.getElementById('root'));
      const gaRoot = safeCall(() => doc.querySelector('ga-root'));
      if (rootEl) roots.push(rootEl);
      if (gaRoot && !roots.includes(gaRoot)) roots.push(gaRoot);
      const bodyKids = doc.body?.children;
      if (bodyKids && bodyKids.length) {
        for (let i = 0; i < bodyKids.length && roots.length < 16; i++) {
          if (!roots.includes(bodyKids[i])) roots.push(bodyKids[i]);
        }
      }
      const q = [];
      for (let i = 0; i < roots.length; i++) {
        const node = roots[i];
        if (!node) continue;
        const fk = Object.keys(node).find(
          (k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$')
        );
        if (fk && node[fk]) q.push(node[fk]);
      }
      const seen = new Set();
      let qi = 0;
      let visited = 0;
      while (qi < q.length && visited < 4000) {
        const f = q[qi++];
        if (!f || seen.has(f)) continue;
        seen.add(f);
        visited += 1;
        inspectFiberProps(f, found);
        if (found.ls && found.mgr && found.store) break;
        if (f.child) q.push(f.child);
        if (f.sibling) q.push(f.sibling);
      }
    }

    if (found.ls) cachedLsRef = wrapWeak(found.ls);
    if (found.mgr) cachedMgrRef = wrapWeak(found.mgr);
    if (found.store) cachedStoreRef = wrapWeak(found.store);
    return found;
  }

  function clearCachedInternals() {
    cachedLsRef = null;
    cachedMgrRef = null;
    cachedStoreRef = null;
  }

  function hashScopeEmail(rawEmail) {
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!email) return 'local';
    let h = 2166136261;
    for (let i = 0; i < email.length; i++) {
      h ^= email.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `web:${(h >>> 0).toString(16).padStart(8, '0')}`;
  }

  function numVal(v) {
    if (v === undefined || v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }

  function numStr(v) {
    if (v === undefined || v === null) return undefined;
    if (typeof v === 'bigint' || typeof v === 'number' || typeof v === 'string') return String(v);
    return undefined;
  }

  function protoTimestampToIso(val) {
    if (val === undefined || val === null || val === '') return undefined;
    if (typeof val === 'bigint' || typeof val === 'number') {
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) return undefined;
      const d = new Date(num > 1e11 ? num : num * 1000);
      return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
    }
    if (typeof val === 'string') {
      const ms = Date.parse(val);
      return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
    }
    if (typeof val === 'object' && (val.seconds !== undefined || val.nanos !== undefined)) {
      const sec = Number(val.seconds ?? 0);
      const nanos = Number(val.nanos ?? 0);
      if (!Number.isFinite(sec) || sec <= 0) return undefined;
      const ms = sec * 1000 + (Number.isFinite(nanos) && nanos >= 0 ? Math.floor(nanos / 1e6) : 0);
      if (!Number.isFinite(ms)) return undefined;
      const d = new Date(ms);
      return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
    }
    return undefined;
  }

  function protoDurationToObject(val) {
    if (val === null || val === undefined) return undefined;
    if (typeof val === 'number') return Number.isFinite(val) && val >= 0 ? val : undefined;
    if (typeof val === 'bigint') {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    }
    if (typeof val === 'string') return /^\d+(?:\.\d+)?s$/.test(val) ? val : undefined;
    if (typeof val === 'object' && (val.seconds !== undefined || val.nanos !== undefined)) {
      const sec = Math.trunc(Number(val.seconds ?? 0));
      const nanos = Math.trunc(Number(val.nanos ?? 0));
      if (!Number.isSafeInteger(sec) || sec < 0 || !Number.isInteger(nanos) || nanos < 0 || nanos >= 1e9) {
        return undefined;
      }
      return { seconds: sec, nanos };
    }
    return undefined;
  }

  function camelToUpperSnake(str) {
    const s = String(str || '').trim();
    if (!s) return '';
    return s
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase();
  }

  function normalizeApiProvider(provider, meta) {
    if (typeof provider === 'string' && /GOOGLE_GEMINI|OPENAI|ANTHROPIC/i.test(provider)) {
      return provider;
    }
    const hint = `${meta?.modelDisplayName || ''} ${meta?.responseModel || ''} ${meta?.responseModelFull || ''}`.toLowerCase();
    const custom = meta?.customMetadata && typeof meta.customMetadata === 'object' ? meta.customMetadata : {};
    if (custom.used_claude === 'true' || /\bclaude\b|anthropic|\bsonnet\b|\bopus\b|\bhaiku\b/.test(hint)) {
      return 'API_PROVIDER_ANTHROPIC';
    }
    if (/\bgpt\b|openai|\bo[134]\b/.test(hint)) {
      return 'API_PROVIDER_OPENAI';
    }
    if (/\bgemini\b|neon|carbon|argon|hydrogen|orchestrator/.test(hint) || Number(provider) === 24) {
      return 'API_PROVIDER_GOOGLE_GEMINI';
    }
    return typeof provider === 'string' ? provider : '';
  }

  const STEP_STATUS_NAMES = Object.freeze({
    0: 'CORTEX_STEP_STATUS_UNSPECIFIED',
    1: 'CORTEX_STEP_STATUS_PENDING',
    2: 'CORTEX_STEP_STATUS_RUNNING',
    3: 'CORTEX_STEP_STATUS_DONE',
    4: 'CORTEX_STEP_STATUS_INVALID',
    5: 'CORTEX_STEP_STATUS_CLEARED',
    6: 'CORTEX_STEP_STATUS_CANCELED',
    7: 'CORTEX_STEP_STATUS_ERROR',
    8: 'CORTEX_STEP_STATUS_GENERATING',
    9: 'CORTEX_STEP_STATUS_WAITING',
    11: 'CORTEX_STEP_STATUS_QUEUED',
    12: 'CORTEX_STEP_STATUS_INTERRUPTED',
  });

  function normalizeStepStatus(rawStatus) {
    if (typeof rawStatus === 'string' && rawStatus.trim()) return rawStatus.trim();
    if (typeof rawStatus === 'number' || typeof rawStatus === 'bigint') {
      const n = Number(rawStatus);
      if (Number.isInteger(n) && n >= 0) return STEP_STATUS_NAMES[n] || `CORTEX_STEP_STATUS_${n}`;
    }
    return undefined;
  }

  function estimateTextTokens(val) {
    if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
    if (typeof val === 'bigint') {
      const n = Number(val);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
    }
    if (val && typeof val === 'object' && typeof val.tokens === 'number' && Number.isFinite(val.tokens) && val.tokens > 0) {
      return Math.round(val.tokens);
    }
    if (typeof val !== 'string' || !val) return 0;
    let nonAscii = 0;
    for (let i = 0; i < val.length; i++) if (val.charCodeAt(i) > 127) nonAscii++;
    return Math.ceil((val.length - nonAscii) / 4 + nonAscii / 1.5);
  }

  function normalizeContextWindowUsage(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const est = Number(raw.estimatedTokensUsed);
    if (!Number.isSafeInteger(est) || est < 0) return undefined;
    const mx = raw.maxContextTokens !== undefined && raw.maxContextTokens !== null ? Number(raw.maxContextTokens) : undefined;
    const gmIdx = raw.generatorMetadataIndex !== undefined && raw.generatorMetadataIndex !== null ? Number(raw.generatorMetadataIndex) : undefined;
    const lastIdx = raw.lastStepIndex !== undefined && raw.lastStepIndex !== null ? Number(raw.lastStepIndex) : undefined;
    return {
      estimatedTokensUsed: est,
      ...(Number.isSafeInteger(mx) && mx > 0 ? { maxContextTokens: mx } : {}),
      ...(Number.isSafeInteger(gmIdx) && gmIdx >= 0 ? { generatorMetadataIndex: gmIdx } : {}),
      ...(Number.isSafeInteger(lastIdx) && lastIdx >= 0 ? { lastStepIndex: lastIdx } : {}),
      estimatedAfterCompaction: raw.estimatedAfterCompaction === true,
    };
  }

  function normalizeCompactedIndices(raw) {
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.compactedAtStepIndices) ? raw.compactedAtStepIndices : null;
    if (!arr || !arr.length) return undefined;
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const n = Number(arr[i]);
      if (Number.isSafeInteger(n) && n >= 0) out.push(n);
    }
    return out.length ? out.slice(-64) : undefined;
  }

  function readLiveAgentState(mgr, cid) {
    if (!mgr || !cid) return null;
    try {
      const prov = mgr.peek(cid) || mgr.peek(String(cid).toLowerCase());
      const st = prov && typeof prov.getState === 'function' ? prov.getState() : null;
      if (!st || typeof st !== 'object') return null;
      const contextWindowUsage = normalizeContextWindowUsage(st.contextWindowUsage);
      const compactedAtStepIndices = normalizeCompactedIndices(st.compactedAtStepIndices || st.compactionInfo);
      const totalSteps = numVal(st.trajectorySlice && st.trajectorySlice.totalStepsLength);
      const stStatus = typeof st.status === 'bigint' ? Number(st.status) : st.status;
      if (!contextWindowUsage && !compactedAtStepIndices && totalSteps === undefined && stStatus === undefined) {
        return null;
      }
      return {
        ...(contextWindowUsage ? { contextWindowUsage } : {}),
        ...(compactedAtStepIndices ? { compactedAtStepIndices } : {}),
        ...(totalSteps !== undefined && totalSteps >= 0 ? { stepCount: totalSteps } : {}),
        ...(stStatus !== undefined ? { status: stStatus } : {}),
      };
    } catch {
      return null;
    }
  }

  function extractModelLabelMap(userStatusPayload) {
    const map = new Map();
    const configs = userStatusPayload?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
    if (!Array.isArray(configs)) return map;
    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      if (!cfg || typeof cfg !== 'object') continue;
      const label = typeof cfg.label === 'string' ? cfg.label.trim() : '';
      if (!label) continue;
      const modelVal = cfg.modelOrAlias?.choice?.value ?? cfg.modelOrAlias?.model;
      if (modelVal !== undefined && modelVal !== null) {
        map.set(String(modelVal), label);
      }
      if (typeof cfg.modelId === 'string' && cfg.modelId.trim()) {
        map.set(cfg.modelId.trim(), label);
      }
    }
    return map;
  }

  function normalizeQuotaSummaryPayload(raw) {
    const root = raw?.response && typeof raw.response === 'object' ? raw.response : raw && typeof raw === 'object' ? raw : {};
    const groups = Array.isArray(root.groups)
      ? root.groups
          .filter((g) => g && typeof g === 'object')
          .map((g) => ({
            displayName: typeof g.displayName === 'string' ? g.displayName : '',
            description: typeof g.description === 'string' ? g.description : '',
            buckets: Array.isArray(g.buckets)
              ? g.buckets
                  .filter((b) => b && typeof b === 'object')
                  .map((b) => {
                    const out = {
                      bucketId: typeof b.bucketId === 'string' ? b.bucketId : '',
                      displayName: typeof b.displayName === 'string' ? b.displayName : '',
                      description: typeof b.description === 'string' ? b.description : '',
                      disabled: b.disabled === true,
                    };
                    if (typeof b.window === 'string') out.window = b.window;
                    if (b.remaining && typeof b.remaining === 'object') {
                      if (b.remaining.case === 'remainingFraction' && b.remaining.value !== undefined) {
                        out.remainingFraction = Number(b.remaining.value);
                      } else if (b.remaining.case === 'remainingAmount' && b.remaining.value !== undefined) {
                        out.remainingAmount = numStr(b.remaining.value);
                      } else {
                        if (b.remaining.remainingFraction !== undefined) {
                          out.remainingFraction = Number(b.remaining.remainingFraction);
                        }
                        if (b.remaining.remainingAmount !== undefined) {
                          out.remainingAmount = numStr(b.remaining.remainingAmount);
                        }
                      }
                    }
                    if (b.remainingFraction !== undefined) out.remainingFraction = Number(b.remainingFraction);
                    if (b.remainingAmount !== undefined) out.remainingAmount = numStr(b.remainingAmount);
                    const iso = protoTimestampToIso(b.resetTime ?? b.resetAt);
                    if (iso) out.resetTime = iso;
                    return out;
                  })
              : [],
          }))
      : [];
    return { response: { groups } };
  }

  function fallbackQuotaFromUserStatus(user, core) {
    const configs = user?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
    if (!Array.isArray(configs) || !configs.length || typeof core?.quotaMetrics !== 'function') return [];
    const groups = new Map();
    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const qi = cfg?.quotaInfo;
      if (!qi || typeof qi !== 'object') continue;
      const rawFrac = qi.remainingFraction ?? qi.remaining?.remainingFraction ?? qi.remaining;
      const fracNum =
        typeof rawFrac === 'number' || (typeof rawFrac === 'string' && rawFrac.trim() !== '')
          ? Number(rawFrac)
          : NaN;
      if (!Number.isFinite(fracNum) || fracNum < 0 || fracNum > 1) continue;
      const label = String(cfg.label || cfg.displayName || cfg.modelOrAlias?.model || cfg.model || cfg.id || '').trim();
      const modelId = String(cfg.modelOrAlias?.model || cfg.model || cfg.id || '').trim();
      const hay = `${label} ${modelId}`.toLowerCase();
      let family = 'model';
      let displayName = label || modelId || 'Quota Pool';
      if (/argon|wtu/.test(hay)) {
        family = 'gemini-argon';
        displayName = 'Gemini (Argon)';
      } else if (/claude|anthropic|gpt|openai|\bo[134]\b/.test(hay)) {
        family = 'claude';
        displayName = 'Claude / GPT';
      } else if (/gemini|google|carbon|hydrogen/.test(hay)) {
        family = 'gemini';
        displayName = 'Gemini';
      } else if (modelId || label) {
        family = (modelId || label).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'model';
      }
      const winKey = typeof qi.window === 'string' && /week|7d|7_days/i.test(qi.window) ? 'weekly' : '5h';
      const resetTime = protoTimestampToIso(qi.resetTime ?? qi.resetAt);
      const bucket = {
        bucketId: `${family}-${winKey}`,
        window: winKey,
        remainingFraction: fracNum,
        ...(qi.remainingAmount !== undefined ? { remainingAmount: numStr(qi.remainingAmount) } : {}),
        ...(resetTime ? { resetTime } : {}),
        disabled: qi.disabled === true,
        description: displayName,
      };
      let g = groups.get(family);
      if (!g) {
        g = { displayName, description: '', buckets: new Map() };
        groups.set(family, g);
      }
      const prev = g.buckets.get(winKey);
      if (!prev || fracNum < prev.remainingFraction) {
        g.buckets.set(winKey, bucket);
      }
    }
    if (!groups.size) return [];
    return core.quotaMetrics({
      groups: [...groups.values()].map((g) => ({
        displayName: g.displayName,
        description: g.description,
        buckets: [...g.buckets.values()],
      })),
    });
  }

  function hasUsableQuotaPool(groups) {
    return (
      Array.isArray(groups) &&
      groups.some((g) => g?.windows && (g.windows['5h']?.available || g.windows.weekly?.available))
    );
  }

  async function refreshQuotaIfNeeded(ls, force = false) {
    const now = Date.now();
    const core = getCore();
    if (!force && quotaCache && now - quotaAt < QUOTA_TTL_MS) {
      return quotaCache;
    }
    if (quotaPending) return quotaPending;

    const myEpoch = sessionEpoch;
    quotaPending = (async () => {
      if (!userStatusCache || force) {
        try {
          rpcCalls += 1;
          const us = await ls.getUserStatus({});
          if (myEpoch !== sessionEpoch) return quotaCache || [];
          userStatusCache = us;
          modelLabelMap = extractModelLabelMap(us);
          quotaScopeHash = hashScopeEmail(us?.userStatus?.email);
        } catch {}
      }

      let groups = [];
      if (typeof ls.retrieveUserQuotaSummary === 'function') {
        const allowForce = force && now - quotaForceAt >= QUOTA_FORCE_COOLDOWN_MS;
        if (allowForce) quotaForceAt = now;
        try {
          rpcCalls += 1;
          const rawQuota = await ls.retrieveUserQuotaSummary(allowForce ? { forceRefresh: true } : {});
          if (myEpoch !== sessionEpoch) return quotaCache || [];
          const normalized = normalizeQuotaSummaryPayload(rawQuota);
          if (typeof core?.quotaMetrics === 'function') {
            groups = core.quotaMetrics(normalized, Date.now());
          }
        } catch {}
      }

      if (!hasUsableQuotaPool(groups) && userStatusCache) {
        const fallback = fallbackQuotaFromUserStatus(userStatusCache, core);
        if (hasUsableQuotaPool(fallback)) groups = fallback;
      }

      if (Array.isArray(groups)) {
        quotaCache = groups;
        quotaAt = Date.now();
      }
      return quotaCache || [];
    })().finally(() => {
      quotaPending = null;
    });
    return quotaPending;
  }

  function projectTrajectory(raw, cascadeId, liveState) {
    const traj = raw?.trajectory && typeof raw.trajectory === 'object' ? raw.trajectory : {};
    const rawSteps = Array.isArray(traj.steps) ? traj.steps : [];
    const rawGms = Array.isArray(traj.generatorMetadata) ? traj.generatorMetadata : [];

    const steps = rawSteps.map((s) => {
      const stepCase =
        typeof s?.stepCase === 'string'
          ? s.stepCase
          : typeof s?.step?.case === 'string'
            ? s.step.case
            : '';
      let typeStr = typeof s?.type === 'string' && s.type ? s.type : '';
      if (!typeStr && stepCase) typeStr = `CORTEX_STEP_TYPE_${camelToUpperSnake(stepCase)}`;
      if (!typeStr && s?.type !== undefined) typeStr = `CORTEX_STEP_TYPE_${String(s.type)}`;

      const m = s?.metadata && typeof s.metadata === 'object' ? s.metadata : {};
      const normMeta = {};
      const createdAt = protoTimestampToIso(m.createdAt);
      const startedAt = protoTimestampToIso(m.startedAt);
      const completedAt = protoTimestampToIso(m.completedAt);
      if (createdAt) normMeta.createdAt = createdAt;
      if (startedAt) normMeta.startedAt = startedAt;
      if (completedAt) normMeta.completedAt = completedAt;
      if (m.hasToolCall || m.toolCall) normMeta.toolCall = { id: '1' };

      const out = { type: typeStr, metadata: normMeta };
      const st = normalizeStepStatus(s?.status);
      if (st) out.status = st;

      const sv = s?.step && typeof s.step === 'object' ? s.step.value : null;
      if (stepCase === 'plannerResponse' || s?.hasToolCalls || s?.plannerResponse) {
        const pr = s?.plannerResponse || sv;
        const hasCalls = Boolean(s?.hasToolCalls || (Array.isArray(pr?.toolCalls) && pr.toolCalls.length > 0));
        const hasResp = Boolean(
          s?.hasResponseText || (typeof pr?.response === 'string' && pr.response.trim().length > 0)
        );
        if (hasCalls || hasResp) {
          out.plannerResponse = {
            toolCalls: hasCalls ? [{}] : [],
            response: hasResp ? 'x' : '',
          };
        }
      }

      const inv = s?.invokeSubagent || (stepCase === 'invokeSubagent' ? sv : null);
      if (inv && typeof inv === 'object') {
        const cid =
          typeof inv.conversationId === 'string' && GUID_RE.test(inv.conversationId)
            ? inv.conversationId.toLowerCase()
            : null;
        const resIds = Array.isArray(inv.results)
          ? inv.results
              .map((r) =>
                typeof r?.conversationId === 'string' && GUID_RE.test(r.conversationId)
                  ? { conversationId: r.conversationId.toLowerCase() }
                  : null
              )
              .filter(Boolean)
          : [];
        if (cid || resIds.length) {
          out.invokeSubagent = {
            ...(cid ? { conversationId: cid } : {}),
            ...(resIds.length ? { results: resIds } : {}),
          };
        }
      }

      const cp = s?.checkpoint || (stepCase === 'checkpoint' ? sv : null);
      if (cp && typeof cp === 'object') {
        const cpIdx = cp.checkpointIndex !== undefined && cp.checkpointIndex !== null ? Number(cp.checkpointIndex) : undefined;
        const incStart =
          cp.includedStepIndexStart !== undefined && cp.includedStepIndexStart !== null
            ? Number(cp.includedStepIndexStart)
            : undefined;
        const incEnd =
          cp.includedStepIndexEnd !== undefined && cp.includedStepIndexEnd !== null
            ? Number(cp.includedStepIndexEnd)
            : undefined;
        const explicitSumTok =
          cp.summaryTokens !== undefined && cp.summaryTokens !== null ? Number(cp.summaryTokens) : undefined;
        const computedSumTok =
          estimateTextTokens(cp.userIntent) +
          estimateTextTokens(cp.sessionSummary) +
          estimateTextTokens(cp.codeChangeSummary) +
          estimateTextTokens(cp.memorySummary);
        const summaryTokens =
          Number.isSafeInteger(explicitSumTok) && explicitSumTok > 0
            ? explicitSumTok
            : computedSumTok > 0
              ? computedSumTok
              : undefined;
        const cpCw = cp.contextWindowMetadata && typeof cp.contextWindowMetadata === 'object' ? cp.contextWindowMetadata : null;
        const cpCwEst = cpCw ? numVal(cpCw.estimatedTokensUsed ?? cpCw.tokenBreakdown?.totalTokens) : undefined;
        const cpCwMax = cpCw ? numVal(cpCw.maxContextTokens) : undefined;
        out.checkpoint = {
          ...(Number.isSafeInteger(cpIdx) && cpIdx >= 0 ? { checkpointIndex: cpIdx } : {}),
          intentOnly: cp.intentOnly === true,
          ...(Number.isSafeInteger(incStart) && incStart >= 0 ? { includedStepIndexStart: incStart } : {}),
          ...(Number.isSafeInteger(incEnd) && incEnd >= 0 ? { includedStepIndexEnd: incEnd } : {}),
          ...(cp.renderLatestCheckpoint !== undefined ? { renderLatestCheckpoint: Boolean(cp.renderLatestCheckpoint) } : {}),
          ...(cp.modelSummarizationFailed !== undefined
            ? { modelSummarizationFailed: Boolean(cp.modelSummarizationFailed) }
            : {}),
          ...(cp.usedFallbackSummary !== undefined ? { usedFallbackSummary: Boolean(cp.usedFallbackSummary) } : {}),
          ...(summaryTokens !== undefined ? { summaryTokens } : {}),
          ...(cpCwEst !== undefined && cpCwEst >= 0
            ? {
                contextWindowMetadata: {
                  estimatedTokensUsed: cpCwEst,
                  ...(cpCwMax !== undefined && cpCwMax > 0 ? { maxContextTokens: cpCwMax } : {}),
                },
              }
            : {}),
        };
      }

      return out;
    });

    const generatorMetadata = [];
    for (let i = 0; i < rawGms.length; i++) {
      const g = rawGms[i];
      if (!g || typeof g !== 'object') continue;
      const cm = g.chatModel || (g.metadata?.case === 'chatModel' ? g.metadata.value : null);
      const u = cm && typeof cm === 'object' && cm.usage && typeof cm.usage === 'object' ? cm.usage : null;
      if (!u) continue;

      const modelKey = cm.model != null ? String(cm.model) : u.model != null ? String(u.model) : '';
      const displayName =
        (typeof cm.modelDisplayName === 'string' && cm.modelDisplayName.trim()) ||
        (modelKey && modelLabelMap.get(modelKey)) ||
        (typeof cm.responseModel === 'string' && modelLabelMap.get(cm.responseModel)) ||
        '';
      const provider = normalizeApiProvider(u.apiProvider, {
        modelDisplayName: displayName,
        responseModel: cm.responseModel,
        responseModelFull: cm.responseModelFull,
        customMetadata: cm.customMetadata,
      });

      const normUsage = {
        model: numVal(u.model) ?? u.model,
        inputTokens: numStr(u.inputTokens),
        outputTokens: numStr(u.outputTokens),
        apiProvider: provider,
        ...(u.thinkingOutputTokens !== undefined ? { thinkingOutputTokens: numStr(u.thinkingOutputTokens) } : {}),
        ...(u.responseOutputTokens !== undefined ? { responseOutputTokens: numStr(u.responseOutputTokens) } : {}),
        ...(u.cacheWriteTokens !== undefined ? { cacheWriteTokens: numStr(u.cacheWriteTokens) } : {}),
        ...(u.cacheReadTokens !== undefined ? { cacheReadTokens: numStr(u.cacheReadTokens) } : {}),
        ...(typeof u.messageId === 'string' && u.messageId ? { messageId: u.messageId } : {}),
        ...(typeof u.responseId === 'string' && u.responseId ? { responseId: u.responseId } : {}),
      };

      const retryInfos = Array.isArray(cm.retryInfos)
        ? cm.retryInfos
            .filter((ri) => ri && ri.usage && typeof ri.usage === 'object')
            .map((ri) => ({
              usage: {
                outputTokens: numStr(ri.usage.outputTokens),
                ...(ri.usage.responseOutputTokens !== undefined
                  ? { responseOutputTokens: numStr(ri.usage.responseOutputTokens) }
                  : {}),
                ...(ri.usage.thinkingOutputTokens !== undefined
                  ? { thinkingOutputTokens: numStr(ri.usage.thinkingOutputTokens) }
                  : {}),
              },
            }))
        : [];

      const csm = cm.chatStartMetadata && typeof cm.chatStartMetadata === 'object' ? cm.chatStartMetadata : null;
      const cw = csm?.contextWindowMetadata && typeof csm.contextWindowMetadata === 'object' ? csm.contextWindowMetadata : null;
      const csmCreated = protoTimestampToIso(csm?.createdAt);
      const csmStartIdx = numVal(csm?.startStepIndex);
      const csmCpIdx = numVal(csm?.checkpointIndex);
      const csmStepsCov = numVal(csm?.stepsCoveredByCheckpoint);
      const chatStartMetadata = csm
        ? {
            ...(csmCreated ? { createdAt: csmCreated } : {}),
            ...(csmStartIdx !== undefined && csmStartIdx >= 0 ? { startStepIndex: csmStartIdx } : {}),
            ...(csmCpIdx !== undefined && csmCpIdx >= 0 ? { checkpointIndex: csmCpIdx } : {}),
            ...(csmStepsCov !== undefined && csmStepsCov >= 0 ? { stepsCoveredByCheckpoint: csmStepsCov } : {}),
            ...(cw
              ? {
                  contextWindowMetadata: {
                    estimatedTokensUsed: numVal(cw.estimatedTokensUsed ?? cw.tokenBreakdown?.totalTokens),
                    maxContextTokens: numVal(cw.maxContextTokens),
                  },
                }
              : {}),
          }
        : undefined;

      const ttft = protoDurationToObject(cm.timeToFirstToken);
      const streamDur = protoDurationToObject(cm.streamingDuration);
      const stepIndices = Array.isArray(g.stepIndices)
        ? g.stepIndices.map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0)
        : [];

      generatorMetadata.push({
        stepIndices,
        chatModel: {
          model: numVal(cm.model) ?? cm.model,
          usage: normUsage,
          ...(displayName ? { modelDisplayName: displayName } : {}),
          ...(typeof cm.responseModel === 'string' && cm.responseModel ? { responseModel: cm.responseModel } : {}),
          ...(typeof cm.responseModelFull === 'string' && cm.responseModelFull
            ? { responseModelFull: cm.responseModelFull }
            : {}),
          ...(retryInfos.length ? { retryInfos } : {}),
          ...(chatStartMetadata ? { chatStartMetadata } : {}),
          ...(ttft !== undefined ? { timeToFirstToken: ttft } : {}),
          ...(streamDur !== undefined ? { streamingDuration: streamDur } : {}),
        },
      });
    }

    const rawStatus = raw?.status;
    const status =
      typeof rawStatus === 'string' && rawStatus
        ? rawStatus
        : rawStatus !== undefined && rawStatus !== null
          ? `CASCADE_RUN_STATUS_${String(rawStatus)}`
          : null;
    const numSteps = numVal(raw?.numTotalSteps);
    const numGm = numVal(raw?.numTotalGeneratorMetadata);
    const contextWindowUsage =
      liveState?.contextWindowUsage || normalizeContextWindowUsage(raw?.contextWindowUsage ?? traj?.contextWindowUsage);
    const compactedAtStepIndices =
      liveState?.compactedAtStepIndices ||
      normalizeCompactedIndices(raw?.compactedAtStepIndices ?? raw?.compactionInfo ?? traj?.compactedAtStepIndices ?? traj?.compactionInfo);

    const lastStep = rawSteps.length > 0 ? rawSteps[rawSteps.length - 1] : null;
    const lastMeta = lastStep?.metadata || {};
    const lastGm = rawGms.length > 0 ? rawGms[rawGms.length - 1] : null;
    const lastCm = lastGm && ((lastGm.metadata?.case === 'chatModel' && lastGm.metadata.value) || lastGm.chatModel);
    const lastUsage = lastCm?.usage;
    const lastStepSig = [
      status ?? '',
      rawSteps.length,
      numGm ?? generatorMetadata.length,
      (lastStep?.step?.case || '') +
        ':' +
        (normalizeStepStatus(lastStep?.status) || '') +
        ':' +
        (protoTimestampToIso(lastMeta.completedAt) || '') +
        ':' +
        (protoTimestampToIso(lastMeta.startedAt) || '') +
        ':' +
        (protoTimestampToIso(lastMeta.createdAt) || ''),
      lastUsage ? `${numStr(lastUsage.inputTokens) || ''}:${numStr(lastUsage.outputTokens) || ''}` : '',
      contextWindowUsage
        ? `${contextWindowUsage.estimatedTokensUsed}:${contextWindowUsage.maxContextTokens ?? ''}:${
            contextWindowUsage.estimatedAfterCompaction ? 1 : 0
          }:${contextWindowUsage.lastStepIndex ?? ''}`
        : '',
      compactedAtStepIndices
        ? `${compactedAtStepIndices.length}:${compactedAtStepIndices[compactedAtStepIndices.length - 1]}`
        : '',
    ].join('|');

    return {
      status,
      numTotalSteps: numSteps !== undefined && numSteps >= 0 ? numSteps : steps.length,
      numTotalGeneratorMetadata: numGm !== undefined && numGm >= 0 ? numGm : generatorMetadata.length,
      lastStepSig,
      ...(contextWindowUsage ? { contextWindowUsage } : {}),
      ...(compactedAtStepIndices ? { compactedAtStepIndices } : {}),
      trajectory: {
        cascadeId: String(traj.cascadeId || cascadeId || '').toLowerCase(),
        steps,
        generatorMetadata,
      },
    };
  }

  function resolveActiveCascadeId(input, mgr, store) {
    const reqCid = typeof input?.conversationId === 'string' ? input.conversationId.trim() : '';
    if (GUID_RE.test(reqCid)) return reqCid.toLowerCase();

    if (doc) {
      const convEl = safeCall(() => doc.querySelector('[data-testid="conversation-view"]'));
      const attrOnView = convEl?.getAttribute?.('data-cascade-id');
      if (attrOnView && GUID_RE.test(attrOnView)) return attrOnView.toLowerCase();
      const innerAttrEl = safeCall(() => (convEl || doc).querySelector('[data-cascade-id]'));
      const innerCid = innerAttrEl?.getAttribute?.('data-cascade-id');
      if (innerCid && GUID_RE.test(innerCid)) return innerCid.toLowerCase();
    }

    const loc = win?.location;
    const hrefMatch =
      (typeof loc?.pathname === 'string' && loc.pathname.match(URL_GUID_RE)) ||
      (typeof loc?.href === 'string' && (loc.href.match(URL_GUID_RE) || loc.href.match(QUERY_GUID_RE)));
    if (hrefMatch && GUID_RE.test(hrefMatch[1])) return hrefMatch[1].toLowerCase();

    if (store) {
      const st = safeCall(() => store.getState());
      const cs = st?.conversation?.convoState;
      for (const cand of [
        cs?.cascadeId,
        cs?.conversationId,
        cs?.id,
        st?.conversation?.activeCascadeId,
        st?.conversation?.currentCascadeId,
      ]) {
        if (typeof cand === 'string' && GUID_RE.test(cand)) return cand.toLowerCase();
      }
    }

    if (mgr && typeof mgr.getAgentStates === 'function') {
      const states = safeCall(() => mgr.getAgentStates());
      const entries =
        states instanceof Map
          ? [...states.entries()]
          : states && typeof states === 'object'
            ? Object.entries(states)
            : [];
      let fallbackId = null;
      for (let i = 0; i < entries.length; i++) {
        const [k, prov] = entries[i];
        const st = prov && typeof prov.getState === 'function' ? safeCall(() => prov.getState()) : prov;
        const cid =
          (typeof st?.cascadeId === 'string' && GUID_RE.test(st.cascadeId) && st.cascadeId) ||
          (typeof k === 'string' && GUID_RE.test(k) && k) ||
          '';
        if (!cid) continue;
        if (!fallbackId) fallbackId = cid.toLowerCase();
        if (/2|RUNNING|GENERATING|IN_PROGRESS/i.test(String(st?.status || ''))) {
          return cid.toLowerCase();
        }
      }
      if (fallbackId) return fallbackId;
    }

    return null;
  }

  function setBoundedCache(map, key, val) {
    map.delete(key);
    map.set(key, val);
    while (map.size > MAX_CACHE_ENTRIES) {
      map.delete(map.keys().next().value);
    }
  }

  async function computeSubagentTaskUsage(ls, core, parentId, normTraj, parentSpeed) {
    if (typeof core?.delegatedIds !== 'function') return null;
    const ids = core.delegatedIds(parentId, normTraj, {}).slice(0, MAX_SUBAGENTS);
    if (!ids.length) return null;

    const now = Date.now();
    const ownTotal = Number(parentSpeed?.tokens?.totalTokens ?? 0);
    let subTotal = 0;
    let loadedSubagents = 0;

    for (let i = 0; i < ids.length; i++) {
      const subId = ids[i];
      let cached = subCache.get(subId);
      if (!cached || now - cached.at >= SUB_TTL_MS) {
        try {
          rpcCalls += 1;
          const rawSub = await ls.getCascadeTrajectory({ cascadeId: subId });
          const projSub = projectTrajectory(rawSub, subId, null);
          const subMetrics = core.trajectoryMetrics(projSub);
          const tok = Number(subMetrics?.tokens?.totalTokens ?? 0);
          cached = { at: Date.now(), tokens: Number.isFinite(tok) && tok >= 0 ? tok : 0 };
          setBoundedCache(subCache, subId, cached);
          loadedSubagents += 1;
          subTotal += cached.tokens;
        } catch {
          if (cached) {
            loadedSubagents += 1;
            subTotal += cached.tokens;
          }
        }
      } else {
        loadedSubagents += 1;
        subTotal += cached.tokens;
      }
    }

    return {
      own: { totalTokens: ownTotal },
      delegated: { totalTokens: subTotal },
      total: { totalTokens: ownTotal + subTotal },
      ownTokens: ownTotal,
      subagentTokens: subTotal,
      subagents: ids.length,
      loadedSubagents,
      state: loadedSubagents === ids.length ? 'ready' : 'partial',
      complete: loadedSubagents === ids.length,
    };
  }

  async function fetchSessionMetrics(ls, mgr, cascadeId, force = false) {
    const core = getCore();
    if (!core || typeof core.trajectoryMetrics !== 'function' || !cascadeId) return null;

    const now = Date.now();
    const cached = trajCache.get(cascadeId);
    if (!force && cached && now - cached.at < TRAJ_TTL_MS) {
      return cached;
    }

    if (!force && trajInflight.has(cascadeId)) {
      return trajInflight.get(cascadeId);
    }

    const myEpoch = sessionEpoch;
    const p = (async () => {
      rpcCalls += 1;
      const rawTraj = await ls.getCascadeTrajectory({ cascadeId });
      if (myEpoch !== sessionEpoch) return null;
      const liveState = readLiveAgentState(mgr, cascadeId);
      const projected = projectTrajectory(rawTraj, cascadeId, liveState);
      const speed = core.trajectoryMetrics(projected);
      const taskUsage = await computeSubagentTaskUsage(ls, core, cascadeId, projected, speed);
      if (taskUsage) speed.taskUsage = taskUsage;
      const entry = {
        at: Date.now(),
        sig: projected.lastStepSig,
        speed,
      };
      setBoundedCache(trajCache, cascadeId, entry);
      return entry;
    })().finally(() => {
      if (trajInflight.get(cascadeId) === p) trajInflight.delete(cascadeId);
    });

    trajInflight.set(cascadeId, p);
    return p;
  }

  function readDomModelFallback() {
    if (!doc) return '';
    const el = safeCall(() => doc.querySelector('[data-testid="model-selector-trigger"]'));
    return (el?.getAttribute?.('aria-label') || el?.textContent || '').trim();
  }

  async function fetchSnapshot(input = {}) {
    const core = getCore();
    lastFetchAt = Date.now();

    let internals = scanReactInternals(false);
    if (!internals.ls) {
      return {
        connection: 'offline',
        transport: 'renderer-proxy',
        error: 'renderer_ls_unavailable',
        quotaContext: quotaScopeHash,
        groups: quotaCache || [],
        speed: null,
        conversations: [],
      };
    }

    const runWithInternals = async (ctx) => {
      const groups = await refreshQuotaIfNeeded(ctx.ls, Boolean(input?.force || input?.quotaRefresh));
      const cascadeId = resolveActiveCascadeId(input, ctx.mgr, ctx.store);
      let sessionEntry = null;
      let sessionErr = null;
      if (cascadeId) {
        try {
          sessionEntry = await fetchSessionMetrics(
            ctx.ls,
            ctx.mgr,
            cascadeId,
            Boolean(input?.force || input?.freshContext)
          );
        } catch (err) {
          sessionErr = String(err?.message || err);
        }
      }

      const domModel = readDomModelFallback();
      const speed = sessionEntry?.speed
        ? sessionEntry.speed
        : domModel
          ? {
              model: domModel,
              tps: null,
              latestTps: null,
              ttftSeconds: null,
              rounds: 0,
              cache: { hitRate: null, totalTokens: 0 },
              context: {
                model: domModel,
                usedTokens: 0,
                maxTokens: 512000,
                usedFraction: 0,
                sampledAt: new Date().toISOString(),
              },
            }
          : null;

      const sig = `${cascadeId || ''}|${sessionEntry?.sig || ''}|${quotaAt}|${groups.length}`;
      if (
        !input?.force &&
        !input?.freshContext &&
        !input?.quotaRefresh &&
        typeof input?.lastSig === 'string' &&
        input.lastSig &&
        input.lastSig === sig &&
        (!input?.quotaContext || input.quotaContext === quotaScopeHash)
      ) {
        return {
          unchanged: true,
          sig,
          quotaContext: quotaScopeHash,
          transport: 'renderer-proxy',
        };
      }

      return {
        connection: 'live',
        transport: 'renderer-proxy',
        error: null,
        sessionError: sessionErr,
        sig,
        serverTime: new Date().toISOString(),
        quotaContext: quotaScopeHash,
        quotaUpdatedAt: quotaAt ? new Date(quotaAt).toISOString() : null,
        groups: Array.isArray(groups) ? groups : [],
        speed,
        conversations: [],
        source: 'Antigravity Web RPC',
      };
    };

    try {
      return await runWithInternals(internals);
    } catch {
      clearCachedInternals();
      internals = scanReactInternals(true);
      if (!internals.ls) {
        return {
          connection: quotaCache ? 'stale' : 'offline',
          transport: 'renderer-proxy',
          error: 'renderer_ls_unavailable',
          quotaContext: quotaScopeHash,
          groups: quotaCache || [],
          speed: null,
          conversations: [],
        };
      }
      try {
        return await runWithInternals(internals);
      } catch (err) {
        return {
          connection: quotaCache ? 'stale' : 'offline',
          transport: 'renderer-proxy',
          error: String(err?.message || err),
          quotaContext: quotaScopeHash,
          groups: quotaCache || [],
          speed: null,
          conversations: [],
        };
      }
    }
  }

  function install() {
    installed = true;
    if (!metricsBridgeFn) {
      metricsBridgeFn = (rawJson) => {
        if (!installed) return;
        let payload = null;
        try {
          payload = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
        } catch {
          return;
        }
        const id = payload?.id;
        const input = payload?.input && typeof payload.input === 'object' ? payload.input : {};
        const epochAtCall = sessionEpoch;
        void fetchSnapshot(input).then((snap) => {
          if (!installed || epochAtCall !== sessionEpoch) return;
          const resolveFn = win.__agPrismMetricsResolve || root.__agPrismMetricsResolve;
          if (typeof resolveFn === 'function') {
            safeCall(() => resolveFn(id, snap));
          }
        });
      };
    }
    try {
      root.__agPrismMetricsCall = metricsBridgeFn;
    } catch {}
    try {
      if (win && win !== root) win.__agPrismMetricsCall = metricsBridgeFn;
    } catch {}
    return true;
  }

  function reset() {
    installed = false;
    sessionEpoch += 1;
    quotaCache = null;
    quotaAt = 0;
    quotaForceAt = 0;
    quotaPending = null;
    userStatusCache = null;
    modelLabelMap.clear();
    quotaScopeHash = 'local';
    trajCache.clear();
    trajInflight.clear();
    subCache.clear();
    clearCachedInternals();
    try {
      if (root.__agPrismMetricsCall === metricsBridgeFn) delete root.__agPrismMetricsCall;
    } catch {}
    try {
      if (win && win.__agPrismMetricsCall === metricsBridgeFn) delete win.__agPrismMetricsCall;
    } catch {}
  }

  function getDebugState() {
    const ls = unwrapWeak(cachedLsRef);
    const mgr = unwrapWeak(cachedMgrRef);
    const store = unwrapWeak(cachedStoreRef);
    return {
      installed,
      rpcCalls,
      lastFetchAt,
      hasLs: isLs(ls),
      hasMgr: isAgentMgr(mgr),
      hasStore: isReduxStore(store),
      quotaGroups: Array.isArray(quotaCache) ? quotaCache.length : 0,
      cachedSessions: trajCache.size,
      hasCore: Boolean(getCore()),
    };
  }

  const providerApi = {
    install,
    reset,
    fetchSnapshot,
    scanReactInternals,
    projectTrajectory,
    getDebugState,
  };

  try {
    root.__agPrismWebTelemetryProvider = providerApi;
  } catch {}
  try {
    if (win && win !== root) win.__agPrismWebTelemetryProvider = providerApi;
  } catch {}
})(typeof globalThis !== 'undefined' ? globalThis : window);
