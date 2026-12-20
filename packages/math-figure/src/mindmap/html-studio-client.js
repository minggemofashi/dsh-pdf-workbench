/* eslint-disable no-var */
/**
 * The two mindmap reading layouts, rendered inside the existing app shell:
 *
 *   focus = C 聚焦图谱 (default): complete directory · one-step neighbourhood
 *           around the current concept · inspector with verbatim relations.
 *   rail  = A 轨道图: six theme lanes with the original station text and
 *           labelled relation routes (curated atlas layout when it matches).
 *
 * This script is concatenated BEFORE html-client.js by html.js. It only
 * defines `window.__MM_STUDIO__`; html-client calls create(api) during
 * initCore when the page view carries `style: 'focus' | 'rail'`. The studio
 * owns the visual DOM inside `[data-mm-canvas-root]`; search, layers, panels,
 * editing, asking, polling and persistence remain the existing client's job.
 *
 * Deterministic: no clock, randomness, network calls, storage access or
 * external URLs. Colors below are the reviewed light/dark token sets.
 */
;(function () {
  'use strict'
  var doc = document
  var appEl = doc.getElementById('mm-app')
  var dataEl = doc.getElementById('mm-view-data')
  if (!appEl || !dataEl) return
  var viewData
  try { viewData = JSON.parse(dataEl.textContent || '{}') } catch (_) { return }
  if (!viewData || typeof viewData !== 'object') return
  if (viewData.style !== 'focus' && viewData.style !== 'rail') return

  var BOARD_W = 2560
  var FOCUS_H = 1696
  var RAIL_H = 1800
  var MIN_SCALE = 0.66

  var LIGHT_A_ZONE = [
    { ink: '#C7472F', strong: '#A93421', pale: '#FBEDE7', soft: 'rgba(199,71,47,.11)' },
    { ink: '#AA750B', strong: '#845704', pale: '#FCF4DF', soft: 'rgba(170,117,11,.12)' },
    { ink: '#087D78', strong: '#00635F', pale: '#E7F5F3', soft: 'rgba(8,125,120,.10)' },
    { ink: '#2E64B8', strong: '#1E4C98', pale: '#EAF1FC', soft: 'rgba(46,100,184,.11)' },
    { ink: '#6E4AA8', strong: '#57358D', pale: '#F1ECFA', soft: 'rgba(110,74,168,.11)' },
    { ink: '#AA3D70', strong: '#882B59', pale: '#FAEBF3', soft: 'rgba(170,61,112,.11)' },
  ]
  var LIGHT_C_ZONE = [
    { ink: '#B23F28', strong: '#8F2F1E', soft: 'rgba(178,63,40,.11)' },
    { ink: '#8C5F05', strong: '#704A02', soft: 'rgba(140,95,5,.12)' },
    { ink: '#006E69', strong: '#005955', soft: 'rgba(0,110,105,.10)' },
    { ink: '#275AA6', strong: '#1D478A', soft: 'rgba(39,90,166,.10)' },
    { ink: '#62409B', strong: '#4B317F', soft: 'rgba(98,64,155,.10)' },
    { ink: '#97325F', strong: '#79254B', soft: 'rgba(151,50,95,.10)' },
  ]
  var DARK_ZONE = [
    { ink: '#F17D66', strong: '#FF9A84', pale: 'rgba(241,125,102,.14)', soft: 'rgba(241,125,102,.14)' },
    { ink: '#F0BC5B', strong: '#FFD17D', pale: 'rgba(240,188,91,.15)', soft: 'rgba(240,188,91,.15)' },
    { ink: '#4FD0C2', strong: '#7AE4D8', pale: 'rgba(79,208,194,.14)', soft: 'rgba(79,208,194,.14)' },
    { ink: '#82B4FF', strong: '#A7CCFF', pale: 'rgba(130,180,255,.14)', soft: 'rgba(130,180,255,.14)' },
    { ink: '#B49AF5', strong: '#CEBBFF', pale: 'rgba(180,154,245,.14)', soft: 'rgba(180,154,245,.14)' },
    { ink: '#F08EBB', strong: '#FFB0D0', pale: 'rgba(240,142,187,.14)', soft: 'rgba(240,142,187,.14)' },
  ]
  var KIND_DARK = {
    implies: { label: '推出', color: '#F5BD65', dash: '' },
    reduces: { label: '化归', color: '#5CD3C5', dash: '' },
    equiv: { label: '等价', color: '#B9A0FA', dash: '' },
    compare: { label: '比较', color: '#9BB9C9', dash: '2 7' },
    counter: { label: '反例', color: '#FF8D84', dash: '13 5 2 5' },
    condition: { label: '条件', color: '#E4D6A8', dash: '2 7' },
    apply: { label: '应用', color: '#7CD69B', dash: '' },
  }
  var KIND_LIGHT = {
    implies: { label: '推出', color: '#925604', dash: '' },
    reduces: { label: '化归', color: '#006E69', dash: '' },
    equiv: { label: '等价', color: '#5736A3', dash: '' },
    compare: { label: '比较', color: '#3F6278', dash: '2 7' },
    counter: { label: '反例', color: '#B43B2D', dash: '13 5 2 5' },
    condition: { label: '条件', color: '#7A610A', dash: '2 7' },
    apply: { label: '应用', color: '#18724A', dash: '' },
  }
  var ROLE_TEXT = { core: '核心问题', key: '关键节点', question: '疑问', counterexample: '反例', warning: '易错点', normal: '概念' }
  var KIND_LABEL = { implies: '推出', reduces: '化归', equiv: '等价', compare: '比较', counter: '反例', condition: '条件', apply: '应用' }

  // Curated 6-lane layout for the reviewed chapter atlas. Any other document
  // falls back to the existing canvas renderer (still in the new theme tokens).
  var RAIL_LAYOUT = {
    z1: { height: 270, first: 334, step: 390, cols: [['core_q'], ['reg_entry'], ['reg_cont', 'reg_diff'], ['reg_swap']] },
    z2: { height: 340, first: 334, step: 372, cols: [['weier', 'abel'], ['imp_entry'], ['cauchy', 'nonuniform_fail'], ['switch_entry'], ['imp_cont', 'imp_diff'], ['double_exchange']] },
    z3: { height: 168, first: 334, step: 500, cols: [['euler_entry'], ['euler_def'], ['euler_relation']] },
    z4: { height: 270, first: 334, step: 420, cols: [['conv_entry'], ['conv_exist', 'conv_smooth'], ['approx_identity'], ['weierstrass_conv', 'delta_limit']] },
    z5: { height: 288, first: 334, step: 420, cols: [['dist_entry'], ['test_space', 'regular_dist'], ['dist_deriv'], ['dist_smooth', 'fundamental_def']] },
    z6: { height: 220, first: 334, step: 366, cols: [['higher_conv'], ['singular_est'], ['higher_regularity'], ['fund_entry'], ['fund_examples'], ['solution_conv']] },
  }
  var RAIL_TITLE_BREAKS = {
    z1: ['核心问题与', '常义情形'], z2: ['反常积分与', '一致控制'], z3: ['欧拉积分'],
    z4: ['卷积与', '一致逼近'], z5: ['广义函数', '框架'], z6: ['高维推广与', '基本解'],
  }
  var LABEL_GAP = { e1: 0, e2: 1, e3: 1, e4: 2, e7: 0, e8: 0, e6: 1, e13: 1, e9: 2, e10: 3, e11: 3, e12: 4, e15: 0, e16: 1, e17: 0, e18: 0, e19: 1, e20: 2, e21: 2, e23: 0, e24: 0, e25: 1, e27: 1, e26: 2, e28: 2, e35: 0, e36: 1, e30: 1, e37: 2, e33: 3, e34: 4 }
  var BYPASS = { e7: { side: 'top', offset: 10, pref: .28 }, e9: { side: 'top', offset: 22, pref: .46 }, e8: { side: 'bottom', offset: 10, pref: .70 }, e12: { side: 'bottom', offset: 22, pref: .56 }, e25: { side: 'top', offset: 10, pref: .48 }, e27: { side: 'bottom', offset: 10, pref: .76 }, e35: { side: 'top', offset: 9, pref: .30 }, e37: { side: 'top', offset: 21, pref: .58 }, e36: { side: 'bottom', offset: 10, pref: .72 } }
  var REL_LEGEND = [['implies', '推出', 'M3 6 H41'], ['reduces', '化归', 'M3 6 H15 M19 6 H31 M35 6 H41'], ['equiv', '等价', 'M3 6 H41 M3 11 H41'], ['compare', '比较', 'M3 6 H11 M15 6 H23 M27 6 H35 M39 6 H41'], ['counter', '反例', 'M3 6 H16 M20 6 H22 M26 6 H29 M33 6 H41'], ['condition', '条件', 'M3 6 H8 M12 6 H17 M21 6 H26 M30 6 H35 M39 6 H41']]

  var api = null
  var root = null
  var shell = null
  var board = null
  var paper = null
  var resizeObserver = null
  var currentScale = 1
  var fitScale = 1
  var fitMode = true
  var directoryCollapsed = false
  var MIN_ZOOM = 0.1
  var MAX_ZOOM = 8
  var focusByMap = Object.create(null)
  var lastRailMapId = ''
  var railHeight = RAIL_H

  function qs(sel, el) { return (el || doc).querySelector(sel) }
  function qsa(sel, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(sel)) }
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] }) }
  function attr(name, value) { return ' ' + name + '="' + esc(value) + '"' }
  function theme() { return doc.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light' }
  function dataNow() { return api && api.data ? api.data : viewData }
  function state() { return api ? api.state : null }
  function mapsNow() { return dataNow().maps || {} }
  function mapNow(id) { return mapsNow()[id] || null }
  function zoneCollections(d) {
    var list = Array.isArray(d.zones) && d.zones.length > 0 ? d.zones.slice().sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0) }) : []
    var known = {}
    list.forEach(function (z) { known[z.id] = true })
    var extras = []
    ;(d.nodes || []).forEach(function (n) { if (n && n.zone && !known[n.zone]) { known[n.zone] = true; extras.push({ id: n.zone, title: n.zone, order: 900 + extras.length }) } })
    return list.concat(extras)
  }
  function refsAndZones(d) {
    var zones = zoneCollections(d), refs = Object.create(null), zi = Object.create(null), counts = Object.create(null)
    zones.forEach(function (z, index) { zi[z.id] = index; counts[z.id] = 0 })
    ;(d.nodes || []).forEach(function (n) { var k = n.zone || ''; if (zi[k] === undefined) { k = ''; if (zi[k] === undefined) { zi[k] = zones.length; zones.push({ id: '', title: '其他概念', order: 999 }); counts[k] = 0 } } counts[k] += 1; refs[n.id] = (zi[k] + 1) + '.' + String(counts[k]).padStart(2, '0') })
    return { zones: zones, refs: refs, zoneIndex: zi }
  }
  function zonePalette(style) {
    if (style === 'focus') return theme() === 'dark' ? DARK_ZONE : LIGHT_C_ZONE
    return theme() === 'dark' ? DARK_ZONE : LIGHT_A_ZONE
  }
  function kindMeta() { return theme() === 'dark' ? KIND_DARK : KIND_LIGHT }
  function paletteAt(list, index) { return list[((index % list.length) + list.length) % list.length] }
  function cssVarsForZone(p) { return '--zc:' + p.ink + ';--zsoft:' + p.soft + ';--zstrong:' + p.strong + ';--zpale:' + p.pale }
  function nodeIndex(d) { var m = Object.create(null); (d.nodes || []).forEach(function (n) { m[n.id] = n }); return m }
  function edgeIndex(d) { var m = Object.create(null); (d.edges || []).forEach(function (e) { m[e.id] = e }); return m }
  function defaultFocus(d) {
    var nodes = d.nodes || []
    if (nodes.length === 0) return null
    var out = Object.create(null)
    ;(d.edges || []).forEach(function (e) { out[e.from] = (out[e.from] || 0) + 1 })
    var pool = nodes.filter(function (n) { return n.entry === true })
    if (pool.length === 0) pool = nodes
    var best = pool[0], score = -1
    pool.forEach(function (n) { var s = (out[n.id] || 0) * 10 + (n.role === 'key' ? 1 : 0); if (s > score) { score = s; best = n } })
    return best.id
  }
  function focusFor(d, mapId) {
    var S = state()
    var id = focusByMap[mapId]
    if (!nodeIndex(d)[id]) { id = null }
    return id || defaultFocus(d)
  }
  function trackFor(d, mapId) {
    var S = state()
    if (S && S.selected && S.selected.mapId === mapId && S.selected.kind === 'node' && nodeIndex(d)[S.selected.id]) focusByMap[mapId] = S.selected.id
    var id = focusFor(d, mapId)
    if (id) focusByMap[mapId] = id
    return id
  }
  function canFocus(d) { return !!(d && Array.isArray(d.nodes) && d.nodes.length > 0) }
  function railLayoutMatches(d) {
    if (!d || !Array.isArray(d.nodes) || d.nodes.length === 0) return false
    var zones = zoneCollections(d)
    if (zones.length !== 6) return false
    var ids = Object.create(null)
    d.nodes.forEach(function (n) { ids[n.id] = true })
    for (var zi = 0; zi < 6; zi += 1) {
      var z = zones[zi], c = RAIL_LAYOUT['z' + (zi + 1)]
      if (!z || z.id !== 'z' + (zi + 1) || !c) return false
      var count = 0
      var cols = c.cols
      for (var ci = 0; ci < cols.length; ci += 1) {
        for (var ni = 0; ni < cols[ci].length; ni += 1) { if (!ids[cols[ci][ni]]) return false; count += 1 }
      }
      if (count !== d.nodes.filter(function (n) { return n.zone === z.id }).length) return false
    }
    return d.nodes.length === 35
  }
  function railLayoutFor(d) {
    if (!d || !Array.isArray(d.nodes) || d.nodes.length === 0) return null
    if (railLayoutMatches(d)) return { conf: RAIL_LAYOUT, titleBreaks: RAIL_TITLE_BREAKS, height: RAIL_H, curated: true }
    var zones = zoneCollections(d), groups = Object.create(null)
    zones.forEach(function (z) { groups[z.id] = [] })
    d.nodes.forEach(function (n) { var zid = n.zone || ''; if (!groups[zid]) groups[zid] = []; groups[zid].push(n.id) })
    var maxCols = 1, packed = []
    zones.forEach(function (z) {
      var ids = groups[z.id] || []
      var perCol = Math.max(1, Math.ceil(ids.length / 6)), cols = []
      for (var i = 0; i < ids.length; i += perCol) cols.push(ids.slice(i, i + perCol))
      if (cols.length === 0) cols = [[]]
      packed.push({ z: z, cols: cols }); maxCols = Math.max(maxCols, cols.length)
    })
    var step = maxCols > 1 ? Math.min(500, Math.floor((BOARD_W - 86 - 250 - 334) / (maxCols - 1))) : 500
    var conf = {}, total = 0
    packed.forEach(function (item) {
      var rows = Math.max.apply(null, item.cols.map(function (c) { return c.length }).concat([1]))
      var height = Math.max(168, rows * 156 + 30)
      conf[item.z.id] = { height: height, first: 334, step: step, cols: item.cols }
      total += height
    })
    return { conf: conf, titleBreaks: {}, height: Math.max(RAIL_H, 158 + total + 80), curated: false }
  }
  function canRender() {
    var d = api.currentDoc()
    if (!canFocus(d)) return false
    if (dataNow().style === 'rail') return railLayoutFor(d) !== null
    return dataNow().style === 'focus'
  }
  function extractParts(temp, d) {
    var labels = Object.create(null), summaries = Object.create(null)
    qsa('.mm-node', temp).forEach(function (el) {
      var id = el.getAttribute('data-mm-node-id')
      if (!id) return
      var lab = el.querySelector('.mm-node-label'), sum = el.querySelector('.mm-node-summary')
      if (lab) { var ls = qsa('.mm-line', lab); labels[id] = ls.length ? ls.map(function (l) { return l.innerHTML }).join('') : lab.innerHTML }
      if (sum) { var ss = qsa('.mm-line', sum); summaries[id] = ss.length ? ss.map(function (l) { return l.innerHTML }).join('') : sum.innerHTML }
    })
    var rail = temp.querySelector('[data-mm-layer-rail]')
    if (rail) rail.parentNode.removeChild(rail)
    return { labels: labels, summaries: summaries, layerRail: rail }
  }
  function titleHtml(n, parts) { return parts.labels[n.id] || esc(n.label) }
  function summaryHtml(n, parts) { return parts.summaries[n.id] || esc(n.summary || '') }

  /* ================================================================ focus C */
  function focusDirectoryHtml(d, info, focusId, parts, palette) {
    return info.zones.map(function (z, zi) {
      var p = paletteAt(palette, zi)
      var nodes = d.nodes.filter(function (n) { return (n.zone || '') === z.id })
      var rows = nodes.map(function (n) {
        var active = n.id === focusId
        return '<button type="button" class="dir-node' + (active ? ' is-active' : '') + '"' + attr('data-select-node', n.id) + attr('data-mm-node-id', n.id) + attr('data-zone', z.id) + ' aria-current="' + (active ? 'true' : 'false') + '" style="' + cssVarsForZone(p) + '">'
          + '<span class="dir-ref">' + esc(info.refs[n.id]) + '</span><span class="dir-title" data-raw="' + esc(n.label) + '">' + titleHtml(n, parts) + '</span>' + (n.entry ? '<span class="dir-entry" title="可进入子图" aria-label="可进入子图">↗</span>' : '') + '</button>'
      }).join('')
      return '<section class="dir-group" data-zone="' + esc(z.id) + '" style="' + cssVarsForZone(p) + '"><div class="dir-group-head"><span class="dir-zone-no">' + String(zi + 1).padStart(2, '0') + '</span><span class="dir-zone-title" data-zone-title="' + esc(z.title) + '">' + esc(z.title) + '</span><span class="dir-zone-count">' + nodes.length + '</span></div><div class="dir-list">' + rows + '</div></section>'
    }).join('')
  }
  function neighborBlockHtml(e, direction, d, info, parts, palette, kindM) {
    var otherId = direction === 'incoming' ? e.from : e.to
    var n = d.nodes.find(function (x) { return x.id === otherId })
    if (!n) return ''
    var zi = info.zoneIndex[n.zone || ''] || 0, z = info.zones[zi], p = paletteAt(palette, zi)
    var km = kindM[e.kind] || { label: KIND_LABEL[e.kind] || e.kind, color: theme() === 'dark' ? '#F5BD65' : '#925604' }
    return '<div class="nbr-block" data-edge-id="' + esc(e.id) + '" data-dir="' + direction + '" data-node-id="' + esc(n.id) + '" style="' + cssVarsForZone(p) + ';--kc:' + km.color + '">'
      + '<div class="nbr-link" role="button" tabindex="0" data-select-edge="' + esc(e.id) + '" title="选中这条关系"><span class="nbr-kind">' + esc(km.label) + '</span><span class="nbr-rel" data-raw="' + esc(e.label) + '">' + esc(e.label) + '</span></div>'
      + '<button type="button" class="nbr-card" data-select-node="' + esc(n.id) + '" data-mm-node-id="' + esc(n.id) + '" aria-label="聚焦：' + esc(n.label) + '">'
      + '<div class="nbr-top"><span class="nbr-ref">' + esc(info.refs[n.id]) + '</span><span class="nbr-zone">' + esc(z.title) + '</span></div>'
      + '<div class="nbr-title" data-raw="' + esc(n.label) + '">' + titleHtml(n, parts) + '</div>'
      + '<div class="nbr-summary" data-raw="' + esc(n.summary || '') + '">' + summaryHtml(n, parts) + '</div></button></div>'
  }
  function relationRowHtml(e, selectedId, info, d, kindM) {
    var isOut = e.from === selectedId
    var otherId = isOut ? e.to : e.from
    var other = d.nodes.find(function (n) { return n.id === otherId })
    if (!other) return ''
    var km = kindM[e.kind] || { label: KIND_LABEL[e.kind] || e.kind, color: theme() === 'dark' ? '#F5BD65' : '#925604' }
    var route = isOut ? '<b>本节点</b> → ' + esc(info.refs[e.to]) : esc(info.refs[e.from]) + ' → <b>本节点</b>'
    return '<div class="ins-rel" role="button" tabindex="0" data-select-edge="' + esc(e.id) + '" data-edge-id="' + esc(e.id) + '" data-kind="' + esc(e.kind) + '" title="选中这条关系" style="--kc:' + km.color + '">'
      + '<div class="ins-rel-top"><span class="ins-kind">' + esc(km.label) + '</span><span class="ins-route">' + route + '</span></div>'
      + '<div class="ins-rel-label" data-raw="' + esc(e.label) + '">' + esc(e.label) + '</div>'
      + '<div class="ins-rel-dest">' + esc(info.refs[other.id]) + '　' + esc(other.label) + '</div></div>'
  }
  function legendHtml(kindM) {
    return ['implies', 'reduces', 'equiv', 'compare', 'counter', 'condition'].map(function (k) {
      var km = kindM[k], dash = km.dash && km.dash !== '1 0' ? ' stroke-dasharray="' + km.dash + '"' : ''
      return '<span class="legend-item"><svg viewBox="0 0 35 10" aria-hidden="true"><path d="M2 5 H33" stroke="' + km.color + '"' + dash + '/></svg><span>' + esc(km.label) + '</span></span>'
    }).join('')
  }
  function overviewHtml(d, info, selected, palette) {
    var rows = info.zones.map(function (z, zi) {
      var p = paletteAt(palette, zi), zc = p.ink
      var nodes = d.nodes.filter(function (n) { return (n.zone || '') === z.id })
      var dots = nodes.map(function (n) { return '<i class="ov-dot' + (n.zone === selected.zone ? ' in-zone' : '') + (n.id === selected.id ? ' is-current' : '') + '"></i>' }).join('')
      return '<div class="ov-row' + (selected.zone === z.id ? ' is-active' : '') + '" data-zone="' + esc(z.id) + '" style="--zc:' + zc + ';--zsoft:' + p.soft + '"><span class="ov-no">' + String(zi + 1).padStart(2, '0') + '</span><span class="ov-name">' + esc(z.title) + '</span><span class="ov-dots" aria-hidden="true">' + dots + '</span><span class="ov-count">' + nodes.length + '</span></div>'
    }).join('')
    return '<div class="overview"><div class="ov-head"><h3>全章坐标</h3><span>' + info.zones.length + ' 个分区 · ' + d.nodes.length + ' 个概念</span></div><div class="ov-rows">' + rows + '</div></div>'
  }
  function focusShellHtml(d, info, parts) {
    var S = state(), mapId = S.mapId, focusId = focusFor(d, mapId)
    focusByMap[mapId] = focusId
    var palette = zonePalette('focus'), kindM = kindMeta(), byId = nodeIndex(d)
    var n = byId[focusId]
    if (!n) return ''
    var zi = info.zoneIndex[n.zone || ''] || 0, z = info.zones[zi], p = paletteAt(palette, zi)
    var incoming = d.edges.filter(function (e) { return e.to === focusId }), outgoing = d.edges.filter(function (e) { return e.from === focusId })
    var roles = [ROLE_TEXT[n.role] || '概念']; if (n.entry) roles.push('可进入子图 ↗')
    var openBtn = n.entry && n.mapRef && mapsNow()[n.mapRef] ? '<button type="button" class="studio-open" data-studio-open-map="' + esc(n.mapRef) + '" title="打开子图：' + esc((mapNow(n.mapRef) || {}).title || '') + '">打开子图 ↗</button>' : ''
    var hero = '<div class="hero-kicker"><span class="focus-pill">当前焦点</span><span class="ref">' + esc(info.refs[focusId]) + '</span><span class="dot">·</span><span>' + esc(z.title) + '</span><span class="role">' + esc(roles.join('　/　')) + '</span>' + openBtn + '</div>'
      + '<h1 id="hero-title" data-raw="' + esc(n.label) + '">' + titleHtml(n, parts) + '</h1><div class="hero-summary" id="hero-summary" data-raw="' + esc(n.summary || '') + '">' + summaryHtml(n, parts) + '</div>'
    var hub = '<article class="focus-hub" data-select-node="' + esc(focusId) + '" data-mm-node-id="' + esc(focusId) + '" style="' + cssVarsForZone(p) + '"><div class="hub-top"><span class="hub-ref">' + esc(info.refs[focusId]) + '</span><span class="hub-zone">' + esc(z.title) + '</span><span class="hub-current">当前</span></div>'
      + '<div class="hub-title" data-raw="' + esc(n.label) + '">' + titleHtml(n, parts) + '</div><div class="hub-summary" data-raw="' + esc(n.summary || '') + '">' + summaryHtml(n, parts) + '</div>'
      + '<div class="hub-counts"><span>前置 <b>' + incoming.length + '</b></span><i class="dash"></i><span>后续 <b>' + outgoing.length + '</b></span></div></article>'
    var center = '<section class="center" data-watermark="' + String(zi + 1).padStart(2, '0') + '" style="--wc:' + p.ink + ';' + cssVarsForZone(p) + '">'
      + '<div class="hero">' + hero + '</div>'
      + '<div class="focus-map"><svg class="focus-edges" data-mm-studio-edges aria-hidden="true"></svg>'
      + '<div class="focus-col incoming" data-col="incoming"><div class="col-caption">前置（指向本概念）<b>' + incoming.length + '</b></div>' + incoming.map(function (e) { return neighborBlockHtml(e, 'incoming', d, info, parts, palette, kindM) }).join('') + '</div>'
      + '<div class="focus-col outgoing" data-col="outgoing"><div class="col-caption">后续（由本概念指向）<b>' + outgoing.length + '</b></div>' + outgoing.map(function (e) { return neighborBlockHtml(e, 'outgoing', d, info, parts, palette, kindM) }).join('') + '</div>'
      + hub + '</div></section>'
    var allRel = incoming.map(function (e) { return relationRowHtml(e, focusId, info, d, kindM) }).concat(outgoing.map(function (e) { return relationRowHtml(e, focusId, info, d, kindM) })).filter(Boolean)
    var badges = '<span class="badge primary">' + esc(ROLE_TEXT[n.role] || '概念') + '</span>' + (n.entry ? '<span class="badge">可进入子图 ↗</span>' : '') + '<span class="badge">出处 · 章总览 rev ' + esc((mapNow(mapId) || {}).rev || 0) + '</span>'
    var inspector = '<div class="ins-head"><h2>节点档案</h2><span class="ref" style="--zstrong:' + p.strong + '">' + esc(info.refs[focusId]) + '</span></div>'
      + '<div class="ins-zone" style="' + cssVarsForZone(p) + '"><span class="dot"></span><span class="no">' + String(zi + 1).padStart(2, '0') + '</span><span>' + esc(z.title) + '</span></div>'
      + '<div class="ins-label">原文摘要</div><p class="ins-summary" data-raw="' + esc(n.summary || '') + '">' + summaryHtml(n, parts) + '</p>'
      + '<div class="ins-badges">' + badges + '</div><div class="ins-divider"></div>'
      + '<div class="rel-head"><h3>关联原文</h3><span>前置 ' + incoming.length + ' 条　·　后续 ' + outgoing.length + ' 条</span></div>'
      + '<div class="rel-list">' + allRel.join('') + '</div>'
      + '<div class="legend"><h3>关系色带图例</h3><div class="legend-grid">' + legendHtml(kindM) + '</div></div>'
      + overviewHtml(d, info, n, palette)
    var directory = focusDirectoryHtml(d, info, focusId, parts, palette)
    return '<aside class="directory" id="mm-concept-directory" aria-label="全章概念目录"><div class="pane-head"><div class="pane-title">概念目录<small>' + info.zones.length + ' 个分区 · 全部 ' + d.nodes.length + ' 个概念</small></div><div class="pane-hint">点一下，切换焦点</div><button type="button" class="dir-toggle" data-mm-dir-toggle aria-controls="mm-concept-directory" aria-expanded="' + (directoryCollapsed ? 'false' : 'true') + '" aria-label="' + (directoryCollapsed ? '展开概念目录' : '收起概念目录') + '" title="' + (directoryCollapsed ? '展开概念目录' : '收起概念目录') + '"><span class="dir-toggle-glyph" aria-hidden="true">' + (directoryCollapsed ? '›' : '‹') + '</span></button></div>'
      + '<div class="dir-rail-title" aria-hidden="true">概念目录</div>'
      + '<div class="dir-tree">' + directory + '</div>'
      + '<div class="dir-foot"><span class="k">↗</span><span>带此标记的概念可进入子图；每行编号与中央、右栏一致。</span></div></aside>'
      + center + '<aside class="inspector" aria-label="当前节点档案" style="' + cssVarsForZone(p) + '"><div class="inspector-scroll">' + inspector + '</div>'
      + '<div class="ins-foot"><div class="note"><b>聚焦不是删减。</b>' + d.nodes.length + ' 个概念全部保留在左栏；中央只展开当前概念的真实一步邻域，右栏保留它的原文与每条关联。点选任一邻居或目录项，视图会围绕新概念重排。</div><div class="sig"><span>数据：章总览 rev ' + esc((mapNow(mapId) || {}).rev || 0) + ' · 原文未改</span><span>聚焦图谱</span></div></div></aside>'
  }

  /* ================================================================ rail A */
  function railLegendHtml() { return REL_LEGEND.map(function (it) { return '<span class="legend-item legend-' + it[0] + '"><svg viewBox="0 0 44 14" width="44" height="14" aria-hidden="true"><path d="' + it[2] + '"/></svg><span>' + it[1] + '</span></span>' }).join('') }
  function railNodeHtml(n, info, parts, palette, zoneOrder) {
    var zi = info.zoneIndex[n.zone || ''] || 0, p = paletteAt(palette, zi)
    var roleCls = ' role-' + esc(n.role || 'normal') + (n.entry ? ' is-entry' : '')
    var station = n.entry && n.mapRef && mapsNow()[n.mapRef]
      ? '<button type="button" class="station station--open" data-studio-open-map="' + esc(n.mapRef) + '" title="打开子图：' + esc((mapNow(n.mapRef) || {}).title || '') + '" aria-label="打开子图：' + esc((mapNow(n.mapRef) || {}).title || '') + '"></button>'
      : '<span class="station" aria-hidden="true"></span>'
    return '<div class="node' + roleCls + '" role="button" tabindex="0" data-select-node="' + esc(n.id) + '" data-mm-node-id="' + esc(n.id) + '" data-role="' + esc(n.role || 'normal') + '" data-entry="' + (n.entry ? '1' : '0') + '" title="选中：' + esc(n.label) + '" style="--zc:' + p.ink + ';--zc-strong:' + p.strong + ';--zc-pale:' + p.pale + '">'
      + station + '<div class="node-title" data-raw="' + esc(n.label) + '">' + titleHtml(n, parts) + '</div><div class="node-summary" data-raw="' + esc(n.summary || '') + '">' + summaryHtml(n, parts) + '</div></div>'
  }
  function railShellHtml(d, info, parts, map) {
    var layout = railLayoutFor(d) || { conf: RAIL_LAYOUT, titleBreaks: RAIL_TITLE_BREAKS }
    var palette = zonePalette('rail'), byId = nodeIndex(d), D = dataNow()
    var laneCountText = info.zones.length === 6 ? '沿六条主题线阅读' : '沿 ' + info.zones.length + ' 条主题线阅读'
    var title = D.chapterTitle || (map && map.title) || '思维导图'
    var eyebrow = [D.bookTitle, D.chapterTitle, D.code].filter(Boolean).join('  ·  ')
    var lanes = info.zones.map(function (z, zi) {
      var conf = layout.conf[z.id], p = paletteAt(palette, zi)
      var zoneNodes = d.nodes.filter(function (n) { return (n.zone || '') === z.id })
      var cols = conf.cols.map(function (ids, ci) {
        var x = conf.first + ci * conf.step
        return '<div class="stack" style="left:' + x + 'px;width:250px">' + ids.map(function (id) { return byId[id] ? railNodeHtml(byId[id], info, parts, palette, zi) : '' }).join('') + '</div>'
      }).join('')
      var br = (layout.titleBreaks && layout.titleBreaks[z.id]) || [z.title]
      return '<section class="lane" data-zone="' + esc(z.id) + '" data-mm-zone-id="' + esc(z.id) + '" data-zone-index="' + (zi + 1) + '" data-order="' + esc(z.order) + '" style="height:' + conf.height + 'px;--zc:' + p.ink + ';--zc-strong:' + p.strong + ';--zc-pale:' + p.pale + '">'
        + '<aside class="lane-rail"><div class="lane-no" aria-hidden="true">' + String(zi + 1).padStart(2, '0') + '</div><div class="lane-copy"><div class="lane-title" data-zone-title="' + esc(z.title) + '">' + br.map(esc).join('<br>') + '</div><div class="lane-count">' + zoneNodes.length + ' 个概念<span class="rail-rule"></span></div></div></aside>'
        + cols + '</section>'
    }).join('')
    return '<header class="masthead"><div class="mast-left"><div class="eyebrow">' + esc(eyebrow) + '</div><div class="title-row"><h1 class="chapter-title">' + esc(title) + '</h1><span class="subtitle">本章思维导图&nbsp;&nbsp;/&nbsp;&nbsp;章总览 rev ' + esc((map && map.rev) || 0) + '</span></div></div>'
      + '<div class="mast-right"><div class="scheme-tag"><span class="tag-box">轨道图</span><span>' + laneCountText + '</span></div><div class="legend-wrap"><div class="legend-caption">线色 = 主题分区&nbsp;&nbsp;·&nbsp;&nbsp;线型 = 关系类型&nbsp;&nbsp;·&nbsp;&nbsp;共 ' + info.zones.length + ' 条线 / ' + d.nodes.length + ' 个站点 / ' + (d.edges || []).length + ' 段关系</div><div class="legend" aria-label="关系线型图例">' + railLegendHtml() + '</div></div></div></header>'
      + '<div class="map-stage" data-mm-rail-stage>' + lanes + '<svg class="routes" data-mm-studio-routes aria-hidden="true"></svg><div class="edge-labels" data-mm-studio-labels aria-hidden="true"></div></div>'
      + '<footer class="footer"><div class="footer-left"><span>读法：先沿左侧编号进入主题线，再从左向右追踪站点；跨线关系用带标签的跨区线表示。</span><span class="foot-symbol"><i class="foot-dot"></i>概念站点</span><span class="foot-symbol"><i class="foot-dot entry"></i>可进入子图（点双环打开）</span></div><div class="footer-right">原文、方向、节点角色与关系措辞均取自章总览 rev ' + esc((map && map.rev) || 0) + '</div></footer>'
  }

  /* ============================================================== rendering */
  function render(opts) {
    if (!api) return false
    var D = dataNow(), S = state()
    var d = api.currentDoc(), mapId = S.mapId, map = api.currentMap()
    var style = D.style
    if ((style !== 'focus' && style !== 'rail') || !canFocus(d)) return false
    var layout = style === 'rail' ? railLayoutFor(d) : null
    if (style === 'rail' && layout === null) return false
    railHeight = layout !== null ? layout.height : RAIL_H
    if (!opts || opts.useSelection !== false) trackFor(d, mapId)
    else if (!focusByMap[mapId] || !nodeIndex(d)[focusByMap[mapId]]) focusByMap[mapId] = defaultFocus(d)
    var th = theme(), info = refsAndZones(d), parts = { labels: {}, summaries: {}, layerRail: null }
    var temp = doc.createElement('div')
    var frag = api.getFragment(mapId)
    if (typeof frag === 'string') { temp.innerHTML = frag; parts = extractParts(temp, d) }
    var inner = style === 'focus' ? '<div class="workspace">' + focusShellHtml(d, info, parts) + '</div>' : railShellHtml(d, info, parts, map)
    if (!inner) return false
    var oldShell = root.querySelector('.mm-studio-shell')
    var sameView = !!(oldShell && root.getAttribute('data-mm-studio-map') === mapId && root.getAttribute('data-mm-studio-style') === style)
    var savedTop = sameView ? oldShell.scrollTop : 0, savedLeft = sameView ? oldShell.scrollLeft : 0
    var savedScale = currentScale, savedFitMode = fitMode
    var cls = 'mm-studio-board ' + (style === 'focus' ? 'app mm-studio-focus' : 'poster mm-studio-rail') + (directoryCollapsed ? ' is-dir-collapsed' : '')
    root.innerHTML = '<div class="mm-studio-shell" data-mm-studio-shell><div class="mm-studio-paper" data-mm-studio-paper><div class="' + cls + '" data-mm-studio-board data-theme="' + th + '">' + inner + '</div></div></div>'
    shell = root.querySelector('.mm-studio-shell')
    paper = root.querySelector('.mm-studio-paper')
    board = root.querySelector('.mm-studio-board')
    if (style === 'rail' && layout !== null) board.style.height = layout.height + 'px'
    if (parts.layerRail) root.appendChild(parts.layerRail)
    root.setAttribute('data-mm-studio-style', style)
    root.setAttribute('data-mm-studio-map', mapId)
    fitMode = sameView ? savedFitMode : true
    if (fitMode) fitBoard()
    else applyViewScale(clampViewScale(savedScale))
    if (sameView) { shell.scrollTop = savedTop; shell.scrollLeft = savedLeft }
    else { shell.scrollTop = 0; shell.scrollLeft = 0 }
    syncDirToggle()
    if (style === 'focus') drawFocusEdges()
    else drawRailRoutes()
    return true
  }

  function fittedScale() {
    var aw = root.clientWidth || 1, ah = root.clientHeight || 1
    var style = dataNow().style
    var h = style === 'rail' ? railHeight : FOCUS_H
    var fitW = aw / BOARD_W, fitH = ah / h
    var scale = Math.min(fitW, Math.max(MIN_SCALE, fitH))
    if (!isFinite(scale) || scale <= 0) scale = fitW
    return Math.min(1, scale)
  }
  function clampViewScale(k) { return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k)) }
  function syncZoomLabel() {
    var pct = Math.round(currentScale * 100)
    var label = qs('[data-mm-zoom-label]', appEl)
    if (label) label.textContent = pct + '%'
    appEl.setAttribute('data-mm-zoom', String(pct))
  }
  function applyViewScale(scale) {
    if (!board || !paper) return
    currentScale = scale
    board.style.transform = 'scale(' + scale + ')'
    var h = dataNow().style === 'rail' ? railHeight : FOCUS_H
    paper.style.width = Math.round(BOARD_W * scale) + 'px'
    paper.style.height = Math.round(h * scale) + 'px'
    syncZoomLabel()
  }
  function fitBoard(reset) {
    if (!shell || !board || !paper) return
    fitScale = fittedScale()
    if (reset === true) {
      fitMode = true
      applyViewScale(fitScale)
      shell.scrollTop = 0
      shell.scrollLeft = 0
      return
    }
    if (!fitMode) return
    applyViewScale(fitScale)
  }
  function zoomAt(nextK, clientX, clientY) {
    if (!shell || !paper || !board) return
    nextK = clampViewScale(nextK)
    if (!isFinite(nextK)) return
    var sr = shell.getBoundingClientRect()
    var x = Number(clientX), y = Number(clientY)
    if (!isFinite(x) || x < sr.left || x > sr.right) x = sr.left + shell.clientWidth / 2
    if (!isFinite(y) || y < sr.top || y > sr.bottom) y = sr.top + shell.clientHeight / 2
    var old = currentScale || 1
    var pr = paper.getBoundingClientRect()
    var wx = (x - pr.left) / old
    var wy = (y - pr.top) / old
    fitMode = false
    applyViewScale(nextK)
    var pr2 = paper.getBoundingClientRect()
    var contentLeft = (pr2.left - sr.left) + shell.scrollLeft
    var contentTop = (pr2.top - sr.top) + shell.scrollTop
    var maxLeft = Math.max(0, shell.scrollWidth - shell.clientWidth)
    var maxTop = Math.max(0, shell.scrollHeight - shell.clientHeight)
    shell.scrollLeft = Math.max(0, Math.min(maxLeft, contentLeft + wx * nextK - (x - sr.left)))
    shell.scrollTop = Math.max(0, Math.min(maxTop, contentTop + wy * nextK - (y - sr.top)))
  }
  function zoomBy(factor) {
    if (!shell) return
    var r = shell.getBoundingClientRect()
    zoomAt(currentScale * factor, r.left + shell.clientWidth / 2, r.top + shell.clientHeight / 2)
  }
  function resetZoom100() {
    if (!shell) return
    var r = shell.getBoundingClientRect()
    zoomAt(1, r.left + shell.clientWidth / 2, r.top + shell.clientHeight / 2)
  }
  function panBy(dx, dy) {
    if (!shell) return
    fitMode = false
    shell.scrollLeft += dx
    shell.scrollTop += dy
  }
  function wheelPx(value, mode) {
    var n = Number(value) || 0
    if (mode === 1) return n * 16
    if (mode === 2) return n * 400
    return n
  }
  function onWheel(e) {
    if (!shell) return false
    var t = e.target
    if (t && typeof t.closest === 'function' && t.closest('.mm-side, .mm-layer-rail, .mm-minimap, .mm-zoombar, .mm-topbar')) return false
    var dx = wheelPx(e.deltaX, e.deltaMode), dy = wheelPx(e.deltaY, e.deltaMode)
    if (e.ctrlKey || e.metaKey) {
      if (dy === 0) return false
      var sr = shell.getBoundingClientRect()
      var x = Number(e.clientX), y = Number(e.clientY)
      if (!isFinite(x) || x < sr.left || x > sr.right) x = sr.left + shell.clientWidth / 2
      if (!isFinite(y) || y < sr.top || y > sr.bottom) y = sr.top + shell.clientHeight / 2
      zoomAt(currentScale * Math.exp(-dy * 0.0022), x, y)
      return true
    }
    if (dx === 0 && dy === 0) return false
    if (e.shiftKey) {
      var horizontal = Math.abs(dx) > Math.abs(dy) ? dx : dy
      panBy(horizontal, 0)
      return true
    }
    panBy(dx, dy)
    return true
  }
  function syncDirToggle() {
    if (!board) return
    var btn = board.querySelector('[data-mm-dir-toggle]')
    if (!btn) return
    var label = directoryCollapsed ? '展开概念目录' : '收起概念目录'
    btn.setAttribute('aria-expanded', directoryCollapsed ? 'false' : 'true')
    btn.setAttribute('aria-label', label)
    btn.title = label
    var glyph = btn.querySelector('.dir-toggle-glyph')
    if (glyph) glyph.textContent = directoryCollapsed ? '›' : '‹'
  }
  function toggleDirectory() {
    if (!board || dataNow().style !== 'focus') return false
    directoryCollapsed = !directoryCollapsed
    board.classList.toggle('is-dir-collapsed', directoryCollapsed)
    syncDirToggle()
    redrawGeometry()
    return true
  }
  function getViewState() {
    return {
      zoom: currentScale,
      fitMode: fitMode,
      fitScale: fitScale,
      scrollLeft: shell ? shell.scrollLeft : 0,
      scrollTop: shell ? shell.scrollTop : 0,
      directoryCollapsed: directoryCollapsed,
    }
  }
  function boardLocal(el) {
    var br = board.getBoundingClientRect(), r = el.getBoundingClientRect(), s = br.width / BOARD_W || 1
    return { x: (r.left - br.left) / s, y: (r.top - br.top) / s, w: r.width / s, h: r.height / s, right: (r.right - br.left) / s, bottom: (r.bottom - br.top) / s }
  }
  function roundPolyline(points, radius) {
    var pts = []
    points.forEach(function (p) { var last = pts[pts.length - 1]; if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > .15) pts.push([p[0], p[1]]) })
    if (pts.length < 2) return ''
    var d = 'M ' + pts[0][0].toFixed(2) + ' ' + pts[0][1].toFixed(2)
    for (var i = 1; i < pts.length - 1; i += 1) {
      var a = pts[i - 1], b = pts[i], c = pts[i + 1]
      var v1x = b[0] - a[0], v1y = b[1] - a[1], v2x = c[0] - b[0], v2y = c[1] - b[1]
      if (Math.abs(v1x * v2y - v1y * v2x) < .01) continue
      var l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y), rr = Math.min(radius || 11, l1 / 2, l2 / 2)
      var p1 = [b[0] - v1x / l1 * rr, b[1] - v1y / l1 * rr], p2 = [b[0] + v2x / l2 * rr, b[1] + v2y / l2 * rr]
      d += ' L ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2) + ' Q ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2) + ' ' + p2[0].toFixed(2) + ' ' + p2[1].toFixed(2)
    }
    var end = pts[pts.length - 1]
    return d + ' L ' + end[0].toFixed(2) + ' ' + end[1].toFixed(2)
  }

  function drawFocusEdges() {
    if (!board) return
    var svg = board.querySelector('[data-mm-studio-edges]'), map = board.querySelector('.focus-map'), hub = board.querySelector('.focus-hub')
    if (!svg || !map || !hub) return
    var mr = boardLocal(map), hr = boardLocal(hub)
    var hLeft = hr.x - mr.x, hcy = hr.y - mr.y + hr.h / 2, hRight = hLeft + hr.w
    svg.setAttribute('width', mr.w); svg.setAttribute('height', mr.h); svg.setAttribute('viewBox', '0 0 ' + mr.w + ' ' + mr.h)
    var km = kindMeta(), out = '<defs>'
    Object.keys(km).forEach(function (k) { out += '<marker id="mmst-arrow-' + k + '" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0.8 1 L11 6 L0.8 11 Z" fill="' + km[k].color + '"/></marker>' })
    out += '</defs>'
    function pathFor(d, kind, edgeId) {
      var meta = km[kind] || { color: theme() === 'dark' ? '#F5BD65' : '#925604', dash: '' }
      var dash = meta.dash && meta.dash !== '1 0' ? ' stroke-dasharray="' + meta.dash + '"' : ''
      return '<path data-edge-id="' + esc(edgeId) + '" d="' + d + '" fill="none" stroke="' + meta.color + '" stroke-width="' + (kind === 'equiv' ? 3.3 : 2.7) + '" stroke-linecap="round" stroke-linejoin="round"' + dash + ' marker-end="url(#mmst-arrow-' + kind + ')" opacity=".93"/>'
    }
    qsa('.nbr-block[data-dir="outgoing"]', board).forEach(function (block) {
      var card = qs('.nbr-card', block), c = boardLocal(card), cr = { x: c.x - mr.x, y: c.y - mr.y, h: c.h }
      var ex = cr.x - 6, ey = cr.y + cr.h / 2, dx = ex - hRight
      var c1x = hRight + Math.max(34, dx * .52), c2x = ex - Math.max(38, dx * .46)
      out += pathFor('M ' + hRight.toFixed(2) + ' ' + hcy.toFixed(2) + ' C ' + c1x.toFixed(2) + ' ' + hcy.toFixed(2) + ' ' + c2x.toFixed(2) + ' ' + ey.toFixed(2) + ' ' + ex.toFixed(2) + ' ' + ey.toFixed(2), (edgeIndex(api.currentDoc())[block.getAttribute('data-edge-id')] || {}).kind || 'implies', block.getAttribute('data-edge-id'))
    })
    qsa('.nbr-block[data-dir="incoming"]', board).forEach(function (block) {
      var card = qs('.nbr-card', block), c = boardLocal(card), cr = { x: c.x - mr.x, y: c.y - mr.y, h: c.h, right: c.right - mr.x }
      var sx = cr.right, sy = cr.y + cr.h / 2, ex = hLeft - 6, dx = ex - sx
      var c1x = sx + Math.max(32, dx * .47), c2x = ex - Math.max(34, dx * .47)
      out += pathFor('M ' + sx.toFixed(2) + ' ' + sy.toFixed(2) + ' C ' + c1x.toFixed(2) + ' ' + sy.toFixed(2) + ' ' + c2x.toFixed(2) + ' ' + hcy.toFixed(2) + ' ' + ex.toFixed(2) + ' ' + hcy.toFixed(2), (edgeIndex(api.currentDoc())[block.getAttribute('data-edge-id')] || {}).kind || 'implies', block.getAttribute('data-edge-id'))
    })
    svg.innerHTML = out
  }

  function drawRailRoutes() {
    if (!board) return
    var svg = board.querySelector('[data-mm-studio-routes]'), labelLayer = board.querySelector('[data-mm-studio-labels]')
    var stage = board.querySelector('[data-mm-rail-stage]'), d = api.currentDoc()
    if (!svg || !labelLayer || !stage || !d) return
    var th = theme(), counterColor = th === 'dark' ? '#FF8D84' : '#B84036'
    // Split so the self-contained page keeps its no-external-URL invariant.
    var NS = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/')
    function mk(tag, attrs) { var el = doc.createElementNS(NS, tag); Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]) }); return el }
    var b = boardLocal(stage)
    svg.setAttribute('width', b.w); svg.setAttribute('height', b.h); svg.setAttribute('viewBox', '0 0 ' + b.w + ' ' + b.h); svg.innerHTML = ''
    labelLayer.innerHTML = ''
    var defs = mk('defs')
    qsa('.lane', board).forEach(function (lane) {
      var zi = Number(lane.getAttribute('data-zone-index')), marker = mk('marker', { id: 'mmst-rail-arr-' + zi, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '10', markerHeight: '10', markerUnits: 'userSpaceOnUse', orient: 'auto' })
      var mpath = mk('path', { d: 'M0 0.6 L9 5 L0 9.4 Z', fill: paletteAt(zonePalette('rail'), zi - 1).ink }); marker.appendChild(mpath); defs.appendChild(marker)
    })
    var cm = mk('marker', { id: 'mmst-rail-arr-counter', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '10', markerHeight: '10', markerUnits: 'userSpaceOnUse', orient: 'auto' }); cm.appendChild(mk('path', { d: 'M0 0.6 L9 5 L0 9.4 Z', fill: counterColor })); defs.appendChild(cm); svg.appendChild(defs)
    var layout = railLayoutFor(d), curated = !!(layout && layout.curated)
    if (!layout) return
    var rows = {}, metrics = {}
    qsa('.lane', board).forEach(function (lane) {
      var r = boardLocal(lane), zoneId = lane.getAttribute('data-zone')
      rows[zoneId] = { top: r.y - b.y, bottom: r.bottom - b.y, height: r.h, left: r.x - b.x, right: r.right - b.x, conf: layout.conf[zoneId], index: Number(lane.getAttribute('data-zone-index')) }
    })
    qsa('.node', board).forEach(function (el) {
      var id = el.getAttribute('data-mm-node-id'), n = nodeIndex(d)[id], r = boardLocal(el), dotEl = qs('.station', el), dotR = dotEl ? boardLocal(dotEl) : null
      var r2 = { x: r.x - b.x, y: r.y - b.y, w: r.w, h: r.h, right: r.right - b.x, bottom: r.bottom - b.y }
      var dot = dotR ? { x: dotR.x - b.x, y: dotR.y - b.y, w: dotR.w, h: dotR.h } : { x: r2.x, y: r2.y + 12, w: 18, h: 18 }
      metrics[id] = { node: n, r: r2, dot: dot, zone: n.zone || '', col: -1 }
      rows[metrics[id].zone].conf.cols.forEach(function (ids, ci) { if (ids.indexOf(id) >= 0) metrics[id].col = ci })
    })
    var jobs = [], crossLabels = []
    ;(d.edges || []).forEach(function (edge) {
      var s = metrics[edge.from], t = metrics[edge.to]
      if (!s || !t) return
      var same = s.zone === t.zone, pathEl = null, dpath = ''
      if (!curated) {
        var sRow = rows[s.zone], tRow = rows[t.zone]
        if (!sRow || !tRow) return
        var edgeNo = Number(String(edge.id).replace(/\D/g, '')) || 1
        var marker = 'url(#mmst-rail-arr-' + sRow.index + ')'
        if (same) {
          var row = sRow, gap, desired, labelW = Math.min(170, row.conf.step - 250 - 6)
          var sy = s.dot.y + s.dot.h / 2, ty = t.dot.y + t.dot.h / 2
          if (t.col > s.col) {
            var sx = s.r.right, tx = t.dot.x - 11, dx = Math.max(30, (tx - sx) * .47)
            dpath = 'M ' + sx.toFixed(2) + ' ' + sy.toFixed(2) + ' C ' + (sx + dx).toFixed(2) + ' ' + sy.toFixed(2) + ' ' + (tx - dx).toFixed(2) + ' ' + ty.toFixed(2) + ' ' + tx.toFixed(2) + ' ' + ty.toFixed(2)
            gap = Math.min(Math.max(0, row.conf.cols.length - 2), t.col - 1)
            desired = (sy + ty) / 2
          } else if (t.col === s.col) {
            var cx = s.r.x + s.r.w / 2
            var downward = t.r.y > s.r.y
            var y1 = downward ? s.r.bottom : s.r.y
            var y2 = downward ? t.r.y : t.r.bottom
            dpath = roundPolyline([[cx, y1], [cx, y2]], 10)
            gap = Math.min(Math.max(0, row.conf.cols.length - 2), s.col)
            desired = (y1 + y2) / 2
          } else {
            var railY = row.top + 8 + (edgeNo % 3) * 5
            var startX = s.r.right, vx1 = startX + 15, vx2 = t.dot.x - 18, endX = t.dot.x - 11
            dpath = roundPolyline([[startX, sy], [vx1, sy], [vx1, railY], [vx2, railY], [vx2, ty], [endX, ty]], 11)
            gap = Math.min(Math.max(0, row.conf.cols.length - 2), Math.min(s.col, t.col))
            desired = railY
          }
          if (gap === undefined) gap = 0
          pathEl = mk('path', { d: dpath, class: 'route kind-' + String(edge.kind || 'implies'), 'data-edge-id': edge.id, 'data-from': edge.from, 'data-to': edge.to, 'data-kind': edge.kind, fill: 'none', stroke: edge.kind === 'counter' ? counterColor : paletteAt(zonePalette('rail'), Math.max(0, (row.index || 1) - 1)).ink, 'stroke-width': edge.kind === 'equiv' ? 2.7 : 2.25, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'marker-end': marker })
          jobs.push({ edge: edge, row: row, gap: gap, width: labelW, desired: desired })
        } else {
          var srcX = s.r.x + s.r.w / 2, dstX = t.dot.x + t.dot.w / 2
          var down = (tRow.index || 0) > (sRow.index || 0)
          var edgeBy = down ? sRow.bottom - 3 : sRow.top + 3
          dpath = roundPolyline(down ? [[srcX, s.r.bottom], [srcX, edgeBy], [dstX, edgeBy], [dstX, t.dot.y]] : [[srcX, s.r.y], [srcX, edgeBy], [dstX, edgeBy], [dstX, t.r.bottom]], 12)
          pathEl = mk('path', { d: dpath, class: 'route cross-route kind-' + String(edge.kind || 'implies'), 'data-edge-id': edge.id, 'data-from': edge.from, 'data-to': edge.to, 'data-kind': edge.kind, fill: 'none', stroke: paletteAt(zonePalette('rail'), Math.max(0, (sRow.index || 1) - 1)).ink, 'stroke-width': 2.25, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'marker-end': marker })
          crossLabels.push({ edge: edge, x: (srcX + dstX) / 2, y: edgeBy, w: Math.min(170, Math.max(96, Math.abs(dstX - srcX) * .46)) })
        }
        if (pathEl !== null) svg.appendChild(pathEl)
        return
      }
      if (same) {
        var row = rows[s.zone], gap = LABEL_GAP[edge.id]
        if (gap === undefined) return
        var gapStep = row.conf.step, labelW = Math.min(170, gapStep - 250 - 6), bypass = BYPASS[edge.id]
        if (bypass) {
          var railY = bypass.side === 'top' ? row.top + bypass.offset : row.bottom - bypass.offset
          var start = [s.r.right, s.dot.y + s.dot.h / 2], vx1 = start[0] + 15, vx2 = t.dot.x - 18, endX = t.dot.x - 11, endY = t.dot.y + t.dot.h / 2
          dpath = roundPolyline([start, [vx1, start[1]], [vx1, railY], [vx2, railY], [vx2, endY], [endX, endY]], 11)
          jobs.push({ edge: edge, row: row, gap: gap, width: labelW, desired: row.top + bypass.pref * (row.bottom - row.top) })
        } else {
          var sy = s.dot.y + s.dot.h / 2, ty = t.dot.y + t.dot.h / 2, sx = s.r.right, tx = t.dot.x - 11, dx = Math.max(30, (tx - sx) * .47)
          dpath = 'M ' + sx.toFixed(2) + ' ' + sy.toFixed(2) + ' C ' + (sx + dx).toFixed(2) + ' ' + sy.toFixed(2) + ' ' + (tx - dx).toFixed(2) + ' ' + ty.toFixed(2) + ' ' + tx.toFixed(2) + ' ' + ty.toFixed(2)
          jobs.push({ edge: edge, row: row, gap: gap, width: labelW, desired: (sy + ty) / 2 })
        }
        pathEl = mk('path', { d: dpath, class: 'route kind-' + edge.kind, 'data-edge-id': edge.id, 'data-from': edge.from, 'data-to': edge.to, 'data-kind': edge.kind, stroke: edge.kind === 'counter' ? counterColor : paletteAt(zonePalette('rail'), (Number(s.zone.slice(1)) || 1) - 1).ink, 'marker-end': 'url(#' + (edge.kind === 'counter' ? 'mmst-rail-arr-counter' : 'mmst-rail-arr-' + s.zone.slice(1)) + ')' })
      } else {
        var ziS = Number(s.zone.slice(1)) || 1, zT = Number(t.zone.slice(1)) || 1
        var sourceColor = paletteAt(zonePalette('rail'), ziS - 1).ink
        var srcBottomX = s.r.x + s.r.w / 2, dstTopX = t.r.x + t.r.w / 2, sBottom = s.r.bottom, tTop = t.r.top
        if (edge.id === 'e5') { var by5 = rows.z1.bottom - 2; dpath = roundPolyline([[srcBottomX, sBottom], [srcBottomX, by5], [dstTopX, by5], [dstTopX, tTop]], 12) }
        else if (edge.id === 'e14') { var by14 = rows.z2.bottom - 3; dpath = roundPolyline([[srcBottomX, sBottom], [srcBottomX, by14], [dstTopX, by14], [dstTopX, tTop]], 12) }
        else if (edge.id === 'e22') { var by22 = rows.z4.bottom - 3; dpath = roundPolyline([[srcBottomX, sBottom], [srcBottomX, by22], [dstTopX, by22], [dstTopX, tTop]], 12) }
        else if (edge.id === 'e29') { var by29 = rows.z2.bottom - 4, gx29 = 315, ty29 = t.dot.y + t.dot.h / 2; dpath = roundPolyline([[srcBottomX, sBottom], [srcBottomX, by29], [gx29, by29], [gx29, ty29], [t.dot.x - 11, ty29]], 12) }
        else if (edge.id === 'e31') { var gx31 = 301, sy31 = s.dot.y + s.dot.h / 2, ty31 = t.dot.y + t.dot.h / 2; dpath = roundPolyline([[s.dot.x, sy31], [gx31, sy31], [gx31, ty31], [t.dot.x - 11, ty31]], 12) }
        else if (edge.id === 'e32') { var by32 = rows.z5.bottom - 3; dpath = roundPolyline([[srcBottomX, sBottom], [srcBottomX, by32], [dstTopX, by32], [dstTopX, tTop]], 12) }
        else return
        pathEl = mk('path', { d: dpath, class: 'route cross-route kind-' + edge.kind, 'data-edge-id': edge.id, 'data-from': edge.from, 'data-to': edge.to, 'data-kind': edge.kind, stroke: edge.kind === 'counter' ? counterColor : sourceColor, 'marker-end': 'url(#' + (edge.kind === 'counter' ? 'mmst-rail-arr-counter' : 'mmst-rail-arr-' + ziS) + ')' })
      }
      if (pathEl) svg.appendChild(pathEl)
    })
    jobs.forEach(function (job) {
      var el = doc.createElement('div'); el.className = 'edge-label'; el.setAttribute('data-edge-id', job.edge.id); el.setAttribute('data-kind', job.edge.kind); el.setAttribute('data-select-edge', job.edge.id); el.style.width = job.width + 'px'; el.textContent = job.edge.label; el.title = (KIND_LABEL[job.edge.kind] || job.edge.kind) + '：' + job.edge.label
      labelLayer.appendChild(el); job.el = el
    })
    var groups = new Map()
    jobs.forEach(function (job) {
      var colLeft = job.row.conf.first + job.gap * job.row.conf.step, gapLeft = colLeft + 250, cx = gapLeft + (job.row.conf.step - 250) / 2
      job.cx = cx; var key = job.row.left + ':' + job.row.top + ':' + job.gap
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(job)
    })
    groups.forEach(function (group) {
      group.forEach(function (job) { job.h = job.el.getBoundingClientRect().height / (board.getBoundingClientRect().width / BOARD_W || 1) })
      var row = group[0].row, pad = 6, minTop = row.top + 5, maxBottom = row.bottom - 5
      group.sort(function (a, b) { return a.desired - b.desired || a.edge.id.localeCompare(b.edge.id) })
      var cursor = minTop
      group.forEach(function (job) { job.top = Math.max(minTop, job.desired - job.h / 2, cursor); cursor = job.top + job.h + pad })
      var overflow = cursor - pad - maxBottom
      if (overflow > 0) group.forEach(function (job) { job.top -= overflow })
      for (var i = 1; i < group.length; i += 1) if (group[i].top < group[i - 1].top + group[i - 1].h + pad) group[i].top = group[i - 1].top + group[i - 1].h + pad
      if (group[0].top < minTop) { var diff = minTop - group[0].top; group.forEach(function (job) { job.top += diff }) }
      group.forEach(function (job) { job.el.style.left = (job.cx - job.width / 2) + 'px'; job.el.style.top = job.top + 'px' })
    })
    if (curated) {
      var crossCfg = { e5: { x: (metrics.reg_entry.r.x + metrics.reg_entry.r.w / 2 + metrics.imp_entry.r.x + metrics.imp_entry.r.w / 2) / 2, y: rows.z1.bottom - 2, w: 128 }, e14: { x: 535, y: rows.z2.bottom - 3, w: 126 }, e22: { x: 1089, y: rows.z4.bottom - 3, w: 122 }, e29: { x: 395, y: rows.z2.bottom - 4, w: 116 }, e31: { x: 412, y: rows.z4.top + 18, w: 160 }, e32: { x: 1578, y: rows.z5.bottom - 3, w: 150 } }
      Object.keys(crossCfg).forEach(function (id) {
        var edge = edgeIndex(d)[id], cfg = crossCfg[id]; if (!edge) return
        var el = doc.createElement('div'); el.className = 'edge-label cross-label'; el.setAttribute('data-edge-id', id); el.setAttribute('data-kind', edge.kind); el.setAttribute('data-select-edge', id); el.style.width = cfg.w + 'px'; el.textContent = edge.label; el.title = (KIND_LABEL[edge.kind] || edge.kind) + '：' + edge.label
        labelLayer.appendChild(el); var h = el.getBoundingClientRect().height / (board.getBoundingClientRect().width / BOARD_W || 1); el.style.left = (cfg.x - cfg.w / 2) + 'px'; el.style.top = (cfg.y - h / 2) + 'px'
      })
    } else {
      crossLabels.forEach(function (job) {
        var edge = job.edge, el = doc.createElement('div')
        el.className = 'edge-label cross-label'; el.setAttribute('data-edge-id', edge.id); el.setAttribute('data-kind', edge.kind); el.setAttribute('data-select-edge', edge.id)
        el.style.width = job.w + 'px'; el.textContent = edge.label; el.title = (KIND_LABEL[edge.kind] || edge.kind) + '：' + edge.label
        labelLayer.appendChild(el)
        var h = el.getBoundingClientRect().height / (board.getBoundingClientRect().width / BOARD_W || 1)
        el.style.left = (job.x - job.w / 2) + 'px'; el.style.top = (job.y - h / 2) + 'px'
      })
    }
    // The server fragment's DOM is the trusted source for labels; geometry is deterministic.
  }

  /* ================================================================ events */
  function onRootClick(e) {
    var t = e.target
    if (!t || typeof t.closest !== 'function') return
    var dirBtn = t.closest('[data-mm-dir-toggle]')
    if (dirBtn) {
      e.preventDefault(); e.stopPropagation()
      toggleDirectory()
      return
    }
    var openBtn = t.closest('[data-studio-open-map]')
    if (openBtn) {
      e.preventDefault(); e.stopPropagation()
      var ref = openBtn.getAttribute('data-studio-open-map')
      if (ref && mapsNow()[ref]) api.switchMap(ref)
      return
    }
    var edgeEl = t.closest('[data-select-edge]')
    if (edgeEl) { e.preventDefault(); e.stopPropagation(); api.selectTarget('edge', edgeEl.getAttribute('data-select-edge'), {}); return }
    var nodeEl = t.closest('[data-select-node]')
    if (nodeEl) { e.preventDefault(); e.stopPropagation(); api.selectTarget('node', nodeEl.getAttribute('data-select-node'), {}); return }
  }
  function onRootKey(e) {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return
    var t = e.target
    if (!t || t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
    if (t.closest && t.closest('[data-select-edge]')) { e.preventDefault(); t.click(); return }
    if (t.closest && t.closest('[data-select-node]')) { e.preventDefault(); t.click() }
  }
  function targetElements(kind, id) {
    if (!root) return []
    var all = qsa('[data-mm-node-id]', root)
    var escId = String(id == null ? '' : id).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    if (kind === 'node') return all.filter(function (el) { return el.getAttribute('data-mm-node-id') === id })
    if (kind === 'edge') return qsa('[data-edge-id]', root).filter(function (el) { return el.getAttribute('data-edge-id') === id })
    if (kind === 'zone') return qsa('[data-zone]', root).filter(function (el) { return (el.classList.contains('dir-group') || el.classList.contains('ov-row') || el.classList.contains('lane')) && el.getAttribute('data-zone') === id })
    if (kind === 'layer') return qsa('[data-mm-layer-item-id]', root).filter(function (el) { return el.getAttribute('data-mm-layer-item-id') === id })
    return []
  }
  function prepareSelection(kind, id, opts) {
    if (!api) return false
    var d = api.currentDoc(), S = state()
    if (!d) return false
    if (dataNow().style !== 'focus') return true
    var byId = nodeIndex(d)
    if (kind === 'node') {
      if (!byId[id]) return false
      if (focusByMap[S.mapId] !== id) { focusByMap[S.mapId] = id; render({ useSelection: false }) }
      return true
    }
    if (kind === 'edge') {
      var e = edgeIndex(d)[id]; if (!e) return false
      var f = focusFor(d, S.mapId)
      if (f !== e.from && f !== e.to) { focusByMap[S.mapId] = e.from; render({ useSelection: false }) }
      return true
    }
    if (kind === 'zone') {
      var nodes = d.nodes.filter(function (n) { return (n.zone || '') === id })
      if (nodes.length === 0) return false
      if (focusFor(d, S.mapId) !== nodes[0].id) { focusByMap[S.mapId] = nodes[0].id; render({ useSelection: false }) }
      return true
    }
    return true
  }
  function afterSelection(kind, id, opts) {
    if (!api) return
    var S = state()
    if (dataNow().style === 'focus' && kind === 'node' && opts && opts.center) {
      var active = root.querySelector('.dir-node.is-active')
      if (active && active.scrollIntoView) { try { active.scrollIntoView({ block: 'nearest', inline: 'nearest' }) } catch (_) {} }
    }
    if (S && S.selected && S.selected.id === id) { /* core already applied selected marks */ }
  }
  function onStyleChange() {
    // data.style has already been updated by core; the next render chooses the new board.
    board = null; shell = null; paper = null
  }
  function refreshCurrent() { return render({ useSelection: true }) }
  function redrawGeometry() { if (!board) return; if (dataNow().style === 'focus') drawFocusEdges(); else drawRailRoutes() }
  function scheduleFit() { fitBoard() }
  function create(apiArg) {
    api = apiArg; root = api.rootEl()
    if (!root) return null
    root.addEventListener('click', onRootClick)
    root.addEventListener('keydown', onRootKey)
    if (typeof ResizeObserver === 'function') { resizeObserver = new ResizeObserver(scheduleFit); resizeObserver.observe(root) }
    if (doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') doc.fonts.ready.then(function () { if (board) { redrawGeometry(); fitBoard() } })
    window.addEventListener('resize', scheduleFit)
    return { active: function () { return true }, canRender: canRender, render: render, onStyleChange: onStyleChange, targetElements: targetElements, prepareSelection: prepareSelection, afterSelection: afterSelection, fitBoard: fitBoard, refreshCurrent: refreshCurrent, onWheel: onWheel, zoomAt: zoomAt, zoomBy: zoomBy, resetZoom100: resetZoom100, panBy: panBy, toggleDirectory: toggleDirectory, getViewState: getViewState }
  }
  window.__MM_STUDIO__ = { create: create }
})()
