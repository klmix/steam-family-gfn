// ==UserScript==
// @name         Steam Family → GeForce NOW
// @namespace    https://github.com/klmix/steam-family-gfn
// @version      1.3.0
// @description  Reads the games shared with you through Steam Families and adds them to your GeForce NOW library.
// @author       klmix
// @license      MIT
// @homepageURL  https://github.com/klmix/steam-family-gfn
// @supportURL   https://github.com/klmix/steam-family-gfn/issues
// @match        https://store.steampowered.com/*
// @match        https://play.geforcenow.com/*
// @run-at       document-start
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      api.steampowered.com
// @connect      static.nvidiagrid.net
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

  const KEY_GAMES = 'sfgfn_games';
  const KEY_META = 'sfgfn_meta';
  const KEY_RESULTS = 'sfgfn_results';
  const KEY_PREFETCH = 'sfgfn_prefetch';
  const KEY_PUBLIC = 'sfgfn_publiclist';
  const PUBLIC_LIST_URL = 'https://static.nvidiagrid.net/supported-public-game-list/locales/gfnpc-en-US.json';

  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'style') n.style.cssText = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const k of kids) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return n;
  }

  function normTitle(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[™®©]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[’'`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function cleanSearchTerm(s) {
    return String(s || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  }

  function download(name, text, type = 'application/json') {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a);
    a.click();
    a.remove();
  }

  const PANEL_CSS = `
    .sfgfn{position:fixed;right:16px;bottom:16px;z-index:2147483646;width:380px;max-width:calc(100vw - 32px);
      font:13px/1.4 system-ui,Segoe UI,Arial,sans-serif;color:#e8e8e8;background:#1b1d21;border:1px solid #3a3d44;
      border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.5);overflow:hidden}
    .sfgfn header{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#24272d;cursor:pointer;user-select:none}
    .sfgfn header b{flex:1;font-size:13px}
    .sfgfn .body{padding:12px;display:flex;flex-direction:column;gap:10px}
    .sfgfn.min .body{display:none}
    .sfgfn button{font:inherit;border:0;border-radius:6px;padding:7px 10px;cursor:pointer;background:#3a3d44;color:#fff}
    .sfgfn button.primary{background:#76b900;color:#111;font-weight:600}
    .sfgfn button:disabled{opacity:.45;cursor:default}
    .sfgfn .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
    .sfgfn .muted{color:#9aa0a6;font-size:12px}
    .sfgfn .ok{color:#8fd14f}.sfgfn .warn{color:#f0c050}.sfgfn .err{color:#ff7a7a}
    .sfgfn .log{max-height:240px;overflow:auto;background:#121316;border-radius:6px;padding:6px 8px;font:12px/1.45 Consolas,monospace}
    .sfgfn .log div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .sfgfn .bar{height:6px;background:#2c2f35;border-radius:3px;overflow:hidden}
    .sfgfn .bar i{display:block;height:100%;width:0;background:#76b900;transition:width .2s}
    .sfgfn textarea{width:100%;box-sizing:border-box;height:90px;background:#121316;color:#ddd;border:1px solid #3a3d44;border-radius:6px;font:12px Consolas,monospace}
    .sfgfn label{display:flex;gap:6px;align-items:center}
  `;

  function makePanel(title, startMinimized = false) {
    const style = el('style', {}, PANEL_CSS);
    const root = el('div', { class: 'sfgfn' + (startMinimized ? ' min' : '') });
    const body = el('div', { class: 'body' });
    const header = el('header', {}, el('b', {}, title), el('span', { class: 'muted' }, startMinimized ? '+' : '–'));
    header.addEventListener('click', () => {
      root.classList.toggle('min');
      header.lastChild.textContent = root.classList.contains('min') ? '+' : '–';
    });
    root.append(header, body);
    document.documentElement.append(style, root);
    return { root, body };
  }

  function steamSide() {
    const { body } = makePanel('Steam Family → GeForce NOW', GM_getValue(KEY_GAMES, []).length > 0);
    const status = el('div', { class: 'muted' });
    const includeOwn = el('input', { type: 'checkbox' });
    const btn = el('button', { class: 'primary' }, 'Read family library');
    const dl = el('button', {}, 'Download list (.json)');
    const gfnLink = el('a', { href: 'https://play.geforcenow.com/mall/', target: '_blank', style: 'color:#76b900' }, 'Open GeForce NOW →');

    body.append(
      el('div', {}, 'Reads every game shared with you through Steam Families and saves the list for the GeForce NOW side of this script.'),
      el('label', {}, includeOwn, 'Also include games I own myself'),
      el('div', { class: 'row' }, btn, dl),
      status,
      gfnLink
    );

    const showSaved = () => {
      const games = GM_getValue(KEY_GAMES, []);
      const meta = GM_getValue(KEY_META, null);
      dl.disabled = !games.length;
      if (meta && games.length) {
        status.textContent = `Saved ${games.length} games (read ${new Date(meta.fetchedAt).toLocaleString()}).`;
      } else {
        status.textContent = 'Nothing saved yet. You must be signed in to the Steam store.';
      }
    };
    showSaved();

    dl.addEventListener('click', () => {
      download('steam-family-games.json', JSON.stringify(GM_getValue(KEY_GAMES, []), null, 2));
    });

    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        status.className = 'muted';
        status.textContent = 'Getting Steam web token…';
        const token = await getSteamToken();
        const steamid = steamIdFromJwt(token);

        status.textContent = 'Looking up your family group…';
        const fam = await steamApi('IFamilyGroupsService/GetFamilyGroupForUser/v1/', { access_token: token });
        const familyId = fam?.response?.family_groupid;
        if (!familyId || familyId === '0') throw new Error('You are not in a Steam Family (no family_groupid returned).');

        status.textContent = 'Reading shared library…';
        const lib = await steamApi('IFamilyGroupsService/GetSharedLibraryApps/v1/', {
          access_token: token,
          family_groupid: familyId,
          include_own: 'true',
          include_excluded: 'false',
          include_free: 'false',
          include_non_games: 'false',
          language: 'english',
          ...(steamid ? { steamid } : {}),
        });
        const apps = lib?.response?.apps;
        if (!Array.isArray(apps)) throw new Error('Unexpected response from GetSharedLibraryApps.');

        const games = apps
          .filter((a) => !a.exclude_reason)
          .map((a) => {
            const owners = (a.owner_steamids || []).map(String);
            return { appid: Number(a.appid), name: a.name || `App ${a.appid}`, owners, own: !!steamid && owners.includes(String(steamid)) };
          })
          .filter((g) => includeOwn.checked || !g.own)
          .sort((a, b) => a.name.localeCompare(b.name));

        GM_setValue(KEY_GAMES, games);
        GM_setValue(KEY_META, { fetchedAt: Date.now(), steamid, familyId, includeOwn: includeOwn.checked });
        showSaved();
        status.className = 'ok';
        status.textContent += ' Now open GeForce NOW.';
      } catch (e) {
        status.className = 'err';
        status.textContent = 'Failed: ' + (e && e.message ? e.message : e);
      } finally {
        btn.disabled = false;
      }
    });
  }

  async function getSteamToken() {
    try {
      const r = await fetch('/pointssummary/ajaxgetasyncconfig', { credentials: 'include' });
      const j = await r.json();
      if (j?.data?.webapi_token) return j.data.webapi_token;
    } catch (_) {}
    const cfg = document.getElementById('application_config');
    const raw = cfg && cfg.getAttribute('data-loyalty_webapi_token');
    if (raw) {
      try { return JSON.parse(raw); } catch (_) { return raw.replace(/"/g, ''); }
    }
    throw new Error('Could not get a Steam web token. Are you signed in to store.steampowered.com?');
  }

  function steamIdFromJwt(jwt) {
    try {
      const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return String(JSON.parse(atob(part)).sub || '');
    } catch (_) {
      return '';
    }
  }

  function steamApi(path, params) {
    const url = 'https://api.steampowered.com/' + path + '?' + new URLSearchParams(params);
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        onload: (r) => {
          if (r.status !== 200) return reject(new Error(`Steam API ${path} → HTTP ${r.status}`));
          try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(e); }
        },
        onerror: () => reject(new Error(`Steam API ${path} → network error`)),
      });
    });
  }

  function gfnSide() {
    const W = unsafeWindow;
    const LCARS_DEFAULT = 'https://apps.gxn.nvidia.com/graphql';

    const known = {
      searchHash: 'ea1b5e417c95ceb5c7d6a65aa4613a417ed80b1a8d6a8c26b6953846da1fc513',
      listHash: '5ae1cfe2e04debdcd81279b5559313abab7d9cfa3ac9d9c048e969b3d445dcb9',
      appDataHash: 'cf8b620dfd03617017ba7c858cee65197e1ace5180e41be194b39227227ced63',
      addMutation:
        'mutation AddOwnedVariant($cmsId: String!, $locale: String!) {\n  addOwnedVariant(language: $locale, variantId: $cmsId) {\n    app {\n      id\n    }\n  }\n}',
    };

    const session = { url: null, headers: null, vpcId: null, locale: null, huId: null, at: 0 };
    let refreshStatus = null;

    function captureFrom(url, headers) {
      if (!url || !/\/graphql/.test(url)) return;
      let u;
      try { u = new URL(url, location.href); } catch (_) { return; }
      const isLcars = u.hostname === 'apps.gxn.nvidia.com' || u.searchParams.has('requestType');
      if (!isLcars) return;
      try {
        const vars = u.searchParams.get('variables');
        if (vars) {
          const v = JSON.parse(vars);
          if (v.vpcId) session.vpcId = v.vpcId;
          if (v.locale) session.locale = v.locale;
        }
        if (u.searchParams.get('huId')) session.huId = u.searchParams.get('huId');
      } catch (_) {}
      const auth = headers && Object.keys(headers).find((k) => k.toLowerCase() === 'authorization');
      if (auth && /^GFNJWT\s/i.test(headers[auth])) {
        session.url = u.origin + u.pathname;
        session.headers = { ...headers };
        session.at = Date.now();
        if (refreshStatus) refreshStatus();
      }
    }

    const XP = W.XMLHttpRequest.prototype;
    const oOpen = XP.open, oSet = XP.setRequestHeader, oSend = XP.send;
    XP.open = function (m, url) { this.__sfUrl = String(url); this.__sfH = {}; return oOpen.apply(this, arguments); };
    XP.setRequestHeader = function (k, v) { if (this.__sfH) this.__sfH[k] = v; return oSet.apply(this, arguments); };
    XP.send = function () { try { captureFrom(this.__sfUrl, this.__sfH); } catch (_) {} return oSend.apply(this, arguments); };

    const pageFetch = W.fetch.bind(W);
    W.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        const h = {};
        const src = (init && init.headers) || (input && typeof input !== 'string' && input.headers);
        if (src) {
          if (typeof src.forEach === 'function' && !Array.isArray(src)) src.forEach((v, k) => (h[k] = v));
          else if (Array.isArray(src)) src.forEach(([k, v]) => (h[k] = v));
          else Object.assign(h, src);
        }
        captureFrom(url, h);
      } catch (_) {}
      return pageFetch(input, init);
    };

    async function loadHashesFromBundle() {
      try {
        const s = [...document.scripts].map((x) => x.src).find((x) => /\/main\.[0-9a-f]+\.js$/.test(x));
        if (!s) return;
        const t = await (await pageFetch(s)).text();
        const m1 = t.match(/AppsWithSearch:"([0-9a-f]{64})"/);
        const m2 = t.match(/AppDataForAppId:"([0-9a-f]{64})"/);
        const m3 = t.match(/AddOwnedVariant:"(mutation AddOwnedVariant[^"]*)"/);
        const m4 = t.match(/AppsWithoutSearch:"([0-9a-f]{64})"/);
        if (m1) known.searchHash = m1[1];
        if (m4) known.listHash = m4[1];
        if (m2) known.appDataHash = m2[1];
        if (m3) known.addMutation = JSON.parse('"' + m3[1] + '"');
      } catch (_) {}
    }

    function gqlHeaders(json) {
      const h = { ...session.headers };
      for (const k of Object.keys(h)) if (k.toLowerCase() === 'content-type') delete h[k];
      h['Content-Type'] = json ? 'application/json' : 'application/graphql';
      return h;
    }

    const pace = { delay: 400, min: 400, max: 6000 };
    let onBackoff = null;

    async function fetchWithRetry(url, init) {
      const waits = [10000, 10000, 15000, 20000, 30000, 60000];
      for (let attempt = 0; ; attempt++) {
        let r = null, netErr = null;
        try { r = await pageFetch(url, init); } catch (e) { netErr = e; }
        const retryable = netErr || r.status === 429 || r.status >= 500;
        if (!retryable) {
          pace.delay = Math.max(pace.min, Math.round(pace.delay * 0.9));
          return r;
        }
        if (attempt >= waits.length) {
          if (netErr) throw new Error('Network error (still rate-limited after several retries)');
          return r;
        }
        pace.delay = Math.min(pace.max, pace.delay * 2);
        const ra = r && Number(r.headers.get('Retry-After'));
        const wait = ra > 0 ? ra * 1000 : waits[attempt];
        if (onBackoff) onBackoff(wait, r ? `HTTP ${r.status}` : 'request blocked');
        await sleep(wait);
      }
    }

    async function gqlGet(requestType, hash, variables) {
      const p = new URLSearchParams({ requestType, extensions: JSON.stringify({ persistedQuery: { sha256Hash: hash } }) });
      if (session.huId) p.set('huId', session.huId);
      p.set('variables', JSON.stringify(variables));
      const r = await fetchWithRetry((session.url || LCARS_DEFAULT) + '?' + p, { headers: gqlHeaders(false) });
      const j = await r.json().catch(() => null);
      if (r.status === 401 || r.status === 403) throw new Error(`GFN said ${r.status} – reload the page to refresh your session`);
      if (!j || (j.errors && !j.data)) throw new Error('GFN query failed: ' + JSON.stringify(j && j.errors).slice(0, 200));
      return j.data;
    }

    async function gqlPost(query, variables) {
      const r = await fetchWithRetry(session.url || LCARS_DEFAULT, {
        method: 'POST',
        headers: gqlHeaders(true),
        body: JSON.stringify({ query, variables }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || j.errors) throw new Error(`GFN mutation failed (HTTP ${r.status}): ` + JSON.stringify(j && j.errors).slice(0, 200));
      return j.data;
    }

    function searchVars(term) {
      return {
        vpcId: session.vpcId || 'GFN-PC',
        locale: session.locale || 'en_US',
        sortString: 'itemMetadata.relevance:DESC,sortName:ASC',
        fetchCount: 10,
        cursor: '',
        searchString: term,
        filters: {},
      };
    }

    async function searchGfn(term) {
      const d = await gqlGet('apps', known.searchHash, searchVars(term));
      return (d && d.apps && d.apps.items) || [];
    }

    async function appData(ids) {
      if (!ids.length) return [];
      try {
        const d = await gqlGet('appMetaData', known.appDataHash, {
          vpcId: session.vpcId || 'GFN-PC',
          locale: session.locale || 'en_US',
          appIds: ids,
        });
        return (d && d.apps && d.apps.items) || [];
      } catch (_) {
        return [];
      }
    }

    const steamVariants = (app) => (app.variants || []).filter((v) => String(v.appStore || '').toUpperCase() === 'STEAM');
    const steamAppIdOf = (v) => {
      const m = String(v.storeUrl || '').match(/\/app\/(\d+)/);
      return m ? Number(m[1]) : null;
    };
    const isOwnedVariant = (v) => {
      const s = v && v.gfn && v.gfn.library && v.gfn.library.status;
      return !!s && s !== 'NOT_OWNED';
    };

    async function fetchOwnedLibrary(progress) {
      const apps = [];
      let cursor = '';
      let requests = 0;
      for (let page = 0; page < 50; page++) {
        const d = await gqlGet('apps', known.listHash, {
          vpcId: session.vpcId || 'GFN-PC',
          locale: session.locale || 'en_US',
          sortString: 'itemMetadata.relevance:DESC,sortName:ASC',
          fetchCount: 100,
          cursor,
          filters: { variants: { gfn: { library: { status: { notEquals: 'NOT_OWNED' } } } } },
        });
        requests++;
        const a = d && d.apps;
        const items = (a && a.items) || [];
        apps.push(...items);
        if (progress) progress(apps.length, a && a.pageInfo && a.pageInfo.totalCount);
        if (!items.length || !a.pageInfo || !a.pageInfo.hasNextPage || !a.pageInfo.endCursor) break;
        cursor = a.pageInfo.endCursor;
        await sleep(pace.delay);
      }

      const owned = { appids: new Set(), titles: new Set(), variantIds: new Set(), count: 0, requests };
      const steamOwnedApps = apps.filter((app) => steamVariants(app).some(isOwnedVariant));
      owned.count = steamOwnedApps.length;
      for (const app of steamOwnedApps) {
        owned.titles.add(normTitle(app.title));
        for (const v of steamVariants(app)) if (isOwnedVariant(v)) owned.variantIds.add(v.id);
      }

      const ids = steamOwnedApps.map((a) => a.id);
      for (let i = 0; i < ids.length; i += 20) {
        const details = await appData(ids.slice(i, i + 20));
        owned.requests++;
        for (const d of details) {
          for (const v of steamVariants(d)) {
            const id = steamAppIdOf(v);
            if (id && owned.variantIds.has(v.id)) owned.appids.add(id);
          }
        }
        await sleep(pace.delay);
      }
      return owned;
    }

    function loadPublicList() {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET',
          url: PUBLIC_LIST_URL,
          onload: (r) => {
            let arr = null;
            try { arr = JSON.parse(r.responseText); } catch (_) {}
            if (r.status !== 200 || !Array.isArray(arr)) return reject(new Error('HTTP ' + r.status));
            const byAppId = new Map();
            for (const e of arr) {
              const m = String(e.steamUrl || '').match(/\/app\/(\d+)/);
              if (m && String(e.store || '').toLowerCase() === 'steam') byAppId.set(Number(m[1]), { id: String(e.id), title: e.title });
            }
            if (!byAppId.size) return reject(new Error('list had no Steam games'));
            resolve(byAppId);
          },
          onerror: () => reject(new Error('network error')),
        });
      });
    }

    function ownedMatch(owned, game, prev) {
      if (!owned) return null;
      if (game.appid && owned.appids.has(game.appid)) return 'appid';
      if (prev && prev.variantId && owned.variantIds.has(prev.variantId)) return 'variant';
      if (owned.titles.has(normTitle(game.name))) return 'title';
      return null;
    }

    async function findOnGfn(game) {
      const terms = [cleanSearchTerm(game.name)];
      const cut = game.name.split(/\s[-–:]\s|:\s/)[0];
      if (cut && cut !== game.name) terms.push(cleanSearchTerm(cut));

      const want = normTitle(game.name);
      for (const term of terms) {
        const items = (await searchGfn(term)).filter((a) => steamVariants(a).length);
        if (!items.length) continue;

        const details = await appData(items.slice(0, 6).map((a) => a.id));
        for (const d of details) {
          const v = steamVariants(d).find((x) => steamAppIdOf(x) === game.appid);
          if (v) {
            const searchItem = items.find((a) => a.id === d.id);
            const sv = searchItem && steamVariants(searchItem).find((x) => x.id === v.id);
            return { app: d, variant: { ...v, gfn: (sv && sv.gfn) || v.gfn }, how: 'appid' };
          }
        }
        const hitDetail = (id) => details.find((d) => d.id === id);
        const provenOther = (id) => {
          const d = hitDetail(id);
          return !!game.appid && !!d && steamVariants(d).some((x) => steamAppIdOf(x));
        };

        const hit = items.find((a) => normTitle(a.title) === want);
        if (hit && !provenOther(hit.id)) {
          const vs = steamVariants(hit);
          if (vs.length === 1) return { app: hit, variant: vs[0], how: 'title' };
        }
      }
      return null;
    }

    function buildGfnPanel() {
      const { body } = makePanel('Steam Family → GeForce NOW');
      const sess = el('div', { class: 'muted' });
      const info = el('div', {});
      const bar = el('div', { class: 'bar' }, el('i'));
      const log = el('div', { class: 'log' });
      const dry = el('button', {}, 'Dry run');
      const go = el('button', { class: 'primary' }, 'Add all to library');
      const stop = el('button', {}, 'Stop');
      const retry = el('label', {}, el('input', { type: 'checkbox' }), 'Recheck games already done');
      const prefetchBox = el('input', { type: 'checkbox' });
      prefetchBox.checked = GM_getValue(KEY_PREFETCH, true);
      prefetchBox.addEventListener('change', () => GM_setValue(KEY_PREFETCH, prefetchBox.checked));
      const prefetch = el('label', {}, prefetchBox, 'Read my GFN library first (fewer requests)');
      const publicBox = el('input', { type: 'checkbox' });
      publicBox.checked = GM_getValue(KEY_PUBLIC, true);
      publicBox.addEventListener('change', () => GM_setValue(KEY_PUBLIC, publicBox.checked));
      const publicOpt = el('label', {}, publicBox, "Skip games not on NVIDIA's public GFN list");
      const exp = el('button', {}, 'Export report');
      const imp = el('button', {}, 'Paste list…');
      const ta = el('textarea', { placeholder: 'Paste the downloaded JSON, or one game name per line', style: 'display:none' });
      const impOk = el('button', { style: 'display:none' }, 'Use pasted list');
      stop.disabled = true;

      body.append(
        sess,
        info,
        el('div', { class: 'row' }, dry, go, stop),
        publicOpt,
        prefetch,
        retry,
        bar,
        log,
        el('div', { class: 'row' }, exp, imp, impOk),
        ta
      );

      let running = false;
      let stopFlag = false;

      const games = () => GM_getValue(KEY_GAMES, []);
      const results = () => GM_getValue(KEY_RESULTS, {});
      const keyOf = (g) => (g.appid ? String(g.appid) : 'n:' + normTitle(g.name));

      function line(text, cls) {
        const d = el('div', { class: cls || '' }, text);
        d.title = text;
        log.append(d);
        log.scrollTop = log.scrollHeight;
      }

      refreshStatus = () => {
        const ok = !!session.headers && !!session.vpcId;
        sess.className = ok ? 'ok' : 'warn';
        sess.textContent = ok
          ? `Signed-in GFN session detected (server region ${session.vpcId}).`
          : 'Waiting for a signed-in GFN session… sign in, then reload this page if this does not turn green.';
        const g = games(), r = results();
        const done = g.filter((x) => r[keyOf(x)] && ['added', 'owned'].includes(r[keyOf(x)].state)).length;
        info.textContent = g.length
          ? `${g.length} family games loaded · ${done} already in your GFN library.`
          : 'No list yet. Open store.steampowered.com and click "Read family library", or paste a list below.';
        go.disabled = dry.disabled = running || !ok || !g.length;
      };
      refreshStatus();
      setInterval(refreshStatus, 3000);

      imp.addEventListener('click', () => {
        const show = ta.style.display === 'none';
        ta.style.display = impOk.style.display = show ? '' : 'none';
      });
      impOk.addEventListener('click', () => {
        const parsed = parseList(ta.value);
        if (!parsed.length) return line('Could not read any games from the pasted text.', 'err');
        GM_setValue(KEY_GAMES, parsed);
        line(`Loaded ${parsed.length} games from pasted list.`, 'ok');
        ta.style.display = impOk.style.display = 'none';
        refreshStatus();
      });

      exp.addEventListener('click', () => {
        const r = results();
        const rows = games().map((g) => ({ appid: g.appid, name: g.name, ...(r[keyOf(g)] || { state: 'pending' }) }));
        download('gfn-family-sync-report.json', JSON.stringify(rows, null, 2));
      });

      onBackoff = (ms, why) => line(`… GeForce NOW is throttling (${why}), waiting ${Math.round(ms / 1000)}s and slowing down`, 'warn');

      stop.addEventListener('click', () => { stopFlag = true; line('Stopping after the current game…', 'warn'); });
      dry.addEventListener('click', () => run(true));
      go.addEventListener('click', () => run(false));

      async function run(dryRun) {
        if (running) return;
        running = true;
        stopFlag = false;
        stop.disabled = false;
        refreshStatus();
        log.textContent = '';
        await loadHashesFromBundle();

        const list = games();
        const res = results();
        const recheck = retry.querySelector('input').checked;
        const counts = { added: 0, owned: 0, missing: 0, error: 0, skipped: 0, wouldAdd: 0 };
        const alreadyDone = recheck ? 0 : list.filter((g) => res[keyOf(g)] && ['added', 'owned'].includes(res[keyOf(g)].state)).length;
        line(`${dryRun ? 'Dry run' : 'Adding'}: ${list.length} games` + (alreadyDone ? ` · skipping ${alreadyDone} already in your library from earlier runs` : ''), 'muted');

        let pub = null;
        if (publicBox.checked) {
          try {
            pub = await loadPublicList();
            const onList = list.filter((g) => g.appid && pub.has(g.appid)).length;
            const named = list.filter((g) => !g.appid).length;
            line(`NVIDIA's public list: ${onList} of your ${list.length - named} games are on GeForce NOW (1 request).`, 'ok');
          } catch (e) {
            pub = null;
            line(`Could not load NVIDIA's public list (${e.message || e}). Searching every game instead.`, 'warn');
          }
        }
        const direct = { agree: 0, disagree: 0, on: false };

        let owned = null;
        if (prefetchBox.checked) {
          line('Reading your GeForce NOW library…', 'muted');
          try {
            owned = await fetchOwnedLibrary((n, total) => {
              info.textContent = `Reading your GFN library: ${n}${total ? ' / ' + total : ''} games…`;
            });
            line(`Your GFN library has ${owned.count} Steam games (read in ${owned.requests} requests).`, 'ok');
          } catch (e) {
            owned = null;
            line(`Could not read your GFN library (${e.message || e}). Checking games one by one instead.`, 'warn');
          }
        }
        counts.library = 0;

        for (let i = 0; i < list.length && !stopFlag; i++) {
          const g = list[i];
          const k = keyOf(g);
          bar.firstChild.style.width = ((i + 1) / list.length) * 100 + '%';
          const prev = res[k];
          if (!recheck && prev && ['added', 'owned'].includes(prev.state)) { counts.skipped++; continue; }
          const via = ownedMatch(owned, g, prev);
          if (via) {
            res[k] = { ...(prev || {}), state: 'owned', how: 'library-' + via, at: Date.now() };
            counts.owned++;
            counts.library++;
            continue;
          }
          const pubEntry = pub && g.appid ? pub.get(g.appid) : null;
          if (pub && g.appid && !pubEntry) {
            res[k] = { state: 'missing', how: 'public-list', at: Date.now() };
            counts.missing++;
            counts.publicSkip = (counts.publicSkip || 0) + 1;
            continue;
          }
          const missingBefore = prev && prev.state === 'missing';
          if (!recheck && !dryRun && missingBefore && !pubEntry) { counts.skipped++; continue; }

          try {
            if (direct.on && pubEntry) {
              const base = { gfnTitle: pubEntry.title, variantId: pubEntry.id, how: 'public-list id', at: Date.now() };
              if (owned && owned.variantIds.has(pubEntry.id)) {
                res[k] = { state: 'owned', ...base };
                counts.owned++;
              } else if (dryRun) {
                counts.wouldAdd++;
                line(`+ ${g.name} → "${pubEntry.title}" (public list)`, 'warn');
              } else {
                await gqlPost(known.addMutation, { cmsId: pubEntry.id, locale: session.locale || 'en_US' });
                res[k] = { state: 'added', ...base };
                counts.added++;
                line(`+ ${g.name} – added`, 'ok');
              }
            } else {
              const m = await findOnGfn(g);
              if (!m) {
                res[k] = { state: 'missing', at: Date.now() };
                counts.missing++;
                line(`✗ ${g.name} – not on GeForce NOW (Steam)`, 'muted');
              } else {
                if (pubEntry && m.how === 'appid' && !direct.on) {
                  if (String(m.variant.id) === pubEntry.id) direct.agree++;
                  else direct.disagree++;
                  if (direct.agree >= 2 && !direct.disagree) {
                    direct.on = true;
                    line("NVIDIA's list uses the same game IDs as GeForce NOW, so the remaining games are added directly.", 'ok');
                  }
                }
                const status = m.variant.gfn && m.variant.gfn.library && m.variant.gfn.library.status;
                const base = { gfnTitle: m.app.title, variantId: m.variant.id, how: m.how, at: Date.now() };
                if (status && status !== 'NOT_OWNED') {
                  res[k] = { state: 'owned', ...base };
                  counts.owned++;
                  line(`✓ ${g.name} – already in library`, 'ok');
                } else if (dryRun) {
                  counts.wouldAdd++;
                  line(`+ ${g.name} → "${m.app.title}" (match by ${m.how})`, 'warn');
                } else {
                  await gqlPost(known.addMutation, { cmsId: m.variant.id, locale: session.locale || 'en_US' });
                  res[k] = { state: 'added', ...base };
                  counts.added++;
                  line(`+ ${g.name} – added`, 'ok');
                }
              }
            }
          } catch (e) {
            res[k] = { state: 'error', error: String(e.message || e), at: Date.now() };
            counts.error++;
            line(`! ${g.name} – ${e.message || e}`, 'err');
            if (direct.on && pubEntry && /mutation failed/.test(String(e.message))) {
              direct.on = false;
              direct.disagree++;
              line('Adding directly by public-list ID failed, so the script is back to searching each game.', 'warn');
            }
            if (/reload the page/.test(String(e.message))) { stopFlag = true; }
          }
          GM_setValue(KEY_RESULTS, res);
          await sleep(pace.delay);
        }

        line(
          dryRun
            ? `Done. Would add ${counts.wouldAdd}, already in library ${counts.owned}, not on GFN ${counts.missing}, errors ${counts.error}, skipped ${counts.skipped}.`
            : `Done. Added ${counts.added}, already in library ${counts.owned}, not on GFN ${counts.missing}, errors ${counts.error}, skipped ${counts.skipped}.`,
          'ok'
        );
        if (counts.publicSkip) line(`${counts.publicSkip} games aren't on NVIDIA's public list and were skipped without any GFN request.`, 'muted');
        if (counts.library) line(`${counts.library} of those were already in your GFN library and were skipped without searching.`, 'muted');
        if (counts.error) line(`${counts.error} game(s) hit errors. Run it again later to retry only those.`, 'warn');
        if (!dryRun && counts.added) line('Reload GeForce NOW to see the new games in your library.', 'muted');
        running = false;
        stop.disabled = true;
        refreshStatus();
      }
    }

    onReady(() => buildGfnPanel());

    function parseList(text) {
      const t = String(text || '').trim();
      if (!t) return [];
      try {
        const j = JSON.parse(t);
        const arr = Array.isArray(j) ? j : j.games || j.apps || [];
        return arr
          .map((x) => (x && typeof x === 'object' ? { appid: Number(x.appid) || 0, name: String(x.name || '') } : { appid: 0, name: String(x) }))
          .filter((x) => x.name.trim());
      } catch (_) {
        return t
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => ({ appid: 0, name: l }));
      }
    }
  }

  const host = location.hostname;
  if (host === 'store.steampowered.com') {
    onReady(steamSide);
  } else if (host === 'play.geforcenow.com') {
    gfnSide();
  }
})();
