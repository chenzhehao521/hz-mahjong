'use strict';
/**
 * 联机层：单房间、房主权威、空位人机
 * - 房主跑原有牌局逻辑
 * - 客人只收状态、在轮到自己时回传操作
 */
(function () {
  const NET = {
    active: false,
    ws: null,
    id: null,
    seat: 0,
    isHost: false,
    humanSeats: new Set([0]),
    room: null,
    _remoteWait: null,
    _lastViewKey: ''
  };
  window.NET = NET;

  function wsUrl() {
    const q = new URLSearchParams(location.search).get('ws');
    if (q) return q;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    if (location.port && location.port !== '80' && location.port !== '443') {
      return `${proto}//${location.hostname}:${location.port}/ws`;
    }
    // file:// 或未走联机服时，默认连本机 3000
    if (!location.port || location.protocol === 'file:') {
      return 'ws://127.0.0.1:3000/ws';
    }
    return `${proto}//${location.host}/ws`;
  }

  function send(msg) {
    if (NET.ws && NET.ws.readyState === 1) NET.ws.send(JSON.stringify(msg));
  }

  function isRemoteHuman(seat) {
    return NET.active && NET.isHost && NET.humanSeats.has(seat) && seat !== 0;
  }

  function awaitRemote(seat, prompt) {
    return new Promise(resolve => {
      NET._remoteWait = { seat, prompt, resolve };
      pushState(prompt);
    });
  }

  function resolveRemote(action) {
    if (!NET._remoteWait) return;
    const w = NET._remoteWait;
    NET._remoteWait = null;
    w.resolve(action);
  }

  /* ========== 快照（房主 → 客人） ========== */
  function buildView(prompt) {
    const views = {};
    for (const seat of NET.humanSeats) {
      if (seat === 0) continue;
      views[seat] = {
        seat,
        names: SEATNAMES.slice(),
        scores: G.scores.slice(),
        careerNet: (G.careerNet || [0, 0, 0, 0]).slice(),
        dealer: G.dealer,
        round: G.round,
        matchNo: G.matchNo || 1,
        wallCnt: G.wall.length,
        phase: G.phase,
        turn: G.turn,
        piao: G.piao,
        lastDrawn: seat === G.turn ? G.lastDrawn : -1,
        hand: G.hands[seat].slice(),
        melds: G.melds.map(ms => ms.map(m => ({ type: m.type, tiles: m.tiles.slice() }))),
        discards: G.discards.map(d => d.slice()),
        handCounts: G.hands.map(h => h.length),
        prompt: prompt && prompt.seat === seat ? prompt : null,
        modal: null
      };
    }
    return views;
  }

  function pushState(prompt) {
    if (!NET.active || !NET.isHost) return;
    send({ type: 'state', view: buildView(prompt || (NET._remoteWait && NET._remoteWait.prompt)) });
  }

  /* ========== 客人渲染 ========== */
  function ensureGuestUI() {
    if (document.getElementById('guestBar')) return;
    const bar = document.createElement('div');
    bar.id = 'guestBar';
    bar.innerHTML = `
      <div id="guestHint">等待房主开始…</div>
      <div id="guestHand"></div>
      <div id="guestActions"></div>
      <div id="guestMeta"></div>`;
    document.body.appendChild(bar);
    const css = document.createElement('style');
    css.textContent = `
      #guestBar{display:none;position:fixed;left:0;right:0;bottom:0;z-index:40;background:#fff;border-top:4px solid #111;padding:12px 16px 16px;box-shadow:0 -6px 0 #111}
      body.guest-mode #app{filter:none}
      body.guest-mode #bottom{display:none}
      body.guest-mode #guestBar{display:block}
      #guestHint{font-weight:900;font-size:16px;margin-bottom:8px;color:#c0392b}
      #guestHand{display:flex;flex-wrap:wrap;gap:5px;justify-content:center;min-height:80px}
      #guestActions{display:flex;gap:10px;justify-content:center;margin-top:10px;flex-wrap:wrap}
      #guestMeta{margin-top:8px;text-align:center;font-size:12px;font-weight:700}
      #guestBar .tile{width:48px;height:68px;font-size:13px}
    `;
    document.head.appendChild(css);
  }

  function renderGuest(view) {
    ensureGuestUI();
    document.body.classList.add('guest-mode');
    // 同步公共桌面信息
    SEATNAMES.forEach((_, i) => { if (view.names[i]) SEATNAMES[i] = view.names[i]; });
    G.scores = view.scores.slice();
    G.careerNet = (view.careerNet || [0, 0, 0, 0]).slice();
    G.dealer = view.dealer;
    G.round = view.round;
    G.matchNo = view.matchNo;
    G.phase = view.phase === 'p_act' || view.phase === 'p_discard' ? 'busy' : view.phase;
    G.turn = view.turn;
    G.piao = view.piao;
    G.discards = view.discards.map(d => d.slice());
    G.melds = view.melds.map(ms => ms.map(m => ({ type: m.type, tiles: m.tiles.slice(), from: 0 })));
    G.hands = [0, 1, 2, 3].map(i => (i === view.seat ? view.hand.slice() : []));
    G.wall = Array(view.wallCnt || 0).fill(0);
    G.lastDrawn = view.lastDrawn;
    try { renderAll(); } catch (e) { console.warn(e); }

    // 对手只显示牌背数量（客人看不到别人手牌）
    for (let s = 1; s <= 3; s++) {
      const el = document.getElementById('opp-' + s);
      if (!el) continue;
      el.querySelector('.backs').innerHTML =
        Array(view.handCounts[s] || 0).fill('<div class="backtile"></div>').join('');
    }
    // 座位 0 若不是自己，顶栏「你」那一侧也不露出真牌
    if (view.seat !== 0) {
      const handEl0 = document.getElementById('hand');
      if (handEl0) {
        handEl0.innerHTML = Array(view.handCounts[0] || 0).fill('<div class="backtile" style="width:54px;height:76px"></div>').join('');
      }
    }

    const hint = document.getElementById('guestHint');
    const handEl = document.getElementById('guestHand');
    const actEl = document.getElementById('guestActions');
    const meta = document.getElementById('guestMeta');
    meta.textContent = `你是 ${view.names[view.seat] || ('座位' + (view.seat + 1))} · 本副分 ${view.scores[view.seat]} · 余牌 ${view.wallCnt}`;

    const canAct = !!(view.prompt && (view.prompt.kind === 'discard' || view.prompt.kind === 'act' || view.prompt.kind === 'claim'));
    hint.textContent = canAct
      ? (view.prompt.kind === 'claim' ? '可以吃碰杠/胡，请选择' : '轮到你了，点击手牌打出')
      : (view.phase === 'over' ? '本局结束，等待房主' : '等待其他玩家…');

    const hand = view.hand.slice().sort((a, b) => a - b);
    let drawn = null;
    if (canAct && view.prompt.kind !== 'claim' && view.lastDrawn >= 0) {
      const di = hand.lastIndexOf(view.lastDrawn);
      if (di >= 0) drawn = hand.splice(di, 1)[0];
    }
    handEl.innerHTML = hand.map(c =>
      `<div class="tile ${canAct && view.prompt.kind !== 'claim' ? '' : 'noglow'}" data-code="${c}">${tileFace(c)}</div>`
    ).join('') + (drawn !== null
      ? `<div class="tile drawn ${canAct ? '' : 'noglow'}" data-code="${drawn}">${tileFace(drawn)}</div>` : '');

    if (canAct && view.prompt.kind !== 'claim') {
      handEl.querySelectorAll('.tile').forEach(el => {
        el.onclick = () => send({ type: 'action', action: { t: 'discard', code: +el.dataset.code } });
      });
    }

    actEl.innerHTML = '';
    if (view.prompt && view.prompt.options && view.prompt.options.length) {
      view.prompt.options.forEach(o => {
        const b = document.createElement('button');
        b.className = 'abtn ' + (o.cls || o.t || '');
        b.textContent = o.label;
        b.onclick = () => send({ type: 'action', action: o });
        actEl.appendChild(b);
      });
    }
  }

  /* ========== 房主：远程座位回合 ========== */
  async function remoteHumanTurn(seat) {
    while (true) {
      const hand = G.hands[seat];
      const opts = [];
      if (canWinFull(hand, G.melds[seat].length)) opts.push({ t: 'hu-self', label: '胡', cls: 'hu' });
      if (G.cfg.gang && (!G.piao || G.piao.seat === seat)) {
        const ag = findAngang(seat), bg = findBugang(seat);
        if (ag !== null && G.wall.length > 0) opts.push({ t: 'angang', code: ag, label: '暗杠', cls: 'gang' });
        if (bg !== null && G.wall.length > 0) opts.push({ t: 'bugang', code: bg, label: '补杠', cls: 'gang' });
      }
      const prompt = { seat, kind: opts.length ? 'act' : 'discard', options: opts };
      setPhase('busy');
      G.turn = seat;
      renderAll();
      toast(SEATNAMES[seat] + ' 思考中…');
      const c = await awaitRemote(seat, prompt);
      if (c.t === 'hu-self') return endRound({ winner: seat, self: true, tile: G.lastDrawn });
      if (c.t === 'angang' || c.t === 'bugang') {
        applyGang(seat, c.t, c.code);
        renderAll(); await sleep(400);
        if (G.wall.length === 0) return endRound(null);
        const t = G.wall.pop();
        G.hands[seat].push(t); G.lastDrawn = t;
        G.lastAction = { type: 'gang', seat };
        pushState();
        continue;
      }
      if (c.t === 'discard' && hand.includes(c.code)) {
        return handleDiscard(seat, c.code);
      }
      toast('请选择有效操作');
    }
  }

  async function remoteDiscardOnly(seat) {
    G.lastDrawn = -1;
    setPhase('busy');
    G.turn = seat;
    renderAll();
    const c = await awaitRemote(seat, { seat, kind: 'discard', options: [] });
    if (c.t === 'discard' && G.hands[seat].includes(c.code)) {
      return handleDiscard(seat, c.code);
    }
    // 兜底：乱点则 AI 出
    return handleDiscard(seat, aiChooseDiscard(seat));
  }

  async function remoteClaim(seat, code, discarder) {
    const opts = [];
    if (G.cfg.ron && canWinFull([...G.hands[seat], code], G.melds[seat].length)) {
      opts.push({ t: 'hu', label: '胡', cls: 'hu' });
    }
    if (code !== JOKER) {
      const n = G.hands[seat].filter(x => x === code).length;
      if (G.cfg.gang && n >= 3 && G.wall.length > 0) opts.push({ t: 'gang', label: '杠', cls: 'gang' });
      if (G.cfg.peng && n >= 2) opts.push({ t: 'pong', label: '碰', cls: 'peng' });
      if (G.cfg.chi && discarder === (seat + 3) % 4) {
        for (const cb of chiCombos(seat, code)) {
          opts.push({ t: 'chi', tiles: cb, label: '吃 ' + tileText(cb[0]) + '·' + tileText(cb[1]), cls: 'chi' });
        }
      }
    }
    opts.push({ t: 'pass', label: '过', cls: 'pass' });
    if (opts.length === 1) return { t: 'pass' };
    return awaitRemote(seat, { seat, kind: 'claim', options: opts });
  }

  /* ========== 挂钩原游戏 ========== */
  let hooksInstalled = false;
  function installHooks() {
    if (hooksInstalled) return;
    hooksInstalled = true;

    const _aiTurn = aiTurn;
    aiTurn = async function (seat) {
      if (isRemoteHuman(seat)) return remoteHumanTurn(seat);
      return _aiTurn(seat);
    };

    const _aiDiscardOnly = aiDiscardOnly;
    aiDiscardOnly = async function (seat) {
      if (isRemoteHuman(seat)) return remoteDiscardOnly(seat);
      return _aiDiscardOnly(seat);
    };

    const _renderAll = renderAll;
    renderAll = function () {
      _renderAll();
      if (NET.active && NET.isHost) pushState();
    };

    handleDiscard = async function (seat, code) {
      return patchedHandleDiscard(seat, code);
    };
  }

  async function patchedHandleDiscard(seat, code) {
    // 复制自原 handleDiscard，仅改 AI 响应段以支持远程玩家
    G.lastAction = null;
    G.gangChain = null;
    const hand = G.hands[seat];
    hand.splice(hand.indexOf(code), 1);
    G.discards[seat].push(code);
    G.lastDiscard = { seat, code };
    setPhase('busy');
    if (code === JOKER) {
      if (G.cfg.piao) {
        if (G.piao && G.piao.seat === seat) G.piao.count = Math.min(G.piao.count + 1, 3);
        else G.piao = { seat, count: 1, beforeGang: G.hadGang[seat] };
      }
      sfxPiao();
      renderAll();
      const pc = G.piao ? G.piao.count : 0;
      toast('【财飘】' + SEATNAMES[seat] + ' 打出财神！' + (G.cfg.piao && pc > 0 ? '×' + pc : ''));
    } else {
      sfxDiscard();
      renderAll();
      toast(SEATNAMES[seat] + ' 打出 ' + tileText(code));
    }
    await sleep(aiMs());
    if (G.piao) {
      await sleep(250);
      return beginTurn((seat + 1) % 4);
    }
    if (G.cfg.ron) {
      for (let k = 1; k <= 3; k++) {
        const s = (seat + k) % 4;
        if (canWinFull([...G.hands[s], code], G.melds[s].length)) {
          if (s === 0 || isRemoteHuman(s)) {
            // 交给玩家/远程选择流程
          } else {
            await sleep(300);
            return endRound({ winner: s, self: false, discarder: seat, tile: code });
          }
        }
      }
    }
    if (seat !== 0) {
      const popts = playerDiscardOptions(seat, code);
      if (popts.length > 1 || (popts.length === 1 && popts[0].t !== 'pass')) {
        renderActions(popts);
        const c = await awaitChoice();
        if (c.t === 'hu') return endRound({ winner: 0, self: false, discarder: seat, tile: code });
        if (c.t === 'gang' || c.t === 'pong') {
          applyClaim(0, c, code); renderAll(); await sleep(700);
          if (c.t === 'gang') {
            if (G.wall.length === 0) return endRound(null);
            const t = G.wall.pop(); G.hands[0].push(t); G.lastDrawn = t;
            G.lastAction = { type: 'gang', seat: 0 }; renderAll();
            return playerActLoop();
          }
          return playerDiscardLoop();
        }
        if (c.t === 'chi') {
          applyClaim(0, c, code); renderAll(); await sleep(500);
          return playerDiscardLoop();
        }
      }
    }
    // 3) 其他座位碰/杠（远程真人询问，否则 AI）
    for (let k = 1; k <= 3; k++) {
      const s = (seat + k) % 4;
      if (s === 0) continue;
      if (code === JOKER) continue;
      if (isRemoteHuman(s)) {
        const c = await remoteClaim(s, code, seat);
        if (c.t === 'hu') return endRound({ winner: s, self: false, discarder: seat, tile: code });
        if (c.t === 'gang' || c.t === 'pong') {
          applyClaim(s, c, code); renderAll(); await sleep(aiMs() + 150);
          if (c.t === 'gang') {
            if (G.wall.length === 0) return endRound(null);
            const t = G.wall.pop(); G.hands[s].push(t); G.lastDrawn = t;
            G.lastAction = { type: 'gang', seat: s }; renderAll(); await sleep(400);
            return aiTurn(s);
          }
          return aiDiscardOnly(s);
        }
        if (c.t === 'chi') {
          applyClaim(s, c, code); renderAll(); await sleep(aiMs() + 100);
          return aiDiscardOnly(s);
        }
        continue;
      }
      const cnt = G.hands[s].filter(x => x === code).length;
      if (G.cfg.gang && cnt >= 3 && G.wall.length > 0) {
        applyClaim(s, { t: 'gang' }, code); renderAll(); await sleep(aiMs() + 150);
        if (G.wall.length === 0) return endRound(null);
        const t = G.wall.pop(); G.hands[s].push(t); G.lastDrawn = t;
        G.lastAction = { type: 'gang', seat: s }; renderAll(); await sleep(400);
        return aiTurn(s);
      }
      if (G.cfg.peng && cnt >= 2) {
        applyClaim(s, { t: 'pong' }, code); renderAll(); await sleep(aiMs() + 150);
        return aiDiscardOnly(s);
      }
    }
    const nx = (seat + 1) % 4;
    if (G.cfg.chi && nx !== 0 && code < 27) {
      if (isRemoteHuman(nx)) {
        const c = await remoteClaim(nx, code, seat);
        if (c.t === 'chi') {
          applyClaim(nx, c, code); renderAll(); await sleep(aiMs() + 100);
          return aiDiscardOnly(nx);
        }
      } else if (aiWantsChi(nx, code)) {
        const cb = chiCombos(nx, code)[0];
        applyClaim(nx, { t: 'chi', tiles: cb }, code); renderAll(); await sleep(aiMs() + 100);
        return aiDiscardOnly(nx);
      }
    }
    await sleep(300);
    return beginTurn(nx);
  }

  /* ========== 大厅 ========== */
  function showLobby() {
    let el = document.getElementById('onlineLobby');
    if (!el) {
      el = document.createElement('div');
      el.id = 'onlineLobby';
      el.className = 'overlay';
      el.innerHTML = `
        <div class="panel startPanel" style="max-width:520px">
          <h2>房间联机</h2>
          <div class="tag">单房间 · 空位人机补位</div>
          <div class="setrow"><label>昵称</label><input id="olName" maxlength="8" placeholder="你的名字" style="font:inherit;font-weight:900;padding:6px 10px;border:3px solid #111;background:#ffe66d;width:180px"></div>
          <div id="olStatus" class="setnote">未连接</div>
          <div id="olShare" class="contractNote" style="word-break:break-all"></div>
          <div id="olPlayers" class="rulelist" style="min-height:72px;margin:10px 0"></div>
          <div class="btnrow">
            <button class="bigbtn" id="olJoin">加入房间</button>
            <button class="bigbtn alt" id="olStart" style="display:none">开始（空位人机）</button>
          </div>
          <p class="setnote">同一链接即可。1～4 人都能开；人不够的座位自动人机。</p>
          <button class="tbtn" id="olSolo" style="margin-top:10px;width:100%">返回单机</button>
        </div>`;
      document.body.appendChild(el);
      document.getElementById('olJoin').onclick = joinRoom;
      document.getElementById('olStart').onclick = () => send({ type: 'start' });
      document.getElementById('olSolo').onclick = () => {
        el.style.display = 'none';
        document.getElementById('startOverlay').style.display = 'flex';
      };
      const saved = localStorage.getItem('mj_ol_name') || '';
      document.getElementById('olName').value = saved;
      fillShare();
    }
    el.style.display = 'flex';
    document.getElementById('startOverlay').style.display = 'none';
    fillShare();
  }

  async function fillShare() {
    const box = document.getElementById('olShare');
    if (!box) return;
    let data = {};
    try {
      const r = await fetch('/api/share');
      if (r.ok) data = await r.json();
    } catch (e) {}
    const here = location.href.split('?')[0] + '?online=1';
    const links = data.public ? [data.public] : ((data.lan && data.lan.length) ? data.lan : [here]);
    const title = data.public ? '发给朋友（任意网络，复制这个）' : '发给朋友（同一 WiFi）';
    box.innerHTML = '<b>' + title + '</b><br>' + links.map(u =>
      `<div style="margin-top:6px">${u}</div>`
    ).join('') +
      `<button class="tbtn" id="olCopy" style="margin-top:8px">复制链接</button>`;
    const btn = document.getElementById('olCopy');
    if (btn) btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(links[0]);
        toast('链接已复制');
      } catch (e) {
        toast('请手动复制上面的链接');
      }
    };
  }

  function renderLobbyPlayers() {
    const box = document.getElementById('olPlayers');
    const st = document.getElementById('olStatus');
    const startBtn = document.getElementById('olStart');
    if (!box) return;
    if (!NET.room) {
      box.textContent = '';
      return;
    }
    const r = NET.room;
    st.textContent = r.started ? '牌局进行中' : `已入座 ${r.players.length}/4 · 空位将为人机`;
    box.innerHTML = [0, 1, 2, 3].map(s => {
      const p = r.players.find(x => x.seat === s);
      if (!p) return `· 座位${s + 1}：<b>人机</b>`;
      return `· 座位${s + 1}：<b>${p.name}</b>${p.isHost ? '（房主）' : ''}${p.id === NET.id ? ' ←你' : ''}`;
    }).join('<br>');
    startBtn.style.display = NET.isHost && !r.started ? 'block' : 'none';
  }

  function joinRoom() {
    const name = document.getElementById('olName').value.trim() || '玩家';
    localStorage.setItem('mj_ol_name', name);
    const st = document.getElementById('olStatus');
    st.textContent = '连接中… ' + wsUrl();
    if (NET.ws) try { NET.ws.close(); } catch (e) {}
    const ws = new WebSocket(wsUrl());
    NET.ws = ws;
    ws.onopen = () => {
      st.textContent = '已连接，加入房间…';
      send({ type: 'join', name });
    };
    ws.onclose = () => {
      st.textContent = '连接断开';
      if (NET.active && !NET.isHost) toast('与房主断开');
    };
    ws.onerror = () => { st.textContent = '连接失败：请先启动 server（npm start）'; };
    ws.onmessage = ev => onMsg(JSON.parse(ev.data));
  }

  function onMsg(msg) {
    if (msg.type === 'error') {
      toast(msg.text);
      const st = document.getElementById('olStatus');
      if (st) st.textContent = msg.text;
      return;
    }
    if (msg.type === 'you') {
      NET.id = msg.id;
      NET.seat = msg.seat;
      NET.isHost = msg.isHost;
      return;
    }
    if (msg.type === 'room') {
      NET.room = msg.room;
      renderLobbyPlayers();
      return;
    }
    if (msg.type === 'toast') {
      toast(msg.text);
      return;
    }
    if (msg.type === 'start') {
      NET.active = true;
      NET.humanSeats = new Set(msg.humanSeats);
      NET.room = msg.room;
      document.getElementById('onlineLobby').style.display = 'none';
      // 写入座位名
      const aiNames = ['人机甲', '人机乙', '人机丙', '人机丁'];
      [0, 1, 2, 3].forEach(s => { SEATNAMES[s] = aiNames[s]; });
      msg.room.players.forEach(p => { SEATNAMES[p.seat] = p.name; });

      if (NET.isHost) {
        installHooks();
        toast('你是房主 · 空位已用人机补齐');
        if (typeof startGame === 'function') startGame();
        else {
          document.getElementById('startOverlay').style.display = 'none';
          startRound();
        }
        pushState();
      } else {
        ensureGuestUI();
        document.body.classList.add('guest-mode');
        document.getElementById('startOverlay').style.display = 'none';
        toast('已入座，等待牌局同步…');
      }
      return;
    }
    if (msg.type === 'state') {
      if (NET.isHost) return;
      const view = msg.view && msg.view[NET.seat];
      if (view) renderGuest(view);
      return;
    }
    if (msg.type === 'action') {
      if (!NET.isHost) return;
      if (NET._remoteWait && NET._remoteWait.seat === msg.seat) {
        resolveRemote(msg.action || { t: 'pass' });
      }
      return;
    }
    if (msg.type === 'peer-left') {
      if (NET.isHost && msg.seat != null) {
        NET.humanSeats.delete(msg.seat);
        if (NET._remoteWait && NET._remoteWait.seat === msg.seat) {
          resolveRemote({ t: 'pass' });
        }
        toast('座位' + (msg.seat + 1) + ' 改为人机');
      }
    }
  }

  // 入口：顶栏加按钮 + 自动显示大厅（?online=1）
  function boot() {
    const btn = document.createElement('button');
    btn.className = 'tbtn';
    btn.textContent = '联机';
    btn.onclick = showLobby;
    const bar = document.getElementById('topbar');
    if (bar) bar.insertBefore(btn, bar.querySelector('.spacer')?.nextSibling || bar.lastChild);

    // 开始页加联机入口
    const start = document.getElementById('startOverlay');
    if (start) {
      const panel = start.querySelector('.panel');
      if (panel && !document.getElementById('olEntry')) {
        const b = document.createElement('button');
        b.id = 'olEntry';
        b.className = 'bigbtn alt';
        b.style.marginTop = '10px';
        b.textContent = '房间联机（人机补位）';
        b.onclick = showLobby;
        panel.appendChild(b);
      }
    }

    if (location.search.indexOf('online') >= 0) showLobby();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
