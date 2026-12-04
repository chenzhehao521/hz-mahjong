const SUITS = ['万', '筒', '条']
const JOKER = 33
const FUNNY = ['杠开哥', '飘财神', '爆头王', '九万富翁', '听牌狂', '自摸手', '点炮户', '清一色', '七对子', '红中叔', '发财姐', '白板侠', '碰碰胡', '门清党', '吃两次', '三摊王', '连庄狂', '荒庄仙', '单吊将', '一条龙', '海底捞', '杠上花', '财神到', '东风叔', '南风姨', '西风哥', '北风弟', '八万哥', '五万妹', '中发白', '雀神候', '不听牌', '诈胡王', '过水侠', '上家克', '闲家代表', '双财飘', '平胡侠', '卡张仙', '边张党', '对对胡', '混一色', '字一色', '天胡梦', '补杠侠', '暗杠怪']
const MOOD = {
  bold: '大胆', careful: '谨慎', std: '稳健',
  reckless: '搏命', greedy: '贪胡', tight: '防守', gambler: '赌徒'
}
const START_SCORE = 50

function rnd(n) { return Math.floor(Math.random() * n) }
function tileText(c) {
  if (c < 27) return ((c % 9) + 1) + SUITS[(c / 9) | 0]
  if (c < 31) return ['东', '南', '西', '北'][c - 27]
  return ['中', '发', '白'][c - 31]
}
function tileKind(c) {
  if (c === JOKER) return 'joker'
  if (c < 9) return 'wan'
  if (c < 18) return 'tong'
  if (c < 27) return 'tiao'
  if (c === 31) return 'zhong'
  if (c === 32) return 'fa'
  return 'zi'
}

function canForm(cnt, jokers, sets, pair) {
  const memo = new Map()
  function rec(j, sets, pair) {
    let rem = 0
    for (let x = 0; x < 34; x++) rem += cnt[x]
    const need = sets * 3 + (pair ? 2 : 0)
    if (rem === 0) return j >= need
    if (rem > need || rem + j < need) return false
    const key = cnt.join('') + '|' + j + '|' + sets + '|' + (pair ? 1 : 0)
    if (memo.has(key)) return memo.get(key)
    let res = false
    let i = 0
    while (cnt[i] === 0) i++
    const suited = i < 27
    const r = i % 9
    const take = (idxs, dj, ns, np) => {
      if (j < dj) return false
      idxs.forEach(x => cnt[x]--)
      const ok = rec(j - dj, ns, np)
      idxs.forEach(x => cnt[x]++)
      return ok
    }
    if (pair && cnt[i] >= 2) res = take([i, i], 0, sets, false)
    if (!res && pair && j >= 1) res = take([i], 1, sets, false)
    if (!res && sets > 0) {
      if (cnt[i] >= 3) res = take([i, i, i], 0, sets - 1, pair)
      if (!res && cnt[i] >= 2 && j >= 1) res = take([i, i], 1, sets - 1, pair)
      if (!res && j >= 2) res = take([i], 2, sets - 1, pair)
      if (!res && suited && r <= 6) {
        const m1 = cnt[i + 1] >= 1 ? 0 : 1
        const m2 = cnt[i + 2] >= 1 ? 0 : 1
        if (j >= m1 + m2) {
          const idxs = [i]
          if (cnt[i + 1] >= 1) idxs.push(i + 1)
          if (cnt[i + 2] >= 1) idxs.push(i + 2)
          res = take(idxs, m1 + m2, sets - 1, pair)
        }
      }
    }
    memo.set(key, res)
    return res
  }
  return rec(jokers, sets, pair)
}

function canWinFull(hand, meldCount) {
  let j = 0
  const cnt = new Array(34).fill(0)
  hand.forEach(t => { cnt[t]++; if (t === JOKER) j++ })
  cnt[JOKER] = 0
  return canForm(cnt, j, 4 - meldCount, true)
}

function isBaotou(hand, tile, meldCount) {
  let j = 0
  const cnt = new Array(34).fill(0)
  hand.forEach(t => { cnt[t]++; if (t === JOKER) j++ })
  if (j < 1) return false
  if (tile !== JOKER) {
    if (cnt[tile] < 1) return false
    cnt[tile]--; j--
  } else {
    if (j < 2) return false
    j -= 2
  }
  cnt[JOKER] = 0
  return canForm(cnt.slice(), j, 4 - (meldCount || 0), false)
}

function waitsBaotou(hand, melds) {
  for (let c = 0; c < 34; c++) {
    if (hand.filter(x => x === c).length >= 4) continue
    if (isBaotou(hand.concat(c), c, melds)) return true
  }
  return false
}

function handPoints(hand) {
  const cnt = new Array(34).fill(0)
  hand.forEach(t => cnt[t]++)
  let j = cnt[JOKER]
  cnt[JOKER] = 0
  let pts = j * 3
  for (let i = 0; i < 33; i++) while (cnt[i] >= 3) { cnt[i] -= 3; pts += 8 }
  for (let s = 0; s < 3; s++) for (let r = 0; r < 7; r++) {
    const i = s * 9 + r
    while (cnt[i] > 0 && cnt[i + 1] > 0 && cnt[i + 2] > 0) { cnt[i]--; cnt[i + 1]--; cnt[i + 2]--; pts += 8 }
  }
  for (let i = 0; i < 33; i++) while (cnt[i] >= 2) { cnt[i] -= 2; pts += 2 }
  return pts
}

function createGame() {
  const G = {
    wall: [], hands: [[], [], [], []], melds: [[], [], [], []], discards: [[], [], [], []],
    names: ['你', '小北', '阿南', '西西'],
    styles: ['std', 'std', 'std', 'std'],
    moodBias: [0, 0, 0, 0],
    namesReady: false,
    localSeat: 0,
    remote: {},
    scores: [50, 50, 50, 50],
    dealer: 0, turn: 0, phase: 'home', lastDrawn: -1, lastDiscard: null,
    dice: [1, 1], wallLeft: 0, piao: null, result: null, claim: null, log: ''
  }

  function style(seat) { return G.styles[seat] || 'std' }
  function aggro(key) { return key === 'bold' || key === 'reckless' || key === 'gambler' }
  function defend(key) { return key === 'careful' || key === 'tight' }

  /** 只在开局/重开换名；下一局保持原名，方便计分对得上 */
  function rollNames() {
    const pool = FUNNY.slice()
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rnd(i + 1)
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t
    }
    G.names[0] = '你'
    G.moodBias[0] = 0
    for (let s = 1; s < 4; s++) {
      if (G.remote[s]) continue
      G.names[s] = pool[s]
      G.moodBias[s] = rnd(2)
    }
    G.namesReady = true
  }

  /** 积分越少越想以小博大或更谨慎；领先偏防守/贪胡 */
  function updateMoods() {
    const st = START_SCORE
    for (let s = 0; s < 4; s++) {
      if (s === G.localSeat || G.remote[s]) { G.styles[s] = 'std'; continue }
      const gap = (G.scores[s] - st) / st
      const flip = G.moodBias[s] | 0
      let mood
      if (gap <= -0.55) mood = flip ? 'tight' : 'reckless'
      else if (gap <= -0.25) mood = flip ? 'careful' : 'bold'
      else if (gap <= -0.08) mood = flip ? 'std' : 'bold'
      else if (gap >= 0.55) mood = flip ? 'greedy' : 'tight'
      else if (gap >= 0.25) mood = flip ? 'careful' : 'tight'
      else if (gap >= 0.08) mood = 'std'
      else mood = ['std', 'gambler', 'greedy', 'std'][s] || 'std'
      G.styles[s] = mood
    }
  }

  function shuffle() {
    const w = []
    for (let c = 0; c < 34; c++) for (let k = 0; k < 4; k++) w.push(c)
    for (let i = w.length - 1; i > 0; i--) {
      const j = rnd(i + 1)
      const t = w[i]; w[i] = w[j]; w[j] = t
    }
    return w
  }

  function chiCount(seat) { return G.melds[seat].filter(m => m.type === 'chi').length }

  function chiCombos(seat, code) {
    if (code >= 27 || chiCount(seat) >= 2) return []
    const cnt = new Array(34).fill(0)
    G.hands[seat].forEach(t => { if (t !== JOKER) cnt[t]++ })
    const r = code % 9
    const out = []
    if (r >= 2 && cnt[code - 2] && cnt[code - 1]) out.push([code - 2, code - 1])
    if (r >= 1 && r <= 7 && cnt[code - 1] && cnt[code + 1]) out.push([code - 1, code + 1])
    if (r <= 6 && cnt[code + 1] && cnt[code + 2]) out.push([code + 1, code + 2])
    return out
  }

  function openTurn(seat) {
    if (G.wall.length <= 20) return finish(null)
    const t = G.wall.shift()
    G.hands[seat].push(t)
    G.lastDrawn = t
    G.turn = seat
    G.wallLeft = G.wall.length
    if (seat === G.localSeat) G.phase = 'user'
    else if (G.remote[seat]) G.phase = 'remote'
    else G.phase = 'ai'
  }

  function claimsFor(seat, code, from) {
    if (code === JOKER || (G.piao && G.piao.seat !== seat)) return []
    const opts = []
    const n = G.hands[seat].filter(x => x === code).length
    if (canWinFull(G.hands[seat].concat(code), G.melds[seat].length)) opts.push({ t: 'hu', label: '胡' })
    if (n >= 3 && G.wall.length) opts.push({ t: 'gang', label: '杠' })
    if (n >= 2) opts.push({ t: 'pong', label: '碰' })
    if (from === (seat + 3) % 4) {
      chiCombos(seat, code).forEach(cb => opts.push({ t: 'chi', tiles: cb, label: '吃 ' + tileText(cb[0]) + tileText(cb[1]) }))
    }
    if (opts.length) opts.push({ t: 'pass', label: '过' })
    return opts
  }

  function applyClaim(seat, opt, code, from) {
    const hand = G.hands[seat]
    if (opt.t === 'pong') {
      hand.splice(hand.indexOf(code), 1)
      hand.splice(hand.indexOf(code), 1)
      G.melds[seat].push({ type: 'pong', tiles: [code, code, code] })
      G.log = G.names[seat] + ' 碰'
    } else if (opt.t === 'gang') {
      for (let i = 0; i < 3; i++) hand.splice(hand.indexOf(code), 1)
      G.melds[seat].push({ type: 'gang', tiles: [code, code, code, code] })
      G.log = G.names[seat] + ' 杠'
      if (G.wall.length) G.hands[seat].push(G.wall.pop())
    } else if (opt.t === 'chi') {
      opt.tiles.forEach(x => hand.splice(hand.indexOf(x), 1))
      G.melds[seat].push({ type: 'chi', tiles: opt.tiles.concat(code).sort((a, b) => a - b) })
      G.log = G.names[seat] + ' 吃'
    }
    G.lastDiscard = null
  }

  function afterDiscard(seat, code) {
    G.hands[seat].splice(G.hands[seat].indexOf(code), 1)
    G.discards[seat].push(code)
    G.lastDiscard = { seat, code }
    if (code === JOKER) {
      G.piao = { seat, count: G.piao && G.piao.seat === seat ? Math.min(3, G.piao.count + 1) : 1 }
      G.log = G.names[seat] + ' 财飘'
      return openTurn((seat + 1) % 4)
    }
    const me = G.localSeat
    if (seat !== me && !G.remote[me]) {
      const opts = claimsFor(me, code, seat)
      if (opts.length) {
        G.phase = 'claim'
        G.claim = { code, from: seat, opts, seat: me }
        return
      }
    }
    for (let k = 1; k <= 3; k++) {
      const s = (seat + k) % 4
      if (s === me || code === JOKER) continue
      if (G.remote[s]) {
        const opts = claimsFor(s, code, seat)
        if (opts.length) {
          G.phase = 'remote'
          G.claim = { code, from: seat, opts, seat: s }
          return
        }
        continue
      }
      const n = G.hands[s].filter(x => x === code).length
      if (n >= 3 && G.wall.length) {
        applyClaim(s, { t: 'gang' }, code, seat)
        G.turn = s
        G.phase = 'ai'
        return
      }
      if (n >= 2 && wantsPeng(s, code)) {
        applyClaim(s, { t: 'pong' }, code, seat)
        G.turn = s
        G.phase = 'ai-out'
        return
      }
    }
    const nx = (seat + 1) % 4
    if (nx !== me && !G.remote[nx] && chiCombos(nx, code).length && wantsChi(nx, code)) {
      applyClaim(nx, { t: 'chi', tiles: chiCombos(nx, code)[0] }, code, seat)
      G.turn = nx
      G.phase = 'ai-out'
      return
    }
    openTurn(nx)
  }

  function wantsPeng(seat, code) {
    const key = style(seat)
    if (key === 'bold' || key === 'reckless') return true
    if (key === 'gambler') return rnd(3) !== 0
    const before = handPoints(G.hands[seat])
    const h = G.hands[seat].slice()
    h.splice(h.indexOf(code), 1)
    h.splice(h.indexOf(code), 1)
    if (key === 'tight') return handPoints(h) + 8 >= before
    if (key === 'careful') return handPoints(h) + 5 >= before
    return true
  }

  function wantsChi(seat, code) {
    const combos = chiCombos(seat, code)
    if (!combos.length) return false
    const key = style(seat)
    if (key === 'tight' && rnd(3)) return false
    const before = handPoints(G.hands[seat])
    const h = G.hands[seat].slice()
    combos[0].forEach(x => h.splice(h.indexOf(x), 1))
    const bonus = key === 'reckless' ? 18 : aggro(key) ? 14 : key === 'greedy' ? 11 : defend(key) ? 2 : 8
    return handPoints(h) + bonus > before
  }

  function chooseDiscard(seat) {
    const hand = G.hands[seat]
    const key = style(seat)
    const tryBold = aggro(key) || key === 'greedy'
    if (tryBold && hand.filter(c => c === JOKER).length >= 2 && !G.piao) {
      const left = hand.slice()
      left.splice(left.indexOf(JOKER), 1)
      if (waitsBaotou(left, G.melds[seat].length)) return JOKER
    }
    if (tryBold && canWinFull(hand, G.melds[seat].length) && hand.some(c => c === JOKER)) {
      const cnt = new Array(34).fill(0)
      hand.forEach(c => { if (c !== JOKER) cnt[c]++ })
      for (let c = 0; c < 34; c++) if (cnt[c] >= 2) {
        const left = hand.slice()
        left.splice(left.indexOf(c), 1)
        if (waitsBaotou(left, G.melds[seat].length)) return c
      }
    }
    const uniq = [...new Set(hand)].filter(c => c !== JOKER)
    if (!uniq.length) return hand[0]
    const dangerMul = key === 'tight' ? 2.4 : key === 'careful' ? 1.4 : key === 'reckless' ? 0.25 : key === 'gambler' ? 0.55 : key === 'bold' ? 0.7 : 1
    let best = uniq[0], bp = -1e9
    uniq.forEach(c => {
      const h = hand.slice()
      h.splice(h.indexOf(c), 1)
      let p = handPoints(h)
      p += G.discards.reduce((n, d) => n + d.filter(x => x === c).length, 0) * dangerMul
      if (key === 'greedy') p += hand.filter(x => x === c).length >= 2 ? -0.8 : 0.4
      if (key === 'gambler' && rnd(5) === 0) p += rnd(6) - 2
      if (p > bp) { bp = p; best = c }
    })
    return best
  }

  function aiStep() {
    const seat = G.turn
    if (G.phase === 'ai') {
      if (canWinFull(G.hands[seat], G.melds[seat].length)) {
        const bt = isBaotou(G.hands[seat], G.lastDrawn, G.melds[seat].length)
        const key = style(seat)
        const canChase = handHasJokerPairChase(seat)
        const chase = !bt && canChase && (key === 'bold' || key === 'reckless' || key === 'greedy' || (key === 'gambler' && rnd(2)))
        const skipHu = bt ? false : ((key === 'reckless' && rnd(4) === 0) || (key === 'greedy' && canChase && rnd(3) === 0))
        if (!chase && !skipHu) return finish({ winner: seat, self: true, tile: G.lastDrawn })
      }
      return afterDiscard(seat, chooseDiscard(seat))
    }
    if (G.phase === 'ai-out') return afterDiscard(seat, chooseDiscard(seat))
  }

  function handHasJokerPairChase(seat) {
    const hand = G.hands[seat]
    if (!hand.some(c => c === JOKER)) return false
    const cnt = new Array(34).fill(0)
    hand.forEach(c => { if (c !== JOKER) cnt[c]++ })
    for (let c = 0; c < 34; c++) if (cnt[c] >= 2) {
      const left = hand.slice()
      left.splice(left.indexOf(c), 1)
      if (waitsBaotou(left, G.melds[seat].length)) return true
    }
    return false
  }

  function selfOptions() {
    const seat = G.localSeat
    const opts = []
    if (G.turn === seat && canWinFull(G.hands[seat], G.melds[seat].length)) opts.push({ t: 'hu-self', label: '胡' })
    return opts
  }

  function finish(win) {
    G.phase = 'over'
    if (!win) {
      G.result = { title: '流局', lines: ['没人胡牌'], scores: G.scores.slice() }
      return
    }
    if (!win.self) G.hands[win.winner].push(win.tile)
    let fan = 1
    const lines = ['平胡 ×1']
    const hand = G.hands[win.winner]
    if (win.self && isBaotou(hand, win.tile, G.melds[win.winner].length)) { fan *= 2; lines.push('爆头 ×2') }
    if (win.self && G.piao && G.piao.seat === win.winner) {
      const v = [4, 8, 16][Math.min(3, G.piao.count) - 1]
      fan *= v
      lines.push('财飘 ×' + v)
    }
    const pts = fan
    const rate = (a, b) => (a === G.dealer || b === G.dealer) ? 8 : 1
    const deltas = [0, 0, 0, 0]
    let pay = 0
    for (let s = 0; s < 4; s++) if (s !== win.winner) {
      const n = pts * rate(win.winner, s)
      deltas[s] -= n
      pay += n
    }
    deltas[win.winner] += pay
    for (let s = 0; s < 4; s++) G.scores[s] += deltas[s]
    G.dealer = win.winner
    G.result = {
      title: G.names[win.winner] + (win.self ? ' 自摸' : ' 胡牌'),
      lines,
      pay: G.names[win.winner] + ' +' + pay,
      scores: G.scores.slice(),
      names: G.names.slice()
    }
  }

  function userDiscard(code, seat) {
    seat = seat == null ? G.localSeat : seat
    if (G.turn !== seat) return
    if (G.phase !== 'user' && G.phase !== 'remote') return
    if (!G.hands[seat].includes(code)) return
    afterDiscard(seat, code)
  }

  function userAct(opt, seat) {
    seat = seat == null ? G.localSeat : seat
    if ((G.phase === 'user' || G.phase === 'remote') && opt.t === 'hu-self' && G.turn === seat) {
      return finish({ winner: seat, self: true, tile: G.lastDrawn })
    }
    if ((G.phase !== 'claim' && G.phase !== 'remote') || !G.claim || G.claim.seat !== seat) return
    const { code, from } = G.claim
    G.claim = null
    if (opt.t === 'pass') return openTurn((from + 1) % 4)
    if (opt.t === 'hu') return finish({ winner: seat, self: false, tile: code, discarder: from })
    applyClaim(seat, opt, code, from)
    if (opt.t === 'gang') {
      G.lastDrawn = G.hands[seat][G.hands[seat].length - 1]
      G.turn = seat
      G.phase = seat === G.localSeat ? 'user' : 'remote'
      return
    }
    G.turn = seat
    G.lastDrawn = -1
    G.phase = seat === G.localSeat ? 'user' : 'remote'
  }

  function setSeats(localSeat, remoteSeats) {
    G.localSeat = localSeat || 0
    G.remote = {}
    ;(remoteSeats || []).forEach(s => { if (s !== G.localSeat) G.remote[s] = true })
  }

  function runAi(limit) {
    let n = 0
    while ((G.phase === 'ai' || G.phase === 'ai-out') && n++ < (limit || 8)) aiStep()
  }

  function start(opts) {
    const rename = !opts || opts.rename !== false
    if (rename || !G.namesReady) rollNames()
    updateMoods()
    G.wall = shuffle()
    G.hands = [[], [], [], []]
    G.melds = [[], [], [], []]
    G.discards = [[], [], [], []]
    G.piao = null
    G.result = null
    G.claim = null
    const a = 1 + rnd(6), b = 1 + rnd(6)
    G.dice = [a, b]
    const dun = a + b
    G.dealer = dun % 4
    const cut = Math.min(dun * 2, G.wall.length - 1)
    G.wall = G.wall.slice(cut).concat(G.wall.slice(0, cut))
    for (let k = 0; k < 13; k++) for (let s = 0; s < 4; s++) G.hands[s].push(G.wall.shift())
    G.hands.forEach(h => h.sort((x, y) => x - y))
    G.log = '骰子 ' + a + '+' + b + ' · ' + G.names[G.dealer] + ' 坐庄'
    openTurn(G.dealer)
    runAi()
  }

  const CN = '一二三四五六七八九'
  const TONG = [
    [[50, 50, 40, 'o']],
    [[50, 28, 26, 'r'], [50, 72, 26, 'b']],
    [[50, 22, 20, 'b'], [32, 68, 20, 'r'], [68, 68, 20, 'r']],
    [[32, 30, 18, 'r'], [68, 30, 18, 'b'], [32, 70, 18, 'b'], [68, 70, 18, 'r']],
    [[30, 26, 16, 'r'], [70, 26, 16, 'b'], [50, 50, 16, 'r'], [30, 74, 16, 'b'], [70, 74, 16, 'r']],
    [[34, 20, 14, 'r'], [66, 20, 14, 'b'], [34, 50, 14, 'b'], [66, 50, 14, 'r'], [34, 80, 14, 'r'], [66, 80, 14, 'b']],
    [[28, 16, 12, 'b'], [50, 28, 12, 'r'], [72, 40, 12, 'b'], [34, 62, 14, 'r'], [66, 62, 14, 'b'], [34, 84, 14, 'b'], [66, 84, 14, 'r']],
    [[30, 16, 12, 'r'], [70, 16, 12, 'b'], [30, 38, 12, 'b'], [70, 38, 12, 'r'], [30, 60, 12, 'r'], [70, 60, 12, 'b'], [30, 82, 12, 'b'], [70, 82, 12, 'r']],
    [[26, 20, 12, 'r'], [50, 20, 12, 'b'], [74, 20, 12, 'r'], [26, 50, 12, 'b'], [50, 50, 12, 'r'], [74, 50, 12, 'b'], [26, 80, 12, 'r'], [50, 80, 12, 'b'], [74, 80, 12, 'r']]
  ]
  const TIAO = [
    null,
    [[37, 50, 'g', 0, 40], [63, 50, 'g', 0, 40]],
    [[50, 20, 'g', 0, 26], [34, 64, 'g', 0, 26], [66, 64, 'g', 0, 26]],
    [[33, 26, 'g', 0, 18], [67, 26, 'g', 0, 18], [33, 74, 'g', 0, 18], [67, 74, 'g', 0, 18]],
    [[30, 24, 'g', 0, 18], [70, 24, 'g', 0, 18], [50, 50, 'r', 0, 18], [30, 76, 'g', 0, 18], [70, 76, 'g', 0, 18]],
    [[37, 16, 'g', 0, 18], [63, 16, 'g', 0, 18], [37, 50, 'g', 0, 18], [63, 50, 'g', 0, 18], [37, 84, 'g', 0, 18], [63, 84, 'g', 0, 18]],
    [[50, 14, 'r', 0, 24], [38, 44, 'g', 0, 18], [62, 44, 'g', 0, 18], [38, 66, 'g', 0, 18], [62, 66, 'g', 0, 18], [38, 88, 'g', 0, 18], [62, 88, 'g', 0, 18]],
    [[16, 28, 'g', -30, 26], [39, 28, 'g', 30, 26], [61, 28, 'g', -30, 26], [84, 28, 'g', 30, 26], [16, 74, 'g', 30, 26], [39, 74, 'g', -30, 26], [61, 74, 'g', 30, 26], [84, 74, 'g', -30, 26]],
    [[28, 15, 'g', 0, 18], [50, 15, 'g', 0, 18], [72, 15, 'g', 0, 18], [28, 50, 'g', 0, 18], [50, 50, 'b', 0, 18], [72, 50, 'g', 0, 18], [28, 85, 'g', 0, 18], [50, 85, 'g', 0, 18], [72, 85, 'g', 0, 18]]
  ]
  function tileView(c, extra) {
    const o = { code: c, text: tileText(c), kind: tileKind(c), num: '', zi: '', dots: [], sticks: [], bird: false, zcls: '' }
    if (c < 9) o.num = CN[c]
    else if (c < 18) o.dots = TONG[c - 9].map((d, i) => ({ x: d[0], y: d[1], w: d[2], k: d[3], i }))
    else if (c === 18) o.bird = true
    else if (c < 27) o.sticks = (TIAO[c - 18] || []).map((s, i) => ({ x: s[0], y: s[1], k: s[2], rot: s[3] || 0, h: s[4] || 18, i }))
    else {
      o.zi = tileText(c)
      o.zcls = c === 31 ? 'zr' : c === 32 ? 'zg' : ''
    }
    return Object.assign(o, extra || {})
  }

  function view() {
    const me = G.localSeat
    const mine = G.hands[me].slice().sort((a, b) => a - b)
    let drawn = null
    if ((G.phase === 'user' || G.phase === 'remote') && G.turn === me && G.lastDrawn >= 0) {
      const i = mine.lastIndexOf(G.lastDrawn)
      if (i >= 0) drawn = mine.splice(i, 1)[0]
    }
    const myClaim = G.claim && G.claim.seat === me
    const playing = G.turn === me && (G.phase === 'user' || G.phase === 'remote')
    const actions = myClaim ? G.claim.opts : (playing ? selfOptions() : [])
    const around = [1, 2, 3].map(k => (me + k) % 4)
    return {
      phase: G.phase,
      names: G.names,
      moods: G.styles.map(s => MOOD[s]),
      scores: G.scores,
      dealer: G.dealer,
      turn: G.turn,
      wall: G.wall.length,
      dice: G.dice,
      log: G.log,
      result: G.result,
      myTurn: playing || myClaim,
      actions,
      hand: mine.map(c => tileView(c)),
      drawn: drawn === null ? null : tileView(drawn, { drawn: true }),
      seats: around.map(s => ({
        seat: s,
        name: G.names[s],
        mood: MOOD[G.styles[s]] || '',
        score: G.scores[s],
        dealer: G.dealer === s,
        count: G.hands[s].length,
        backs: Array.from({ length: G.hands[s].length }, (_, i) => i),
        discards: G.discards[s].map(c => tileView(c)),
        melds: G.melds[s].map(m => m.tiles.map(tileText).join(''))
      })),
      myDiscards: G.discards[me].map(c => tileView(c))
    }
  }

  function snapshot() {
    return {
      names: G.names, styles: G.styles, scores: G.scores, dealer: G.dealer, turn: G.turn,
      phase: G.phase, wall: G.wall.length, dice: G.dice, log: G.log, result: G.result,
      lastDrawn: G.lastDrawn, claim: G.claim,
      hands: G.hands.map(h => h.slice()),
      melds: G.melds, discards: G.discards.map(d => d.slice())
    }
  }

  function loadSnap(snap, mySeat) {
    if (!snap) return
    G.names = snap.names
    G.styles = snap.styles || G.styles
    G.scores = snap.scores
    G.dealer = snap.dealer
    G.turn = snap.turn
    G.phase = snap.phase
    G.wall = new Array(snap.wall || 0)
    G.dice = snap.dice || [1, 1]
    G.log = snap.log || ''
    G.result = snap.result
    G.lastDrawn = snap.lastDrawn
    G.claim = snap.claim
    G.hands = snap.hands
    G.melds = snap.melds
    G.discards = snap.discards
    G.localSeat = mySeat || 0
  }

  return { G, start, userDiscard, userAct, runAi, view, snapshot, setSeats, loadSnap }
}

module.exports = { createGame }
