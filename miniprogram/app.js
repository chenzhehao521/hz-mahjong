App({
  onLaunch() {
    if (!wx.cloud) return
    wx.cloud.init({ env: 'cloud1-d1gmn2anv338fcc34', traceUser: true })
  }
})
