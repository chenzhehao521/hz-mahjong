const { createGame } = require('../../utils/engine')

Page({
  data: {
    phase: 'home', names: ['你', '', '', ''], moods: ['', '', '', ''], scores: [50, 50, 50, 50],
    dealer: 0, turn: 0, wall: 0, dice: [1, 1], log: '', result: null, myTurn: false,
    actions: [], hand: [], drawn: null, seats: [{}, {}, {}], myDiscards: [], cloudTip: '云开发已开通后，点云房间和其他人同桌'
  },

  onLoad() {
    this.game = createGame()
    this.cloud = { on: false, host: false, seat: 0, id: '' }
    this.sync()
    if (wx.cloud) {
      try { wx.cloud.init({ env: 'cloud1-d1gmn2anv338fcc34', traceUser: true }) } catch (e) {}
    }
  },

  sync() {
    this.setData(this.game.view())
    this.pushCloud()
  },

  pushCloud() {
    if (!this.cloud.on || !this.cloud.host || !wx.cloud) return
    wx.cloud.callFunction({ name: 'room', data: { type: 'state', state: this.game.snapshot() } }).catch(() => {})
  },

  onStart() {
    if (this.cloud.on && !this.cloud.host) {
      this.setData({ cloudTip: '等房主点开始' })
      return
    }
    const seats = (this.cloud.players || []).map(p => p.seat).filter(s => s !== this.cloud.seat)
    if (this.cloud.on && this.cloud.host) this.game.setSeats(this.cloud.seat, seats)
    // 下一局不换名；从首页开始/重开才换名，方便总结计分
    this.game.start({ rename: this.data.phase !== 'over' })
    this.sync()
    this.pump()
  },

  pump() {
    const g = this.game
    if (g.G.phase === 'over' || g.G.phase === 'home') return this.sync()
    if (g.G.phase === 'user' || g.G.phase === 'claim') return this.sync()
    setTimeout(() => {
      g.runAi(1)
      this.sync()
      this.pump()
    }, 420)
  },

  onTile(e) {
    const code = Number(e.currentTarget.dataset.code)
    if (this.cloud.on && !this.cloud.host) {
      if (!this.data.myTurn) return
      wx.cloud.callFunction({ name: 'room', data: { type: 'act', action: { t: 'discard', code } } })
      return
    }
    if (this.game.G.phase !== 'user' && this.game.G.phase !== 'remote') return
    this.game.userDiscard(code)
    this.sync()
    this.pump()
  },

  onAct(e) {
    const opt = this.data.actions[e.currentTarget.dataset.i]
    if (!opt) return
    if (this.cloud.on && !this.cloud.host) {
      wx.cloud.callFunction({ name: 'room', data: { type: 'act', action: opt } })
      return
    }
    this.game.userAct(opt)
    this.sync()
    this.pump()
  },

  onCloud() {
    if (!wx.cloud) {
      this.setData({ cloudTip: '当前基础库没有云开发' })
      return
    }
    wx.cloud.callFunction({
      name: 'room',
      data: { type: 'join', name: '你' }
    }).then(res => {
      const room = res.result || {}
      if (room.error) {
        this.setData({ cloudTip: room.error })
        return
      }
      const players = room.players || []
      const me = players.find(p => p.id === room.me) || { seat: 0, host: true }
      this.cloud = { on: true, host: !!me.host, seat: me.seat, id: room.me, players }
      const n = Math.max(1, room.count || players.length || 0)
      this.setData({ cloudTip: (me.host ? '你是房主。' : '已入座，等房主开始。') + '当前 ' + n + ' 人。把小程序发给朋友，对方也点「微信云房间」。' })
      this.watchRoom()
      this.pollRoom()
    }).catch(err => {
      const msg = (err && (err.errMsg || err.message)) || '调用失败'
      this.setData({ cloudTip: '云函数已在云端，但当前模拟器没连上 cloud1。请点开发者工具顶部「云开发」，选中 cloud1 后重新编译。' + msg })
    })
  },

  watchRoom() {
    if (this.watcher) return
    const db = wx.cloud.database()
    this.watcher = db.collection('rooms').doc('main').watch({
      onChange: snap => {
        const doc = snap.docs && snap.docs[0]
        if (!doc) return
        const players = doc.players || []
        this.cloud.players = players
        const n = players.length
        if (!this.cloud.host && doc.state) {
          this.game.loadSnap(doc.state, this.cloud.seat)
          this.setData(this.game.view())
        }
        if (this.cloud.host && doc.action && doc.action.ts !== this.lastAct) {
          this.lastAct = doc.action.ts
          const a = doc.action
          if (a.action && a.action.t === 'discard') this.game.userDiscard(a.action.code, a.seat)
          else if (a.action) this.game.userAct(a.action, a.seat)
          this.sync()
          this.pump()
        }
        if (this.game.G.phase === 'home') {
          this.setData({ cloudTip: '云房间 ' + n + '/4。朋友也点「微信云房间」，房主再点开始。' })
        }
      },
      onError: () => {}
    })
  },

  pollRoom() {
    if (this.poll) clearInterval(this.poll)
    this.poll = setInterval(() => {
      if (!this.cloud.on || this.cloud.host) return
      wx.cloud.callFunction({ name: 'room', data: { type: 'get' } }).then(res => {
        const state = res.result && res.result.state
        if (!state) return
        this.game.loadSnap(state, this.cloud.seat)
        this.setData(this.game.view())
      }).catch(() => {})
    }, 1000)
  },

  onUnload() {
    if (this.watcher) this.watcher.close()
    if (this.poll) clearInterval(this.poll)
  }
})
