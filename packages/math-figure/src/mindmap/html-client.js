/* eslint-disable no-var */
/**
 * In-page client for the interactive mindmap HTML (D-page).
 *
 * Plain browser script (no modules, no framework, no build step); it is
 * inlined verbatim by html.js. Read-only interaction (pan/zoom, minimap,
 * focus mode, breadcrumbs, search, layers, entry-card navigation and
 * selection) lives in the CORE part; application-only capabilities live
 * inside the `mm:app-only` markers and are stripped for export pages by
 * html.js (the core only talks to them through the nullable `appApi` hooks).
 *
 * Determinism: no clock, no randomness, no external URLs in this source, so
 * inlining it never changes the page bytes between two renders. All state is
 * in memory only (no browser storage). Server-rendered text is never injected
 * through innerHTML: only the server-rendered canvas fragment is assigned to
 * `[data-mm-canvas-root]`; search results, crumbs, context lines and answers
 * are built with DOM APIs / textContent.
 */
;(function () {
  'use strict'
  var doc = document
  var appEl = doc.getElementById('mm-app')
  var dataEl = doc.getElementById('mm-view-data')
  if (!appEl || !dataEl) return
  var data
  try { data = JSON.parse(dataEl.textContent || '{}') } catch (_) { return }
  if (!data || typeof data !== 'object') return

  var ATLAS = typeof data.atlas === 'string' && data.atlas ? data.atlas : 'm-atlas'
  var SEARCH_KIND_TEXT = { title: '标题', node: '节点', edge: '边', zone: '分区', layer: '图层' }
  var appApi = null
  var toastTimer = 0
  var toastSeq = 0
  var drag = null
  var miniDrag = null
  var studio = null

  var S = {
    mapId: typeof data.initialMapId === 'string' && data.initialMapId ? data.initialMapId : ATLAS,
    k: 1,
    tx: 0,
    ty: 0,
    fitMode: true,
    selected: null,
    layers: { examples: false, exercises: false },
    panel: null,
    query: '',
    results: [],
    active: -1,
    fs: false,
    dirty: { title: false, instruction: false, json: false },
    busy: { edit: false, editKind: '', ask: false },
    suppressClick: false,
    mini: null,
    serverUpdatedWhileDirty: false,
    askKey: '',
    lastUiMapId: null,
  }

  /* ------------------------------------------------------------ helpers -- */
  function qs(selector, root) { return (root || doc).querySelector(selector) }
  function qsa(selector, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(selector)) }
  function mk(tag, cls, text) {
    var node = doc.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined && text !== null) node.textContent = text
    return node
  }
  function cssEsc(value) {
    var s = String(value)
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(s)
    return s.replace(/["\\]/gu, '\\$&')
  }
  function round3(v) { return Math.round(v * 1000) / 1000 }
  function round4(v) { return Math.round(v * 10000) / 10000 }
  function clampZoom(k) { return Math.min(8, Math.max(0.1, k)) }
  function isTypingField(t) {
    if (!t || !t.tagName) return false
    var tag = t.tagName.toLowerCase()
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
    return t.isContentEditable === true
  }
  function rootEl() { return qs('[data-mm-canvas-root]', appEl) }
  function stage() { return qs('[data-mm-viewport]', appEl) }
  function canvas() { return qs('.mm-canvas', rootEl() || appEl) }
  function world() { return qs('[data-mm-world]', rootEl() || appEl) }
  function studioViewOn() { return !!(studio && studio.active() && (!studio.canRender || studio.canRender())) }
  function currentMap() { return data.maps && typeof data.maps === 'object' ? (data.maps[S.mapId] || null) : null }
  function currentDoc() { var m = currentMap(); return m && m.doc && typeof m.doc === 'object' ? m.doc : null }
  function findNode(nodeId) {
    var d = currentDoc()
    var nodes = d && Array.isArray(d.nodes) ? d.nodes : []
    for (var i = 0; i < nodes.length; i += 1) if (nodes[i] && nodes[i].id === nodeId) return nodes[i]
    return null
  }
  function mapSize() {
    var c = canvas()
    if (!c) return { w: 0, h: 0 }
    return { w: Number(c.getAttribute('data-mm-width')) || 0, h: Number(c.getAttribute('data-mm-height')) || 0 }
  }
  function getFragment(mapId) {
    if (!data.fragments || typeof data.fragments !== 'object') return null
    return typeof data.fragments[mapId] === 'string' ? data.fragments[mapId] : null
  }
  function notify(message, isError) {
    var el = qs('[data-mm-toast]', appEl)
    if (!el) return
    var seq = ++toastSeq
    el.textContent = String(message === undefined || message === null ? '' : message)
    el.classList.toggle('is-error', !!isError)
    el.classList.add('is-visible')
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { if (toastSeq === seq) el.classList.remove('is-visible') }, 4200)
  }
  function refreshConn() {}

  /* -------------------------------------------------------- transform -- */
  function applyTransform() {
    var w = world()
    if (!w) return
    w.style.transform = 'translate(' + round3(S.tx) + 'px,' + round3(S.ty) + 'px) scale(' + round4(S.k) + ')'
    var label = qs('[data-mm-zoom-label]', appEl)
    if (label) label.textContent = Math.round(S.k * 100) + '%'
    appEl.setAttribute('data-mm-zoom', String(Math.round(S.k * 100)))
    updateMinimapView()
  }
  function clampPan() {
    var st = stage()
    var sz = mapSize()
    if (!st || sz.w <= 0 || sz.h <= 0) return
    var vw = st.clientWidth || 1
    var vh = st.clientHeight || 1
    var margin = 72
    var minX = margin - sz.w * S.k
    var maxX = vw - margin
    if (minX > maxX) S.tx = (minX + maxX) / 2
    else S.tx = Math.min(maxX, Math.max(minX, S.tx))
    var minY = margin - sz.h * S.k
    var maxY = vh - margin
    if (minY > maxY) S.ty = (minY + maxY) / 2
    else S.ty = Math.min(maxY, Math.max(minY, S.ty))
  }
  function fitView() {
    if (studioViewOn()) { studio.fitBoard(true); return }
    var st = stage()
    if (!st) return
    var sz = mapSize()
    var vw = st.clientWidth || 1
    var vh = st.clientHeight || 1
    var k = 1
    var tx = 24
    var ty = 24
    if (sz.w > 0 && sz.h > 0) {
      k = clampZoom(Math.min(1, (vw - 72) / sz.w, (vh - 72) / sz.h))
      tx = (vw - sz.w * k) / 2
      ty = (vh - sz.h * k) / 2
    }
    S.k = k
    S.tx = tx
    S.ty = ty
    S.fitMode = true
    applyTransform()
  }
  function zoomAt(nextK, ax, ay) {
    var st = stage()
    if (!st) return
    if (studioViewOn()) {
      var sr = st.getBoundingClientRect()
      studio.zoomAt(nextK, sr.left + ax, sr.top + ay)
      return
    }
    nextK = clampZoom(nextK)
    var wx = (ax - S.tx) / S.k
    var wy = (ay - S.ty) / S.k
    S.k = nextK
    S.tx = ax - wx * nextK
    S.ty = ay - wy * nextK
    S.fitMode = false
    clampPan()
    applyTransform()
  }
  function zoomBy(factor) {
    if (studioViewOn()) { studio.zoomBy(factor); return }
    var st = stage()
    if (!st) return
    zoomAt(S.k * factor, st.clientWidth / 2, st.clientHeight / 2)
  }
  function resetZoom100() {
    var st = stage()
    if (!st) return
    zoomAt(1, st.clientWidth / 2, st.clientHeight / 2)
  }
  function panBy(dx, dy) {
    if (studioViewOn()) { studio.panBy(-dx, -dy); return }
    S.tx += dx
    S.ty += dy
    S.fitMode = false
    clampPan()
    applyTransform()
  }
  function reflowAfterChromeChange() {
    if (studioViewOn()) { studio.fitBoard(); return }
    if (S.fitMode) fitView()
    else { clampPan(); applyTransform() }
  }
  function centerWorldPoint(wx, wy) {
    var st = stage()
    if (!st) return
    var vw = st.clientWidth || 1
    var vh = st.clientHeight || 1
    S.tx = vw / 2 - wx * S.k
    S.ty = vh / 2 - wy * S.k
    S.fitMode = false
    clampPan()
    applyTransform()
  }
  function centerMapView() {
    var st = stage()
    var sz = mapSize()
    if (!st || sz.w <= 0 || sz.h <= 0) { applyTransform(); return }
    var vw = st.clientWidth || 1
    var vh = st.clientHeight || 1
    S.k = clampZoom(S.k)
    S.tx = (vw - sz.w * S.k) / 2
    S.ty = (vh - sz.h * S.k) / 2
    clampPan()
    applyTransform()
  }

  /* ---------------------------------------------------------- minimap -- */
  function placeMini(el, xs, ys, ws, hs, ms) {
    var w = Number(ws) || 0
    if (w <= 0) return
    el.style.left = round3((Number(xs) || 0) * ms) + 'px'
    el.style.top = round3((Number(ys) || 0) * ms) + 'px'
    el.style.width = round3(Math.max(1.5, w * ms)) + 'px'
    el.style.height = round3(Math.max(1.5, (Number(hs) || 0) * ms)) + 'px'
  }
  function buildMinimap() {
    var mini = qs('[data-mm-minimap]', appEl)
    if (!mini) return
    var c = canvas()
    var sz = mapSize()
    S.mini = null
    if (!c || sz.w <= 0 || sz.h <= 0) { mini.hidden = true; mini.textContent = ''; return }
    var nodes = qsa('.mm-node', c)
    var zones = qsa('.mm-zone', c)
    if (nodes.length === 0 && zones.length === 0) { mini.hidden = true; mini.textContent = ''; return }
    var ms = Math.min(170 / sz.w, 112 / sz.h, 1)
    var ww = Math.max(8, sz.w * ms)
    var wh = Math.max(8, sz.h * ms)
    while (mini.firstChild) mini.removeChild(mini.firstChild)
    var mw = mk('div', 'mm-mini-world')
    mw.style.width = round3(ww) + 'px'
    mw.style.height = round3(wh) + 'px'
    zones.forEach(function (z) {
      var n = mk('div', 'mm-mini-node is-zone')
      placeMini(n, z.getAttribute('data-mm-x'), z.getAttribute('data-mm-y'), z.getAttribute('data-mm-w'), z.getAttribute('data-mm-h'), ms)
      mw.appendChild(n)
    })
    nodes.forEach(function (el) {
      var n = mk('div', 'mm-mini-node' + (el.getAttribute('data-mm-entry') === '1' ? ' is-entry' : ''))
      placeMini(n, el.getAttribute('data-mm-x'), el.getAttribute('data-mm-y'), el.getAttribute('data-mm-w'), el.getAttribute('data-mm-h'), ms)
      mw.appendChild(n)
    })
    var view = mk('div', 'mm-mini-view')
    mw.appendChild(view)
    mini.appendChild(mw)
    mini.hidden = false
    S.mini = { ms: ms, ww: ww, wh: wh, world: mw, view: view, w: sz.w, h: sz.h }
    updateMinimapView()
  }
  function updateMinimapView() {
    var m = S.mini
    if (!m) return
    var st = stage()
    if (!st) return
    var vw = st.clientWidth || 1
    var vh = st.clientHeight || 1
    var wx = (-S.tx) / S.k
    var wy = (-S.ty) / S.k
    var ww = vw / S.k
    var wh = vh / S.k
    var x0 = Math.max(0, wx)
    var y0 = Math.max(0, wy)
    var x1 = Math.min(m.w, wx + ww)
    var y1 = Math.min(m.h, wy + wh)
    if (x1 <= x0 || y1 <= y0) { m.view.hidden = true; return }
    m.view.hidden = false
    m.view.style.left = round3(x0 * m.ms) + 'px'
    m.view.style.top = round3(y0 * m.ms) + 'px'
    m.view.style.width = round3(Math.max(2, (x1 - x0) * m.ms)) + 'px'
    m.view.style.height = round3(Math.max(2, (y1 - y0) * m.ms)) + 'px'
  }
  function miniPanTo(clientX, clientY) {
    var m = S.mini
    if (!m) return
    var r = m.world.getBoundingClientRect()
    var px = Math.min(m.ww, Math.max(0, clientX - r.left))
    var py = Math.min(m.wh, Math.max(0, clientY - r.top))
    centerWorldPoint(px / m.ms, py / m.ms)
  }

  /* -------------------------------------------------------- selection -- */
  function targetElements(kind, id) {
    if (studio && studio.active() && kind !== 'title') return studio.targetElements(kind, id)
    var root = rootEl()
    if (!root) return []
    var q = cssEsc(id)
    if (kind === 'node') return qsa('.mm-node[data-mm-node-id="' + q + '"]', root)
    if (kind === 'edge') return qsa('[data-mm-edge-id="' + q + '"]', root).filter(function (el) {
      return el.classList.contains('mm-edge') || el.classList.contains('mm-edge-label')
    })
    if (kind === 'zone') return qsa('.mm-zone[data-mm-zone-id="' + q + '"]', root)
    if (kind === 'layer') return qsa('.mm-layer-item[data-mm-layer-item-id="' + q + '"]', root)
    if (kind === 'title') return qsa('[data-mm-map-title]', appEl)
    return []
  }
  function clearSelectedMarks() {
    qsa('.is-selected', appEl).forEach(function (el) { el.classList.remove('is-selected') })
    qsa('.mm-node[aria-selected="true"]', appEl).forEach(function (el) { el.setAttribute('aria-selected', 'false') })
    appEl.removeAttribute('data-mm-selected-id')
    appEl.removeAttribute('data-mm-selected-kind')
  }
  function clearHitMarks() {
    qsa('.is-search-hit', appEl).forEach(function (el) { el.classList.remove('is-search-hit') })
  }
  function applySelectionDom() {
    clearSelectedMarks()
    if (!S.selected || S.selected.mapId !== S.mapId) return
    var els = targetElements(S.selected.kind, S.selected.id)
    els.forEach(function (el) {
      el.classList.add('is-selected')
      if (S.selected.kind === 'node') el.setAttribute('aria-selected', 'true')
    })
    if (els.length > 0) {
      appEl.setAttribute('data-mm-selected-id', S.selected.id)
      appEl.setAttribute('data-mm-selected-kind', S.selected.kind)
    }
  }
  function targetCenter(kind, els) {
    var el = null
    if (kind === 'edge') {
      el = els.filter(function (e) { return e.classList.contains('mm-edge-label') })[0] || els[0]
      if (!el) return null
      var cx = Number(el.getAttribute('data-mm-cx'))
      var cy = Number(el.getAttribute('data-mm-cy'))
      if (isFinite(cx) && isFinite(cy)) return { x: cx, y: cy }
      return null
    }
    el = els[0]
    if (!el) return null
    if (el.classList.contains('mm-node') || el.classList.contains('mm-zone')) {
      var x = Number(el.getAttribute('data-mm-x')) || 0
      var y = Number(el.getAttribute('data-mm-y')) || 0
      var w = Number(el.getAttribute('data-mm-w')) || 0
      var h = Number(el.getAttribute('data-mm-h')) || 0
      return { x: x + w / 2, y: y + h / 2 }
    }
    return null
  }
  function revealLayerForItem(id) {
    // The item is always in the DOM (the rail is just hidden), so decide by
    // data.layers which group it belongs to and switch that layer on. (An
    // early "item exists" return here would leave the rail hidden and make
    // search jumps to layer items silently fail.)
    var keys = ['examples', 'exercises']
    for (var i = 0; i < keys.length; i += 1) {
      var layer = data.layers && data.layers[keys[i]]
      var items = layer && Array.isArray(layer.items) ? layer.items : []
      var found = false
      for (var j = 0; j < items.length; j += 1) if (items[j] && items[j].id === id) { found = true; break }
      if (found) {
        if (!S.layers[keys[i]]) {
          S.layers[keys[i]] = true
          applyLayerVisibility()
          updateLayerToggles()
        }
        break
      }
    }
  }
  function selectTarget(kind, id, opts) {
    opts = opts || {}
    if (!opts.keepHit) clearHitMarks()
    if (!kind || !id) {
      S.selected = null
      clearSelectedMarks()
      if (appApi) appApi.onSelectionChange()
      return false
    }
    if (kind === 'layer') revealLayerForItem(id)
    var studioOn = !!(studio && studio.active())
    if (studioOn) {
      var prepared = studio.prepareSelection(kind, id, opts)
      if (prepared === false) {
        S.selected = null
        clearSelectedMarks()
        if (appApi) appApi.onSelectionChange()
        return false
      }
    }
    var els = targetElements(kind, id)
    if (els.length === 0) {
      S.selected = null
      clearSelectedMarks()
      if (appApi) appApi.onSelectionChange()
      return false
    }
    qsa('.is-selected', appEl).forEach(function (el) { if (els.indexOf(el) < 0) el.classList.remove('is-selected') })
    qsa('.mm-node[aria-selected="true"]', appEl).forEach(function (el) { if (els.indexOf(el) < 0) el.setAttribute('aria-selected', 'false') })
    els.forEach(function (el) {
      el.classList.add('is-selected')
      if (kind === 'node') el.setAttribute('aria-selected', 'true')
    })
    S.selected = { kind: kind, id: id, mapId: S.mapId }
    appEl.setAttribute('data-mm-selected-id', id)
    appEl.setAttribute('data-mm-selected-kind', kind)
    if (opts.center && !studioOn) {
      if (kind === 'layer') {
        var itemEl = els[0]
        if (itemEl && typeof itemEl.scrollIntoView === 'function') itemEl.scrollIntoView({ block: 'center', inline: 'nearest' })
      } else if (kind === 'title') {
        var titleEl = els[0]
        if (titleEl && typeof titleEl.scrollIntoView === 'function') titleEl.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      } else {
        var ctr = targetCenter(kind, els)
        if (ctr) centerWorldPoint(ctr.x, ctr.y)
      }
    }
    if (studioOn && studio.afterSelection) studio.afterSelection(kind, id, opts)
    if (appApi) appApi.onSelectionChange()
    return true
  }
  function applyHit(result) {
    clearHitMarks()
    if (!result || result.mapId !== S.mapId) return
    targetElements(result.kind, result.targetId).forEach(function (el) { el.classList.add('is-search-hit') })
  }

  /* ----------------------------------------------------------- layers -- */
  function applyLayerVisibility() {
    var root = rootEl()
    var rail = root ? qs('[data-mm-layer-rail]', root) : null
    if (!rail) return
    var any = false
    var keys = ['examples', 'exercises']
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i]
      var sec = qs('[data-mm-layer-section="' + key + '"]', rail)
      if (sec) sec.hidden = !S.layers[key]
      if (S.layers[key]) any = true
    }
    rail.hidden = !any
  }
  function updateLayerToggles() {
    qsa('[data-mm-layer-toggle]', appEl).forEach(function (btn) {
      var key = btn.getAttribute('data-mm-layer-toggle')
      btn.setAttribute('aria-pressed', S.layers[key] ? 'true' : 'false')
      var count = btn.querySelector('.mm-count')
      if (count) {
        var layer = data.layers && data.layers[key]
        var n = layer && Array.isArray(layer.items) ? layer.items.length : 0
        var st = layer && layer.status
        count.textContent = st === 'done' ? String(n) : String(n)
      }
    })
  }
  function toggleLayer(key) {
    if (key !== 'examples' && key !== 'exercises') return
    S.layers[key] = !S.layers[key]
    applyLayerVisibility()
    updateLayerToggles()
  }
  function toggleLayerDetail(item) {
    var open = item.getAttribute('aria-expanded') !== 'true'
    item.setAttribute('aria-expanded', open ? 'true' : 'false')
    item.classList.toggle('is-expanded', open)
    var detail = qs('.mm-layer-detail', item)
    if (detail) detail.hidden = !open
  }
  function activateLayerItem(item) {
    var id = item.getAttribute('data-mm-layer-item-id')
    selectTarget('layer', id, {})
    if (appApi && appApi.onLayerActivate && appApi.onLayerActivate(item)) return
    toggleLayerDetail(item)
  }

  /* --------------------------------------------------------- breadcrumb -- */
  function crumbPath(mapId) {
    var maps = data.maps || {}
    var atlas = data.atlas || ATLAS
    if (!maps[mapId]) return { ids: maps[atlas] ? [atlas] : [], orphan: false, missing: true }
    if (mapId === atlas) return { ids: [atlas], orphan: false, missing: false }
    var prev = {}
    var seen = {}
    seen[atlas] = true
    var queue = [atlas]
    while (queue.length > 0) {
      var cur = queue.shift()
      var m = maps[cur]
      var nodes = m && m.doc && Array.isArray(m.doc.nodes) ? m.doc.nodes : []
      for (var i = 0; i < nodes.length; i += 1) {
        var n = nodes[i]
        if (!n || n.entry !== true || typeof n.mapRef !== 'string') continue
        var ref = n.mapRef
        if (!maps[ref] || seen[ref]) continue
        seen[ref] = true
        prev[ref] = cur
        queue.push(ref)
      }
    }
    if (!seen[mapId]) return { ids: [atlas, mapId], orphan: true, missing: false }
    var ids = []
    var c = mapId
    var guard = 0
    while (c && guard < 300) {
      guard += 1
      ids.unshift(c)
      if (c === atlas) break
      c = prev[c]
    }
    if (ids[0] !== atlas) ids.unshift(atlas)
    return { ids: ids, orphan: false, missing: false }
  }
  function renderCrumbs() {
    var host = qs('[data-mm-breadcrumb]', appEl)
    if (!host) return
    var info = crumbPath(S.mapId)
    while (host.firstChild) host.removeChild(host.firstChild)
    info.ids.forEach(function (id, index) {
      if (index > 0) {
        var sep = mk('span', 'mm-crumb-sep', '›')
        sep.setAttribute('aria-hidden', 'true')
        host.appendChild(sep)
      }
      var m = (data.maps || {})[id]
      var kind = m && m.kind ? m.kind : 'atlas'
      var title = m && m.title ? m.title : (kind === 'atlas' ? '本章思维导图' : '未命名图')
      var current = id === S.mapId
      var el
      if (current) {
        el = mk('span', 'mm-crumb is-current')
        el.setAttribute('aria-current', 'page')
        el.title = title
      } else {
        el = mk('button', 'mm-crumb')
        el.type = 'button'
        el.setAttribute('data-mm-crumb', id)
        el.title = '返回：' + title
      }
      if (kind === 'chain') el.appendChild(mk('span', 'mm-crumb-kind', '链图'))
      else if (kind === 'inner') el.appendChild(mk('span', 'mm-crumb-kind', '内图'))
      el.appendChild(doc.createTextNode(kind === 'atlas' ? '章总览' : title))
      if (info.orphan && current) {
        el.appendChild(doc.createTextNode(' '))
        el.appendChild(mk('span', 'mm-crumb-kind', '未挂接'))
      }
      host.appendChild(el)
    })
  }
  function updateMapChrome() {
    var m = currentMap()
    var titleEl = qs('[data-mm-map-title]', appEl)
    if (titleEl) titleEl.textContent = m && m.title ? m.title : '思维导图'
    appEl.setAttribute('data-mm-map-id', S.mapId)
    appEl.setAttribute('data-mm-map-kind', m && m.kind ? m.kind : 'atlas')
    var bookEl = qs('[data-mm-book]', appEl)
    if (bookEl) {
      var bl = [data.bookTitle, data.chapterTitle].filter(Boolean).join(' · ')
      if (bl) bookEl.textContent = bl
    }
    renderCrumbs()
  }

  /** Reflect the current reading style on the topbar's two-choice switch. */
  function syncStyleControls() {
    qsa('[data-mm-style-choice]', appEl).forEach(function (btn) {
      var on = btn.getAttribute('data-mm-style-choice') === data.style
      btn.setAttribute('aria-pressed', on ? 'true' : 'false')
      btn.classList.toggle('is-active', on)
    })
  }

  /**
   * Switch between the two reading layouts without regenerating anything.
   * Selection, search query/results and layer toggles are kept. The actual
   * drawing is done by the studio layer (loaded before this core).
   * @param {'focus'|'rail'} next - requested style.
   * @param {{persist?: boolean}} [opts] - host messages already persisted the choice.
   * @returns {boolean} true when the page understands styles.
   */
  function setMindmapStyle(next, opts) {
    if (data.style !== 'focus' && data.style !== 'rail') return false
    var value = next === 'rail' ? 'rail' : 'focus'
    var changed = data.style !== value
    data.style = value
    doc.documentElement.setAttribute('data-mm-style', value)
    appEl.setAttribute('data-mm-style', value)
    syncStyleControls()
    if (changed) {
      if (studio) studio.onStyleChange()
      renderCurrentCanvas(true)
    }
    if ((!opts || opts.persist !== false) && appApi && typeof appApi.onStyleChange === 'function') appApi.onStyleChange(value)
    return true
  }

  /* ------------------------------------------------------------ search -- */
  function appendHighlighted(parent, text, tokens) {
    if (!tokens || tokens.length === 0 || !text) { parent.appendChild(doc.createTextNode(text || '')); return }
    var parts = tokens.slice().sort(function (a, b) { return b.length - a.length }).map(function (t) {
      return t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    })
    var re
    try { re = new RegExp('(' + parts.join('|') + ')', 'gi') } catch (_) { parent.appendChild(doc.createTextNode(text)); return }
    var last = 0
    var m
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(doc.createTextNode(text.slice(last, m.index)))
      parent.appendChild(mk('mark', '', m[0]))
      last = m.index + m[0].length
      if (m[0].length === 0) re.lastIndex += 1
    }
    if (last < text.length) parent.appendChild(doc.createTextNode(text.slice(last)))
  }
  function searchEntryKey(e) {
    return [e.mapId, e.kind, e.targetId, e.excerpt || e.text || ''].join('\u0001')
  }
  // Wrap query-token matches inside already-rendered rich excerpt HTML (server
  // pre-rendered KaTeX) by walking its text nodes; math keeps its markup.
  function highlightRichText(root, tokens) {
    if (!tokens || tokens.length === 0) return
    var parts = tokens.slice().sort(function (a, b) { return b.length - a.length }).map(function (t) {
      return t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    })
    var re
    try { re = new RegExp('(' + parts.join('|') + ')', 'gi') } catch (_) { return }
    var walker = doc.createTreeWalker(root, 4, null, false)
    var nodes = []
    var node
    while ((node = walker.nextNode())) {
      if (!node.nodeValue) continue
      re.lastIndex = 0
      if (re.test(node.nodeValue)) nodes.push(node)
    }
    for (var i = 0; i < nodes.length; i += 1) {
      var text = nodes[i].nodeValue
      var frag = doc.createDocumentFragment()
      var last = 0
      var m
      re.lastIndex = 0
      while ((m = re.exec(text)) !== null) {
        if (m.index > last) frag.appendChild(doc.createTextNode(text.slice(last, m.index)))
        frag.appendChild(mk('mark', '', m[0]))
        last = m.index + m[0].length
        if (m[0].length === 0) re.lastIndex += 1
      }
      if (last < text.length) frag.appendChild(doc.createTextNode(text.slice(last)))
      if (nodes[i].parentNode) nodes[i].parentNode.replaceChild(frag, nodes[i])
    }
  }
  function recomputeSearch() {
    var raw = String(S.query || '').trim().toLowerCase()
    var out = []
    if (raw !== '') {
      var tokens = raw.split(/\s+/).filter(Boolean)
      var index = Array.isArray(data.searchIndex) ? data.searchIndex : []
      for (var i = 0; i < index.length; i += 1) {
        var e = index[i]
        if (!e || typeof e.mapId !== 'string' || typeof e.targetId !== 'string') continue
        if (!data.maps || !data.maps[e.mapId]) continue
        // Match the entry's own text/excerpt only. The map title already has
        // its own `title` index entries, so folding mapTitle into every entry
        // would make e.g. "商域" match every edge of the "商域…" chain map.
        var hay = (String(e.text || '') + ' ' + String(e.excerpt || '')).toLowerCase()
        var ok = true
        for (var t = 0; t < tokens.length; t += 1) {
          if (hay.indexOf(tokens[t]) === -1) { ok = false; break }
        }
        if (ok) out.push(e)
      }
    }
    S.results = out
    if (out.length === 0) S.active = -1
    else if (S.active >= out.length) S.active = out.length - 1
    return out
  }
  function updateSearchChrome() {
    var raw = String(S.query || '').trim()
    var count = qs('[data-mm-search-count]', appEl)
    if (count) {
      if (raw === '') { count.hidden = true; count.textContent = '' }
      else {
        count.hidden = false
        count.textContent = S.results.length === 0 ? '0 处' : (S.active >= 0 ? (S.active + 1) + ' / ' + S.results.length : S.results.length + ' 处')
      }
    }
    var prev = qs('[data-mm-action="search-prev"]', appEl)
    var next = qs('[data-mm-action="search-next"]', appEl)
    if (prev) prev.disabled = S.results.length === 0
    if (next) next.disabled = S.results.length === 0
  }
  function renderSearchResults() {
    var host = qs('[data-mm-search-results]', appEl)
    if (!host) return
    while (host.firstChild) host.removeChild(host.firstChild)
    var raw = String(S.query || '').trim()
    var hint = qs('[data-mm-search-hint]', appEl)
    if (raw === '') {
      if (hint) hint.textContent = '输入关键词搜索标题、节点、摘要、边标签、分区与图层（例：商域）。Enter 下一处，Shift+Enter 上一处，Esc 清除。'
      return
    }
    if (S.results.length === 0) {
      if (hint) hint.textContent = '没有找到匹配项。可换一个更短的关键词；未生成的内图只索引标题与概括，不会被触发生成。'
      return
    }
    if (hint) hint.textContent = '共 ' + S.results.length + ' 处匹配。点击结果切图并居中高亮；Enter 下一处，Shift+Enter 上一处，Esc 清除。'
    var tokens = raw.toLowerCase().split(/\s+/).filter(Boolean)
    var groups = {}
    var order = []
    for (var i = 0; i < S.results.length; i += 1) {
      var e = S.results[i]
      if (!groups[e.mapId]) { groups[e.mapId] = []; order.push(e.mapId) }
      groups[e.mapId].push({ e: e, index: i })
    }
    var limit = 150
    var shown = 0
    for (var g = 0; g < order.length; g += 1) {
      var mapId = order[g]
      var list = groups[mapId]
      var m = data.maps && data.maps[mapId]
      var kind = m && m.kind ? m.kind : 'atlas'
      var path = crumbPath(mapId)
      var titles = path.ids.map(function (id) {
        var mm = data.maps && data.maps[id]
        return mm && mm.title ? mm.title : (id === (data.atlas || ATLAS) ? '章总览' : id)
      })
      var sec = mk('section', 'mm-result-group')
      var head = mk('div', 'mm-result-group-head')
      head.appendChild(mk('span', 'mm-result-group-kind', kind === 'atlas' ? '章总览' : kind === 'chain' ? '链图' : '内图'))
      head.appendChild(mk('span', '', titles.join(' › ')))
      sec.appendChild(head)
      for (var j = 0; j < list.length && shown < limit; j += 1, shown += 1) {
        var item = list[j]
        var e2 = item.e
        var btn = mk('button', 'mm-result' + (item.index === S.active ? ' is-active' : ''))
        btn.type = 'button'
        btn.setAttribute('data-mm-result-index', String(item.index))
        btn.setAttribute('data-mm-result-map', e2.mapId)
        btn.setAttribute('data-mm-result-kind', e2.kind)
        btn.setAttribute('data-mm-result-target', e2.targetId)
        btn.appendChild(mk('span', 'mm-result-kind', SEARCH_KIND_TEXT[e2.kind] || '匹配'))
        var ex = mk('span', 'mm-result-excerpt')
        var rich = data.searchRich && typeof data.searchRich === 'object' ? data.searchRich[searchEntryKey(e2)] : null
        if (typeof rich === 'string' && rich !== '') {
          // Server-pre-rendered rich excerpt (safe: text is escaped, math is
          // validated KaTeX HTML); token matches are wrapped via text nodes.
          ex.innerHTML = rich
          highlightRichText(ex, tokens)
        } else {
          appendHighlighted(ex, String(e2.excerpt || e2.text || ''), tokens)
        }
        btn.appendChild(ex)
        sec.appendChild(btn)
      }
      host.appendChild(sec)
    }
    if (S.results.length > limit) host.appendChild(mk('p', 'mm-search-empty', '仅显示前 ' + limit + ' 条结果；请细化关键词以缩小范围。'))
  }
  function refreshSearch() {
    recomputeSearch()
    renderSearchResults()
    updateSearchChrome()
  }
  function jumpToResult(index) {
    if (S.results.length === 0) { updateSearchChrome(); return false }
    var n = S.results.length
    var i = ((index % n) + n) % n
    var r = S.results[i]
    S.active = i
    if (!data.maps || !data.maps[r.mapId]) { notify('搜索结果对应的图已不存在', true); refreshSearch(); return false }
    if (S.mapId !== r.mapId) {
      if (!switchMap(r.mapId)) return false
    }
    if (r.kind === 'layer') revealLayerForItem(r.targetId)
    var ok = selectTarget(r.kind, r.targetId, { center: true, keepHit: true })
    if (ok) {
      applyHit(r)
      appEl.setAttribute('data-mm-active-result', String(i))
    }
    renderSearchResults()
    updateSearchChrome()
    return ok
  }
  function stepResult(delta) {
    if (S.results.length === 0) return
    var base = S.active < 0 ? (delta > 0 ? -1 : 0) : S.active
    jumpToResult(base + delta)
  }
  function clearSearch() {
    S.query = ''
    S.results = []
    S.active = -1
    var input = qs('[data-mm-search-input]', appEl)
    if (input) input.value = ''
    clearHitMarks()
    appEl.removeAttribute('data-mm-active-result')
    renderSearchResults()
    updateSearchChrome()
    if (S.panel === 'search') closePanel()
  }
  function openSearchFocus() {
    var input = qs('[data-mm-search-input]', appEl)
    if (!input) return
    if (S.panel !== 'search') showPanel('search')
    try { input.focus(); input.select() } catch (_) {}
  }

  /* ------------------------------------------------------------ panels -- */
  function showPanel(name) {
    S.panel = name
    var side = qs('[data-mm-side]', appEl)
    if (side) side.hidden = !name
    qsa('[data-mm-panel]', appEl).forEach(function (p) { p.hidden = p.getAttribute('data-mm-panel') !== name })
    qsa('[data-mm-panel-toggle]', appEl).forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-mm-panel-toggle') === name ? 'true' : 'false')
    })
    appEl.setAttribute('data-mm-panel', name || '')
    if (name === 'search') { renderSearchResults(); updateSearchChrome() }
    if (appApi && appApi.onPanelOpen) appApi.onPanelOpen(name)
  }
  function closePanel() {
    S.panel = null
    var side = qs('[data-mm-side]', appEl)
    if (side) side.hidden = true
    qsa('[data-mm-panel]', appEl).forEach(function (p) { p.hidden = true })
    qsa('[data-mm-panel-toggle]', appEl).forEach(function (btn) { btn.setAttribute('aria-pressed', 'false') })
    appEl.setAttribute('data-mm-panel', '')
    if (appApi && appApi.onPanelClose) appApi.onPanelClose()
  }

  /* ---------------------------------------------------------- fullscreen -- */
  function toggleFocus(force) {
    var next = typeof force === 'boolean' ? force : !S.fs
    if (next === S.fs) return
    S.fs = next
    appEl.classList.toggle('is-focus', next)
    appEl.setAttribute('data-mm-focus', next ? '1' : '0')
    var btn = qs('[data-mm-action="fullscreen"]', appEl)
    if (btn) {
      btn.setAttribute('aria-pressed', next ? 'true' : 'false')
      btn.setAttribute('aria-label', next ? '退出专注模式' : '进入专注模式（页内全屏）')
      btn.title = next ? '退出专注模式（Esc）' : '专注模式（页内全屏，Esc 退出）'
      var lbl = btn.querySelector('.mm-btn-label')
      if (lbl) lbl.textContent = next ? '退出专注' : '专注'
    }
    reflowAfterChromeChange()
    buildMinimap()
  }
  /* 「放大阅读」 is an in-app full-screen reading action. The old target=_blank
     link was denied by the desktop host (it opens an external browser, which
     loses the DSH session). Taking the current document full-screen keeps the
     same SPA state and is available inside the embedded iframe via allowFullscreen. */
  function readingFullscreenActive() {
    return !!(doc.fullscreenElement || doc.webkitFullscreenElement)
  }
  function syncReadingFullscreen() {
    var active = readingFullscreenActive()
    appEl.classList.toggle('is-reading-fullscreen', active)
    appEl.setAttribute('data-mm-reading-fullscreen', active ? '1' : '0')
    var link = qs('[data-mm-popout]', appEl)
    if (link) {
      var label = link.querySelector('.mm-btn-label')
      if (label) label.textContent = active ? '退出放大' : '放大阅读'
      link.setAttribute('aria-label', active ? '退出全屏放大阅读' : '全屏放大阅读导图')
      link.title = active ? '退出全屏放大阅读（Esc）' : '全屏放大阅读导图（Esc 退出）'
    }
    reflowAfterChromeChange()
  }
  function toggleReadingFullscreen() {
    if (readingFullscreenActive()) {
      var exit = doc.exitFullscreen || doc.webkitExitFullscreen
      if (typeof exit === 'function') {
        try {
          var leaving = exit.call(doc)
          if (leaving && typeof leaving.catch === 'function') leaving.catch(function () {})
        } catch (_) {}
      }
      return
    }
    var root = doc.documentElement
    var request = root.requestFullscreen || root.webkitRequestFullscreen
    if (typeof request !== 'function') {
      notify('当前窗口不支持全屏放大，可使用「专注」模式', true)
      return
    }
    try {
      var entered = request.call(root)
      if (entered && typeof entered.then === 'function') {
        entered.then(function () { syncReadingFullscreen() }).catch(function () {
          notify('当前窗口不允许全屏放大，可使用「专注」模式', true)
        })
      }
    } catch (_) {
      notify('当前窗口不允许全屏放大，可使用「专注」模式', true)
    }
  }

  /* ------------------------------------------------------ map switching -- */
  function renderCurrentCanvas(preserve) {
    var root = rootEl()
    if (!root) return
    var frag = getFragment(S.mapId)
    var studioOn = !!(studio && studio.active())
    if (studioOn && studio.canRender()) {
      if (!preserve) S.selected = null
      studio.render()
      applyLayerVisibility()
      updateLayerToggles()
      if (S.selected && S.selected.mapId === S.mapId) {
        if (targetElements(S.selected.kind, S.selected.id).length === 0) S.selected = null
      } else if (S.selected) {
        S.selected = null
      }
      clearHitMarks()
      applySelectionDom()
      if (S.results[S.active] && S.results[S.active].mapId === S.mapId) applyHit(S.results[S.active])
      return
    }
    if (typeof frag !== 'string') {
      root.innerHTML = '<div class="mm-canvas" data-mm-canvas data-mm-map-id="' + cssEsc(S.mapId) + '" data-mm-map-kind="atlas" data-mm-width="720" data-mm-height="300" data-mm-status="none"><div class="mm-world" data-mm-world style="width:720px;height:300px;transform:translate(24px,24px)"><div class="mm-empty" data-mm-empty="loading" style="width:720px;height:300px"><h2 class="mm-empty-title">正在加载这张图…</h2><p class="mm-empty-desc">正在向本地服务取回画布；稍等片刻。</p></div></div><div class="mm-mapbar" data-mm-mapbar></div></div>'
      S.mini = null
      buildMinimap()
      return
    }
    root.innerHTML = frag
    applyLayerVisibility()
    updateLayerToggles()
    if (!preserve) S.selected = null
    if (S.selected && S.selected.mapId === S.mapId) {
      if (targetElements(S.selected.kind, S.selected.id).length === 0) S.selected = null
    } else if (S.selected) {
      S.selected = null
    }
    clearHitMarks()
    applySelectionDom()
    if (S.results[S.active] && S.results[S.active].mapId === S.mapId) applyHit(S.results[S.active])
    buildMinimap()
    if (S.fitMode) fitView()
    else { clampPan(); applyTransform() }
  }
  function switchMap(mapId, opts) {
    opts = opts || {}
    if (!mapId || !data.maps || !data.maps[mapId]) { notify('这张图不存在或已被删除', true); return false }
    if (S.mapId === mapId) return true
    if (appApi && appApi.canLeave && !appApi.canLeave()) return false
    var keepZoom = !S.fitMode
    S.mapId = mapId
    S.selected = null
    clearHitMarks()
    updateMapChrome()
    applySelectionDom()
    renderCurrentCanvas(true)
    if (keepZoom) centerMapView()
    if (typeof getFragment(mapId) !== 'string' && appApi && appApi.ensureFragment) appApi.ensureFragment(mapId)
    if (appApi && appApi.onMapChange) appApi.onMapChange()
    return true
  }
  function applyViewUpdate() {
    var atlas = data.atlas || ATLAS
    if (!data.maps || typeof data.maps !== 'object') data.maps = {}
    if (!data.maps[S.mapId]) {
      if (data.maps[atlas]) {
        S.mapId = atlas
        S.selected = null
        S.fitMode = true
        clearHitMarks()
      }
    }
    if (!data.maps[S.mapId]) {
      data.maps[S.mapId] = { id: S.mapId, kind: 'atlas', title: '本章思维导图', summary: '', status: 'none', rev: 0 }
    }
    updateMapChrome()
    appEl.removeAttribute('data-mm-active-result')
    renderCurrentCanvas(true)
    refreshSearch()
    updateLayerToggles()
    if (S.panel === 'search' && String(S.query || '').trim() !== '' && S.active >= 0 && S.results.length > 0) {
      jumpToResult(Math.min(S.active, S.results.length - 1))
    } else {
      updateSearchChrome()
    }
    if (S.panel === 'edit') renderSearchResults()
    if (appApi && appApi.onViewUpdate) appApi.onViewUpdate()
  }

  /* ---------------------------------------------------------- listeners -- */
  function onDocClick(e) {
    if (S.suppressClick) { S.suppressClick = false; return }
    var t = e.target
    if (!t || typeof t.closest !== 'function') return
    if (t.closest('.mm-side, .mm-topbar, .mm-foot')) return
    var focusBtn = t.closest('[data-mm-focus-node]')
    if (focusBtn) {
      var nid = focusBtn.getAttribute('data-mm-focus-node')
      selectTarget('node', nid, { center: true })
      return
    }
    if (t.closest('button, a, input, textarea, select, label, .mm-minimap, .mm-zoombar')) return
    var item = t.closest('[data-mm-layer-item-id]')
    if (item) { activateLayerItem(item); return }
    var node = t.closest('.mm-node')
    if (node) { selectTarget('node', node.getAttribute('data-mm-node-id'), {}); return }
    var edge = t.closest('[data-mm-edge-id]')
    if (edge) { selectTarget('edge', edge.getAttribute('data-mm-edge-id'), {}); return }
    var zone = t.closest('[data-mm-zone-id]')
    if (zone) { selectTarget('zone', zone.getAttribute('data-mm-zone-id'), {}); return }
    if (t.closest('[data-mm-canvas-root], .mm-stage')) selectTarget(null)
  }
  function onCoreClick(e) {
    var t = e.target
    if (!t || typeof t.closest !== 'function') return
    var popoutLink = t.closest('[data-mm-popout]')
    if (popoutLink) {
      if (e.preventDefault) e.preventDefault()
      toggleReadingFullscreen()
      return
    }
    var resultBtn = t.closest('[data-mm-result-index]')
    if (resultBtn) {
      jumpToResult(Number(resultBtn.getAttribute('data-mm-result-index')))
      return
    }
    var crumb = t.closest('[data-mm-crumb]')
    if (crumb) { switchMap(crumb.getAttribute('data-mm-crumb')); return }
    var openBtn = t.closest('[data-mm-open]')
    if (openBtn) { switchMap(openBtn.getAttribute('data-mm-open')); return }
    var layerBtn = t.closest('[data-mm-layer-toggle]')
    if (layerBtn) { toggleLayer(layerBtn.getAttribute('data-mm-layer-toggle')); return }
    var styleBtn = t.closest('[data-mm-style-choice]')
    if (styleBtn) { setMindmapStyle(styleBtn.getAttribute('data-mm-style-choice')); return }
    var btn = t.closest('button[data-mm-action]')
    if (!btn || btn.disabled) return
    var action = btn.getAttribute('data-mm-action')
    if (action === 'zoom-in') { zoomBy(1.25); return }
    if (action === 'zoom-out') { zoomBy(0.8); return }
    if (action === 'zoom-fit') { fitView(); return }
    if (action === 'zoom-reset') { resetZoom100(); return }
    if (action === 'fullscreen') { toggleFocus(); return }
    if (action === 'close-panel') { closePanel(); return }
    if (action === 'search-prev') { stepResult(-1); return }
    if (action === 'search-next') { stepResult(1); return }
    if (action === 'search-clear') { clearSearch(); return }
  }
  function wheelDeltaPx(value, mode) {
    var n = Number(value) || 0
    if (mode === 1) return n * 16
    if (mode === 2) return n * 400
    return n
  }
  function onWheel(e) {
    var t = e.target
    if (t && typeof t.closest === 'function' && t.closest('.mm-layer-rail, .mm-minimap, .mm-zoombar, .mm-side, .mm-topbar')) return
    if (studioViewOn()) {
      if (studio.onWheel(e) && e.preventDefault) e.preventDefault()
      return
    }
    var st = stage()
    if (!st) return
    var dx = wheelDeltaPx(e.deltaX, e.deltaMode)
    var dy = wheelDeltaPx(e.deltaY, e.deltaMode)
    if (e.ctrlKey || e.metaKey) {
      if (e.preventDefault) e.preventDefault()
      if (dy === 0) return
      var r = st.getBoundingClientRect()
      var ax = e.clientX - r.left
      var ay = e.clientY - r.top
      if (!isFinite(ax) || !isFinite(ay)) { ax = st.clientWidth / 2; ay = st.clientHeight / 2 }
      zoomAt(S.k * Math.exp(-dy * 0.0022), ax, ay)
      return
    }
    if (dx === 0 && dy === 0) return
    if (e.preventDefault) e.preventDefault()
    if (e.shiftKey) {
      var horizontal = Math.abs(dx) > Math.abs(dy) ? dx : dy
      panBy(-horizontal, 0)
    } else {
      panBy(-dx, -dy)
    }
  }
  function onPointerDown(e) {
    if (studioViewOn()) return
    if (e.button !== 0) return
    var t = e.target
    if (!t || typeof t.closest !== 'function') return
    if (t.closest('button, a, input, textarea, select, label, .mm-node, [data-mm-layer-item-id], .mm-layer-rail, .mm-minimap, .mm-zoombar, .mm-side, .mm-topbar, .mm-toast')) return
    var st = stage()
    if (!st) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: S.tx, ty: S.ty, moved: false }
    S.suppressClick = false
    try { st.setPointerCapture(e.pointerId) } catch (_) {}
    st.classList.add('is-panning')
  }
  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return
    var dx = e.clientX - drag.x
    var dy = e.clientY - drag.y
    if (!drag.moved) {
      if (Math.abs(dx) + Math.abs(dy) < 4) return
      drag.moved = true
      S.fitMode = false
    }
    S.tx = drag.tx + dx
    S.ty = drag.ty + dy
    clampPan()
    applyTransform()
  }
  function onPointerUp(e) {
    if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return
    var moved = drag.moved
    var id = drag.id
    drag = null
    var st = stage()
    if (st) {
      st.classList.remove('is-panning')
      try { if (st.hasPointerCapture && st.hasPointerCapture(id)) st.releasePointerCapture(id) } catch (_) {}
    }
    if (moved) {
      S.suppressClick = true
      setTimeout(function () { S.suppressClick = false }, 0)
    }
  }
  function onKeyDown(e) {
    var t = e.target || {}
    var typing = isTypingField(t)
    var inPanel = !!(t.closest && t.closest('.mm-side'))
    var key = e.key || ''
    var mod = e.ctrlKey || e.metaKey
    if (mod && !e.altKey && !e.shiftKey && (key === 'f' || key === 'F')) {
      if (typing || inPanel) return
      e.preventDefault()
      openSearchFocus()
      return
    }
    if (key === 'Escape') {
      if (String(S.query || '').trim() !== '') { e.preventDefault(); clearSearch(); return }
      if (S.fs) { e.preventDefault(); toggleFocus(false); return }
      if (S.panel) { e.preventDefault(); closePanel(); return }
      return
    }
    if (typing || inPanel) return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (key === '+' || key === '=') { e.preventDefault(); zoomBy(1.25); return }
    if (key === '-' || key === '_') { e.preventDefault(); zoomBy(0.8); return }
    if (key === '0') { e.preventDefault(); resetZoom100(); return }
    if (key === 'f' || key === 'F') { e.preventDefault(); fitView(); return }
    if (key === 'ArrowLeft') { e.preventDefault(); panBy(64, 0); return }
    if (key === 'ArrowRight') { e.preventDefault(); panBy(-64, 0); return }
    if (key === 'ArrowUp') { e.preventDefault(); panBy(0, 64); return }
    if (key === 'ArrowDown') { e.preventDefault(); panBy(0, -64); return }
    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      if (t.closest && t.closest('button')) return
      var linkEl = t.closest && t.closest('[data-mm-focus-node]')
      if (linkEl) { e.preventDefault(); selectTarget('node', linkEl.getAttribute('data-mm-focus-node'), { center: true }); return }
      var nodeEl = t.closest && t.closest('.mm-node')
      if (nodeEl) { e.preventDefault(); selectTarget('node', nodeEl.getAttribute('data-mm-node-id'), {}); return }
      var edgeEl = t.closest && t.closest('[data-mm-edge-id]')
      if (edgeEl) { e.preventDefault(); selectTarget('edge', edgeEl.getAttribute('data-mm-edge-id'), {}); return }
      var zoneEl = t.closest && t.closest('[data-mm-zone-id]')
      if (zoneEl) { e.preventDefault(); selectTarget('zone', zoneEl.getAttribute('data-mm-zone-id'), {}); return }
      var itemEl = t.closest && t.closest('[data-mm-layer-item-id]')
      if (itemEl) { e.preventDefault(); activateLayerItem(itemEl); return }
    }
  }
  function onResize() {
    if (studioViewOn()) return
    if (S.fitMode) fitView()
    else { clampPan(); applyTransform() }
  }
  function bindMinimap() {
    var mini = qs('[data-mm-minimap]', appEl)
    if (!mini) return
    mini.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !S.mini) return
      if (e.preventDefault) e.preventDefault()
      if (e.stopPropagation) e.stopPropagation()
      miniDrag = e.pointerId
      try { mini.setPointerCapture(e.pointerId) } catch (_) {}
      miniPanTo(e.clientX, e.clientY)
    })
    mini.addEventListener('pointermove', function (e) {
      if (miniDrag !== e.pointerId) return
      if (e.preventDefault) e.preventDefault()
      miniPanTo(e.clientX, e.clientY)
    })
    function endMini(e) {
      if (miniDrag !== e.pointerId) return
      miniDrag = null
      try { if (mini.hasPointerCapture && mini.hasPointerCapture(e.pointerId)) mini.releasePointerCapture(e.pointerId) } catch (_) {}
    }
    mini.addEventListener('pointerup', endMini)
    mini.addEventListener('pointercancel', endMini)
  }
  function bindCoreEvents() {
    doc.addEventListener('click', onDocClick)
    doc.addEventListener('click', onCoreClick)
    doc.addEventListener('keydown', onKeyDown)
    doc.addEventListener('fullscreenchange', syncReadingFullscreen)
    doc.addEventListener('webkitfullscreenchange', syncReadingFullscreen)
    window.addEventListener('resize', onResize)
    var st = stage()
    if (st) {
      st.addEventListener('wheel', onWheel, { passive: false })
      st.addEventListener('pointerdown', onPointerDown)
      st.addEventListener('pointermove', onPointerMove)
      st.addEventListener('pointerup', onPointerUp)
      st.addEventListener('pointercancel', onPointerUp)
    }
    var input = qs('[data-mm-search-input]', appEl)
    if (input) {
      input.addEventListener('input', function () {
        S.query = input.value || ''
        S.active = -1
        appEl.removeAttribute('data-mm-active-result')
        clearHitMarks()
        refreshSearch()
        if (String(S.query || '').trim() !== '') {
          if (S.panel !== 'search') showPanel('search')
        } else if (S.panel === 'search') {
          closePanel()
        }
      })
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault()
          if (e.shiftKey) stepResult(-1); else stepResult(1)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          if (e.stopPropagation) e.stopPropagation()
          clearSearch()
          input.blur()
        }
      })
    }
    bindMinimap()
  }
  function getState() {
    var sv = studioViewOn() && typeof studio.getViewState === 'function' ? studio.getViewState() : null
    return {
      mode: data.mode,
      mapId: S.mapId,
      zoom: sv ? sv.zoom : S.k,
      tx: sv ? sv.scrollLeft : S.tx,
      ty: sv ? sv.scrollTop : S.ty,
      fitMode: sv ? sv.fitMode : S.fitMode,
      directoryCollapsed: sv ? !!sv.directoryCollapsed : false,
      selected: S.selected ? { kind: S.selected.kind, id: S.selected.id, mapId: S.selected.mapId } : null,
      layers: { examples: !!S.layers.examples, exercises: !!S.layers.exercises },
      panel: S.panel,
      fs: !!S.fs,
      query: S.query,
      results: S.results.length,
      active: S.active,
      rev: data.rev,
      dirty: { title: !!S.dirty.title, instruction: !!S.dirty.instruction, json: !!S.dirty.json },
      style: data.style || 'legacy',
    }
  }
  window.__MM__ = { getState: getState, setStyle: setMindmapStyle, getStudio: function () { return studio } }

  function initCore() {
    window.__MM_VIEW__ = data
    if (data.style === 'focus' || data.style === 'rail') {
      doc.documentElement.setAttribute('data-mm-style', data.style)
      appEl.setAttribute('data-mm-style', data.style)
      if (window.__MM_STUDIO__ && typeof window.__MM_STUDIO__.create === 'function') {
        studio = window.__MM_STUDIO__.create({
          appEl: appEl, doc: doc, data: data, state: S, rootEl: rootEl, stage: stage,
          getFragment: getFragment, currentMap: currentMap, currentDoc: currentDoc,
          findNode: findNode, selectTarget: selectTarget, switchMap: switchMap,
          notify: notify, syncStyleControls: syncStyleControls, refreshSearch: refreshSearch,
          clearSearch: clearSearch,
        })
      }
    }
    bindCoreEvents()
    updateMapChrome()
    updateLayerToggles()
    renderCurrentCanvas(true)
    refreshSearch()
    updateSearchChrome()
    syncStyleControls()
    if (appApi && appApi.onCoreReady) appApi.onCoreReady()
    appEl.setAttribute('data-mm-ready', '1')
  }

  /* mm:app-only:start */
  /* --------------------------------------------------------------------- *
   * Everything below is app-mode only. html.js removes this whole block for
   * export pages: no fetch, no polling, no editing/generation/ask/delete,
   * no host postMessage. Keep app-only helpers inside these markers.
   * --------------------------------------------------------------------- */
  var pollTimer = 0
  var polling = false
  var pullPromise = null
  var lastConn = true
  var editTitleEl = null
  var editInstructionEl = null
  var editJsonEl = null
  var editMsgEl = null
  var editStateEl = null
  var askQuestionEl = null
  var askMsgEl = null
  var askAnswerEl = null
  var askMetaEl = null
  var askTextEl = null
  var askContextEl = null
  var appWired = false
  var layerBusy = {}

  function hasDirty() { return !!(S.dirty.title || S.dirty.instruction || S.dirty.json) }
  function resetDirtyFlags() { S.dirty.title = false; S.dirty.instruction = false; S.dirty.json = false }
  function clearDraftFields() {
    resetDirtyFlags()
    S.serverUpdatedWhileDirty = false
    if (editInstructionEl) editInstructionEl.value = ''
  }
  function setConn(ok) {
    if (lastConn === ok) { refreshConn(); return }
    lastConn = ok
    refreshConn()
  }
  function refreshConn() {
    var el = qs('[data-mm-conn]', appEl)
    if (!el) return
    el.textContent = lastConn === false ? '连接中断，正在重试…' : ('本地导图包 · rev ' + data.rev)
  }
  function formatApiError(res, fallback) {
    var b = res && res.body
    if (b && Array.isArray(b.errors) && b.errors.length) {
      var parts = []
      for (var i = 0; i < b.errors.length && i < 8; i += 1) {
        var er = b.errors[i] || {}
        parts.push((er.path ? er.path + '：' : '') + (er.message || er.code || '不合法'))
      }
      return parts.join('；')
    }
    if (b && typeof b.message === 'string' && b.message) return b.message
    if (res && res.status === 404) return '接口暂不可用（404）'
    if (res && res.status === 409) return '版本冲突，请刷新后重试'
    if (res && res.status === 400) return '请求内容未通过校验'
    return fallback || '请求失败'
  }
  async function appFetchJson(path, options) {
    var opt = options || {}
    opt.credentials = 'same-origin'
    opt.cache = 'no-store'
    var headers = { Accept: 'application/json' }
    if (opt.body !== undefined) headers['Content-Type'] = 'application/json'
    opt.headers = headers
    var res = await fetch(path, opt)
    var body = null
    try { body = await res.json() } catch (_) { body = null }
    return { ok: res.ok, status: res.status, body: body }
  }
  function appGet(path) { return appFetchJson(path, { method: 'GET' }) }
  function appPost(path, payload) { return appFetchJson(path, { method: 'POST', body: JSON.stringify(payload) }) }
  function qsForApi(extra) {
    return 'book=' + encodeURIComponent(data.book || '') + '&code=' + encodeURIComponent(data.code || '') + (extra ? '&' + extra : '')
  }
  function normalizeClientLayers(raw) {
    var src = raw && typeof raw === 'object' ? raw : {}
    var out = {}
    var keys = ['examples', 'exercises']
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i]
      var layer = src[key] && typeof src[key] === 'object' ? src[key] : {}
      out[key] = {
        status: (layer.status === 'generating' || layer.status === 'done' || layer.status === 'failed') ? layer.status : 'none',
        error: typeof layer.error === 'string' ? layer.error : '',
        items: Array.isArray(layer.items) ? layer.items : [],
      }
    }
    return out
  }
  function mergeView(resp) {
    if (!resp || typeof resp !== 'object') return
    if (resp.maps && typeof resp.maps === 'object' && !Array.isArray(resp.maps)) data.maps = resp.maps
    if (resp.layers && typeof resp.layers === 'object' && !Array.isArray(resp.layers)) data.layers = normalizeClientLayers(resp.layers)
    if (resp.fragments && typeof resp.fragments === 'object' && !Array.isArray(resp.fragments)) data.fragments = resp.fragments
    if (Array.isArray(resp.searchIndex)) data.searchIndex = resp.searchIndex
    // D2 map-view has no searchRich; keep the page's initial dictionary (keys
    // are content-addressed, so unchanged entries still resolve after a poll).
    if (resp.searchRich && typeof resp.searchRich === 'object' && !Array.isArray(resp.searchRich)) data.searchRich = resp.searchRich
    if (typeof resp.rev === 'number') data.rev = resp.rev
    if (typeof resp.atlas === 'string' && resp.atlas) data.atlas = resp.atlas
    if (typeof resp.bookTitle === 'string') data.bookTitle = resp.bookTitle
    if (typeof resp.chapterTitle === 'string') data.chapterTitle = resp.chapterTitle
    if (typeof resp.book === 'string' && resp.book) data.book = resp.book
    if (typeof resp.code === 'string' && resp.code) data.code = resp.code
    if (resp.generator !== undefined) data.generator = resp.generator
    if (typeof resp.sourceHash === 'string') data.sourceHash = resp.sourceHash
    if (resp.state && typeof resp.state === 'object') data.state = resp.state
    if (typeof resp.exerciseUrlBase === 'string' && resp.exerciseUrlBase.charAt(0) === '/' && resp.exerciseUrlBase.slice(0, 2) !== '//') data.exerciseUrlBase = resp.exerciseUrlBase
    // Theme belongs to the initial URL and the host's `theme` message only.
    // A poll response must never overwrite it: map-view without `?theme`
    // defaults to light, and applying that on every rev bump flipped a dark
    // page to light during generation, save, undo and auto layers. The export
    // and pop-out links are refreshed by appOnViewUpdate() after applyViewUpdate.
    data.initialMapId = S.mapId
    window.__MM_VIEW__ = data
    applyViewUpdate()
    refreshConn()
  }
  function schedulePoll(delay) {
    if (pollTimer) clearTimeout(pollTimer)
    var ms = typeof delay === 'number' ? delay : (document.hidden ? 3000 : 800)
    pollTimer = setTimeout(pollTick, ms)
  }
  async function pollTick() {
    pollTimer = 0
    if (!polling) {
      polling = true
      try { await pollOnce() } catch (_) { setConn(false) } finally { polling = false }
    }
    schedulePoll()
  }
  async function pollOnce() {
    var res = await appGet('/math-figure/map-state?' + qsForApi())
    if (!res.ok || !res.body || res.body.ok === false) { setConn(false); return }
    setConn(true)
    var st = res.body
    if (typeof st.rev === 'number' && st.rev !== data.rev) await pullView()
  }
  async function pullView() {
    if (pullPromise !== null) return pullPromise
    pullPromise = (async function () {
      try {
        var res = await appGet('/math-figure/map-view?' + qsForApi('mapId=' + encodeURIComponent(S.mapId) + '&theme=' + (data.theme === 'dark' ? 'dark' : 'light')))
        if (!res.ok || !res.body || res.body.ok === false) { setConn(false); return false }
        mergeView(res.body)
        return true
      } finally {
        pullPromise = null
      }
    })()
    return pullPromise
  }
  async function syncNow() {
    try {
      var ok = await pullView()
      setConn(!!ok)
      return ok
    } catch (_) {
      setConn(false)
      return false
    }
  }

  /* ---- export link (app-only download entry) --------------------------- */
  function exportHrefNow() {
    return '/math-figure/map-export?book=' + encodeURIComponent(data.book || '')
      + '&code=' + encodeURIComponent(data.code || '')
      + '&theme=' + (data.theme === 'dark' ? 'dark' : 'light')
      + (data.style === 'rail' ? '&style=rail' : '')
  }
  function appOnStyleChange(style) {
    var value = style === 'rail' ? 'rail' : 'focus'
    updateExportLink()
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ type: 'pdfdesk-ext:mindmap', action: 'style-changed', style: value }, '*') } catch (_) {}
    }
  }
  function updateExportLink() {
    var link = qs('[data-mm-export]', appEl)
    if (!link) return
    link.setAttribute('href', exportHrefNow())
    var popout = qs('[data-mm-popout]', appEl)
    if (popout) {
      popout.setAttribute('href', '/math-figure/map?' + qsForApi('theme=' + (data.theme === 'dark' ? 'dark' : 'light') + (data.style === 'rail' ? '&style=rail' : '')))
    }
  }

  /* ---- edit panel state ------------------------------------------------ */
  function appCurrentState() {
    var st = data.state && data.state[S.mapId] ? data.state[S.mapId] : null
    var m = currentMap()
    return {
      status: m && m.status ? m.status : 'none',
      rev: m && typeof m.rev === 'number' ? m.rev : 0,
      stale: !!(m && m.stale),
      orphan: !!(m && m.orphan),
      hasPrev: !!(m && m.prev) || !!(st && st.hasPrev),
      error: (m && m.error) || (st && st.error) || '',
    }
  }
  function editShowMsg(text, kind) {
    if (!editMsgEl) return
    editMsgEl.textContent = text || ''
    editMsgEl.setAttribute('data-kind', kind || 'info')
    editMsgEl.hidden = !text
  }
  function editClearMsg() {
    if (!editMsgEl) return
    editMsgEl.textContent = ''
    editMsgEl.hidden = true
  }
  function renderEditState() {
    if (!editStateEl) return
    var m = currentMap()
    if (!m) { editStateEl.textContent = ''; return }
    var st = appCurrentState()
    var statusText = st.status === 'generating' ? '生成中…（后台继续）' : st.status === 'done' ? '已生成' : st.status === 'failed' ? '失败' : '未生成'
    var text = '当前状态：' + statusText + ' · rev ' + st.rev
    if (st.status === 'failed' && st.error) text += ' · ' + st.error.slice(0, 100)
    if (st.stale) text += ' · 可能过期'
    if (st.orphan) text += ' · 未挂接'
    if (hasDirty()) text += ' · 有未保存修改'
    if (S.serverUpdatedWhileDirty) text += ' · 服务端已更新，未保存内容已保留'
    editStateEl.textContent = text
  }
  function syncEditFields(force) {
    if (!editTitleEl || !editJsonEl) return
    var m = currentMap()
    if (force || !S.dirty.title) editTitleEl.value = m ? (m.title || '') : ''
    if (force || !S.dirty.json) editJsonEl.value = m && m.doc ? JSON.stringify(m.doc, null, 2) : ''
    var label = qs('[data-mm-edit-map-title]', appEl)
    if (label) label.textContent = m ? (m.title || '当前图') : '当前图'
  }
  function updateEditAvailability() {
    if (!editTitleEl || !editJsonEl || !editInstructionEl) return
    var m = currentMap()
    var st = appCurrentState()
    var busy = st.status === 'generating'
    var hasDoc = !!(m && m.doc)
    var busyEdit = !!S.busy.edit
    var saveTitleBtn = qs('[data-mm-action="save-title"]', appEl)
    var reviseBtn = qs('[data-mm-action="revise"]', appEl)
    var applyBtn = qs('[data-mm-action="apply-json"]', appEl)
    var undoBtn = qs('[data-mm-action="undo"]', appEl)
    var rebuildBtn = qs('[data-mm-action="rebuild-current"]', appEl)
    var delMapBtn = qs('[data-mm-action="delete-map"]', appEl)
    var delBundleBtn = qs('[data-mm-action="delete-bundle"]', appEl)
    // D2's map-save rejects title/summary/doc edits while the map has no doc
    // (409 no-doc), so the panel keeps those fields disabled until it exists.
    editTitleEl.disabled = !m || !hasDoc || busy || busyEdit
    if (!hasDoc) {
      editJsonEl.disabled = true
      editJsonEl.placeholder = '当前图还没有生成，暂无可编辑的 JSON。先生成这张图，或让 AI 按修改要求生成。'
    } else {
      editJsonEl.disabled = busyEdit
      editJsonEl.placeholder = ''
    }
    if (saveTitleBtn) saveTitleBtn.disabled = !m || !hasDoc || busy || busyEdit || !S.dirty.title
    if (reviseBtn) reviseBtn.disabled = !m || busy || busyEdit || !hasDoc || String(editInstructionEl.value || '').trim() === ''
    if (applyBtn) applyBtn.disabled = !m || busy || busyEdit || !hasDoc
    if (undoBtn) undoBtn.disabled = !m || busy || busyEdit || !st.hasPrev
    if (rebuildBtn) rebuildBtn.disabled = !m || busy || busyEdit
    if (delMapBtn) {
      delMapBtn.disabled = !m || S.mapId === (data.atlas || ATLAS)
      delMapBtn.title = S.mapId === (data.atlas || ATLAS) ? '章总览不能单独删除；可以删除整包' : '删除当前图（需要确认）'
    }
    if (delBundleBtn) delBundleBtn.disabled = false
    renderEditState()
  }

  /* ---- ask panel state ------------------------------------------------- */
  function askShowMsg(text, kind) {
    if (!askMsgEl) return
    askMsgEl.textContent = text || ''
    askMsgEl.setAttribute('data-kind', kind || 'error')
    askMsgEl.hidden = !text
  }
  function updateAskUi() {
    var submit = qs('[data-mm-action="ask-submit"]', appEl)
    if (!submit) return
    var nodeOk = !!(S.selected && S.selected.kind === 'node' && S.selected.mapId === S.mapId)
    submit.disabled = !!S.busy.ask || !nodeOk || !askQuestionEl || String(askQuestionEl.value || '').trim() === ''
    submit.setAttribute('aria-busy', S.busy.ask ? 'true' : 'false')
    submit.textContent = ''
    submit.appendChild(mk('span', '', S.busy.ask ? '正在思考…' : '提问'))
  }
  function syncAskContext() {
    if (!askContextEl) return
    var m = currentMap()
    var mapTitle = m ? (m.title || '未命名图') : '—'
    var rev = m && typeof m.rev === 'number' ? m.rev : 0
    var key = S.mapId + '|' + (S.selected && S.selected.kind === 'node' ? S.selected.id : '')
    if (key !== S.askKey) {
      S.askKey = key
      if (askAnswerEl) askAnswerEl.hidden = true
      if (askTextEl) askTextEl.textContent = ''
      if (askMetaEl) askMetaEl.textContent = ''
      if (askMsgEl) { askMsgEl.hidden = true; askMsgEl.textContent = '' }
    }
    var lines = ['当前图：' + mapTitle + '（rev ' + rev + '）']
    if (S.selected && S.selected.kind === 'node' && S.selected.mapId === S.mapId) {
      var node = findNode(S.selected.id)
      var label = node && typeof node.label === 'string' ? node.label : S.selected.id
      lines.push('选中节点：' + label)
      if (node && typeof node.summary === 'string' && node.summary.trim() !== '') lines.push('摘要：' + node.summary)
    } else {
      lines.push('尚未选中节点：先在图中点选一个节点（或从搜索结果定位）。')
    }
    askContextEl.textContent = lines.join('\n')
  }
  function updateAskButton() {
    var btn = qs('[data-mm-action="ask-toggle"]', appEl)
    if (!btn) return
    var ok = !!(S.selected && S.selected.kind === 'node' && S.selected.mapId === S.mapId)
    btn.disabled = !ok
    if (ok) {
      var node = findNode(S.selected.id)
      var label = node && typeof node.label === 'string' ? node.label : S.selected.id
      var short = label.length > 24 ? label.slice(0, 23) + '…' : label
      btn.setAttribute('aria-label', '问 AI 此节点：' + short)
      btn.title = '问 AI 此节点：' + label
    } else {
      btn.setAttribute('aria-label', '问 AI 此节点（先选中一个节点）')
      btn.title = '先选中一个节点'
    }
  }

  /* ---- panel open / map change / view update --------------------------- */
  function appOnMapChange() {
    S.lastUiMapId = S.mapId
    clearDraftFields()
    syncEditFields(true)
    editClearMsg()
    updateEditAvailability()
    updateAskButton()
    syncAskContext()
    updateAskUi()
  }
  function appOnEditOpen() {
    syncEditFields(false)
    updateEditAvailability()
  }
  function appOnAskOpen() {
    updateAskButton()
    syncAskContext()
    updateAskUi()
  }
  function appOnSelectionChange() {
    updateAskButton()
    syncAskContext()
    updateAskUi()
  }
  function appOnViewUpdate() {
    updateExportLink()
    // A poll can replace the canvas while a map-layer POST is still in
    // flight; re-apply the request-in-flight spinner/disabled state.
    if (layerBusy.examples) setLayerBusy('examples', true)
    if (layerBusy.exercises) setLayerBusy('exercises', true)
    if (S.lastUiMapId !== S.mapId) {
      appOnMapChange()
    } else {
      if (hasDirty()) S.serverUpdatedWhileDirty = true
      syncEditFields(false)
      updateEditAvailability()
      updateAskButton()
      syncAskContext()
      updateAskUi()
    }
    refreshConn()
    if (S.panel === 'edit') renderEditState()
  }

  /* ---- host bridge ------------------------------------------------------ */
  function openExercise(item) {
    var address = item.getAttribute('data-mm-address') || ''
    var sectionId = item.getAttribute('data-mm-section-id') || ''
    var base = typeof data.exerciseUrlBase === 'string' ? data.exerciseUrlBase : '/pdfdesk/chapter-exercises'
    var msg = {
      type: 'pdfdesk-ext:mindmap',
      action: 'open-exercise',
      bookId: data.book || '',
      code: data.code || '',
      address: address,
      url: base + '?book=' + encodeURIComponent(data.book || '') + '&code=' + encodeURIComponent(data.code || '') + (address ? '#addr-' + encodeURIComponent(address) : ''),
    }
    if (sectionId) msg.sectionId = sectionId
    var target = window
    try { if (window.parent && window.parent !== window) target = window.parent } catch (_) { target = window }
    try { target.postMessage(msg, '*') } catch (_) {}
    if (target === window) notify('已请求打开章课本习题：' + (address || sectionId || ''))
  }

  /* ---- actions ---------------------------------------------------------- */
  function setGenerateBusy(mapId, busy) {
    var btns = qsa('[data-mm-generate="' + cssEsc(mapId) + '"]', appEl)
    var cur = data.maps ? data.maps[mapId] : null
    btns.forEach(function (b) {
      if (busy) {
        b.disabled = true
        b.setAttribute('aria-busy', 'true')
        b.classList.add('is-busy')
      } else {
        b.removeAttribute('aria-busy')
        if (cur && cur.status === 'generating') {
          b.disabled = true
          b.classList.add('is-busy')
        } else {
          b.disabled = false
          b.classList.remove('is-busy')
        }
      }
    })
  }
  async function onGenerateClick(btn) {
    var mapId = btn.getAttribute('data-mm-generate')
    var mode = btn.getAttribute('data-mm-mode') || 'new'
    var map = data.maps && data.maps[mapId]
    if (!map) { notify('要生成的目标图不存在', true); return }
    if (map.status === 'generating') { notify('这张图正在生成中，请稍候', true); return }
    setGenerateBusy(mapId, true)
    try {
      var payload = { book: data.book, code: data.code, mapId: mapId, mode: mode, baseRev: typeof map.rev === 'number' ? map.rev : 0, theme: data.theme }
      if (mode === 'rebuild') payload.force = true
      var res = await appPost('/math-figure/map-generate', payload)
      if (res.ok && res.body && res.body.ok !== false) {
        notify(mode === 'rebuild' ? '已开始重建，后台进行中…' : '已开始生成，后台进行中…')
        await syncNow()
      } else if (res.status === 409 && (!res.body || res.body.code !== 'no-source')) {
        notify('版本冲突：' + formatApiError(res, '请刷新后重试'), true)
        await syncNow()
      } else {
        notify('生成请求失败：' + formatApiError(res, '请求失败'), true)
        await syncNow()
      }
    } catch (_) {
      notify('网络异常，生成请求没有送达', true)
    } finally {
      setGenerateBusy(mapId, false)
      if (S.panel === 'edit') updateEditAvailability()
    }
  }
  /* ---- layer rail generate/retry ---------------------------------------- */
  function layerLabelOf(key) { return key === 'examples' ? '例题' : '习题' }
  function layerStatusOf(key) {
    var layer = data.layers && typeof data.layers === 'object' ? data.layers[key] : null
    return layer && typeof layer.status === 'string' ? layer.status : 'none'
  }
  // Request-in-flight UI: disable the rail button and show a spinner. When a
  // poll/replace already rendered a 'generating' button, leave that state alone.
  function setLayerBusy(key, busy) {
    var btns = qsa('[data-mm-layer-generate="' + cssEsc(key) + '"]', appEl)
    var status = layerStatusOf(key)
    btns.forEach(function (b) {
      if (busy) {
        b.disabled = true
        b.setAttribute('aria-busy', 'true')
        b.classList.add('is-busy')
        b.textContent = ''
        b.appendChild(mk('span', 'mm-spinner', ''))
        b.appendChild(doc.createTextNode('生成中…'))
        return
      }
      if (status === 'generating') return
      b.disabled = false
      b.removeAttribute('aria-busy')
      b.classList.remove('is-busy')
      var failed = status === 'failed'
      var label = failed ? '重试' : '生成'
      b.textContent = label
      b.setAttribute('aria-label', label + layerLabelOf(key) + '图层')
      b.title = (failed ? '重试生成' : '生成') + layerLabelOf(key) + '图层'
    })
  }
  async function onLayerGenerateClick(btn) {
    var layer = btn.getAttribute('data-mm-layer-generate')
    if (layer !== 'examples' && layer !== 'exercises') return
    if (layerBusy[layer]) return
    var status = layerStatusOf(layer)
    if (status === 'generating') { notify(layerLabelOf(layer) + '图层正在生成中，请稍候', true); return }
    if (status === 'done') return
    var action = status === 'failed' ? 'retry' : 'generate'
    layerBusy[layer] = true
    setLayerBusy(layer, true)
    try {
      var res = await appPost('/math-figure/map-layer', { book: data.book, code: data.code, layer: layer, action: action })
      if (res.ok && res.body && res.body.ok !== false) {
        notify((action === 'retry' ? '已开始重试' : '已开始生成') + layerLabelOf(layer) + '图层，后台进行中…')
        await syncNow()
        if (res.body.status === 'done') notify(layerLabelOf(layer) + '图层已生成')
      } else {
        notify('生成' + layerLabelOf(layer) + '图层失败：' + formatApiError(res, '请求失败'), true)
        await syncNow()
      }
    } catch (_) {
      notify('网络异常，图层生成请求没有送达', true)
    } finally {
      layerBusy[layer] = false
      setLayerBusy(layer, false)
    }
  }
  function onEditToggle() {
    if (S.panel === 'edit') { closePanel(); return }
    showPanel('edit')
    if (editTitleEl && !editTitleEl.disabled) { try { editTitleEl.focus() } catch (_) {} }
  }
  function onAskToggle() {
    if (!(S.selected && S.selected.kind === 'node')) { notify('先在图中选中一个节点，再问 AI', true); return }
    if (S.panel === 'ask') { closePanel(); return }
    showPanel('ask')
    if (askQuestionEl) { try { askQuestionEl.focus() } catch (_) {} }
  }
  async function onSaveTitle() {
    var m = currentMap()
    if (!m || m.status === 'generating' || S.busy.edit) return
    var value = String(editTitleEl.value || '').trim()
    if (value === '') { editShowMsg('标题不能为空。旧标题保持不变。', 'error'); return }
    S.busy.edit = true
    S.busy.editKind = 'title'
    updateEditAvailability()
    editShowMsg('正在保存标题…', 'info')
    try {
      var res = await appPost('/math-figure/map-save', { book: data.book, code: data.code, mapId: S.mapId, baseRev: m.rev, title: value })
      if (res.ok && res.body && res.body.ok !== false) {
        S.dirty.title = false
        S.serverUpdatedWhileDirty = false
        editShowMsg('标题已保存。', 'ok')
        notify('标题已保存')
        await syncNow()
      } else if (res.status === 409) {
        if (res.body && res.body.code === 'no-doc') {
          editShowMsg('这张图还没有生成，暂时不能保存标题；请先生成这张图。', 'error')
          notify('当前图还没有生成，无法保存标题', true)
        } else {
          editShowMsg('版本已更新，未覆盖保存。请点“刷新服务端状态”后重试。', 'error')
          notify('版本冲突，请刷新后重试', true)
        }
      } else {
        editShowMsg('保存失败：' + formatApiError(res, '请求失败') + '。旧标题保持不变。', 'error')
        notify('标题保存失败', true)
      }
    } catch (_) {
      editShowMsg('网络异常，标题没有保存；旧标题保持不变。', 'error')
      notify('网络异常，标题保存失败', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onRevise() {
    var m = currentMap()
    if (!m || m.status === 'generating' || S.busy.edit) return
    if (!m.doc) { editShowMsg('当前图还没有内容，先生成它。', 'error'); return }
    var instruction = String(editInstructionEl.value || '').trim()
    if (instruction === '') { editShowMsg('请先写下修改要求。', 'error'); return }
    S.busy.edit = true
    S.busy.editKind = 'revise'
    updateEditAvailability()
    editShowMsg('正在提交修改要求…', 'info')
    try {
      var res = await appPost('/math-figure/map-generate', { book: data.book, code: data.code, mapId: S.mapId, mode: 'revise', instruction: instruction, baseRev: m.rev, theme: data.theme })
      if (res.ok && res.body && res.body.ok !== false) {
        S.dirty.instruction = false
        S.serverUpdatedWhileDirty = false
        editInstructionEl.value = ''
        editShowMsg('已提交修改要求，AI 正在后台修订；新版本成功前旧图一直保留。', 'info')
        notify('已提交修改要求，后台修订中…')
        await syncNow()
      } else if (res.status === 409) {
        if (res.body && (res.body.code === 'no-doc' || res.body.code === 'no-source')) {
          editShowMsg('修订未提交：' + formatApiError(res, '当前状态不允许修订') + '。旧图保持不变。', 'error')
          notify('修订未提交，旧图保持不变', true)
        } else {
          editShowMsg('版本已更新，未提交修订。请点“刷新服务端状态”后重试。', 'error')
          notify('版本冲突，请刷新后重试', true)
        }
      } else {
        editShowMsg('修订请求失败：' + formatApiError(res, '请求失败') + '。旧图保持不变。', 'error')
        notify('修订请求失败，旧图保持不变', true)
      }
    } catch (_) {
      editShowMsg('网络异常，修订请求没有送达；旧图保持不变。', 'error')
      notify('网络异常，修订请求失败', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onApplyJson() {
    var m = currentMap()
    if (!m || m.status === 'generating' || S.busy.edit) return
    if (!m.doc) { editShowMsg('当前图还没有内容，无法应用 JSON。', 'error'); return }
    var raw = String(editJsonEl.value || '')
    var parsed
    try { parsed = JSON.parse(raw) } catch (err) {
      editShowMsg('JSON 语法错误：' + String(err && err.message ? err.message : err) + '。旧图保持不变。', 'error')
      return
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      editShowMsg('JSON 顶层必须是对象（zones / nodes / edges）。旧图保持不变。', 'error')
      return
    }
    S.busy.edit = true
    S.busy.editKind = 'json'
    updateEditAvailability()
    editShowMsg('正在校验并应用…', 'info')
    try {
      var res = await appPost('/math-figure/map-save', { book: data.book, code: data.code, mapId: S.mapId, baseRev: m.rev, doc: parsed })
      if (res.ok && res.body && res.body.ok !== false) {
        S.dirty.json = false
        S.serverUpdatedWhileDirty = false
        editShowMsg('已应用并重绘。旧版本已保留，可用“撤销上一版”恢复。', 'ok')
        notify('已应用并重绘')
        await syncNow()
      } else if (res.status === 409) {
        if (res.body && res.body.code === 'no-doc') {
          editShowMsg('这张图还没有生成，暂时不能应用 JSON；请先生成这张图。你的修改仍保留在编辑框里。', 'error')
          notify('当前图还没有生成，无法应用 JSON', true)
        } else {
          editShowMsg('版本已更新，未覆盖保存。请点“刷新服务端状态”后重试（你的 JSON 修改仍保留在编辑框里）。', 'error')
          notify('版本冲突，请刷新后重试', true)
        }
      } else if (res.status === 400) {
        editShowMsg('校验失败，旧图保持不变：' + formatApiError(res, '内容不合法'), 'error')
        notify('JSON 未通过校验，旧图保持不变', true)
      } else {
        editShowMsg('保存失败：' + formatApiError(res, '请求失败') + '。旧图保持不变。', 'error')
        notify('保存失败，旧图保持不变', true)
      }
    } catch (_) {
      editShowMsg('网络异常，JSON 没有保存；旧图保持不变。', 'error')
      notify('网络异常，保存失败', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onUndo() {
    var m = currentMap()
    if (!m || m.status === 'generating' || S.busy.edit) return
    if (!appCurrentState().hasPrev) { editShowMsg('没有可撤销的上一版。', 'error'); return }
    if (hasDirty() && !window.confirm('撤销会把这张图恢复为上一版，并丢弃编辑面板里尚未保存的修改。继续？')) return
    S.busy.edit = true
    S.busy.editKind = 'undo'
    updateEditAvailability()
    editShowMsg('正在撤销…', 'info')
    try {
      var res = await appPost('/math-figure/map-undo', { book: data.book, code: data.code, mapId: S.mapId, baseRev: m.rev })
      if (res.ok && res.body && res.body.ok !== false) {
        clearDraftFields()
        editShowMsg('已撤销：当前显示上一版。再点一次可切回。', 'ok')
        notify('已撤销这一版')
        await syncNow()
      } else if (res.status === 409) {
        if (res.body && res.body.code === 'nothing-to-undo') {
          editShowMsg('没有可撤销的上一版。', 'error')
          notify('没有可撤销的上一版', true)
        } else {
          editShowMsg('版本已更新，未撤销。请点“刷新服务端状态”后重试。', 'error')
          notify('版本冲突，请刷新后重试', true)
        }
      } else {
        editShowMsg('撤销失败：' + formatApiError(res, '请求失败') + '。当前图保持不变。', 'error')
        notify('撤销失败', true)
      }
    } catch (_) {
      editShowMsg('网络异常，撤销没有完成；当前图保持不变。', 'error')
      notify('网络异常，撤销失败', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onRebuildCurrent() {
    var m = currentMap()
    if (!m || m.status === 'generating' || S.busy.edit) return
    if (!window.confirm('重建当前图会重新调用模型并替换当前内容（旧版仍可撤销）。继续？')) return
    var mode = m.status === 'failed' ? 'retry' : 'rebuild'
    S.busy.edit = true
    S.busy.editKind = 'rebuild'
    updateEditAvailability()
    try {
      var payload = { book: data.book, code: data.code, mapId: S.mapId, mode: mode, baseRev: typeof m.rev === 'number' ? m.rev : 0, theme: data.theme }
      if (mode === 'rebuild') payload.force = true
      var res = await appPost('/math-figure/map-generate', payload)
      if (res.ok && res.body && res.body.ok !== false) {
        notify('已开始重建当前图，后台进行中…')
        editShowMsg('已开始重建；新版本成功前旧图一直保留。', 'info')
        await syncNow()
      } else {
        editShowMsg('重建请求失败：' + formatApiError(res, '请求失败') + '。旧图保持不变。', 'error')
        notify('重建请求失败', true)
      }
    } catch (_) {
      editShowMsg('网络异常，重建请求没有送达。', 'error')
      notify('网络异常，重建请求失败', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onSyncNow() {
    var btn = qs('[data-mm-action="sync-now"]', appEl)
    if (btn) btn.disabled = true
    try {
      var ok = await syncNow()
      if (ok) { editShowMsg('已与服务端同步。', 'ok'); notify('已刷新服务端状态') }
      else notify('刷新失败，稍后会自动重试', true)
    } catch (_) {
      notify('刷新失败，稍后会自动重试', true)
    } finally {
      if (btn) btn.disabled = false
      updateEditAvailability()
    }
  }
  async function onDeleteMap() {
    var m = currentMap()
    if (!m || S.busy.edit) return
    if (S.mapId === (data.atlas || ATLAS)) { notify('章总览不能单独删除；可以删除整包后重新生成。', true); return }
    if (!window.confirm('删除当前图「' + (m.title || '未命名图') + '」？\n\n已生成的内容会被删除；指向它的入口将变成普通节点；正在进行的任务会被取消。此操作不可撤销。')) return
    S.busy.edit = true
    S.busy.editKind = 'delete'
    updateEditAvailability()
    try {
      var res = await appPost('/math-figure/map-delete', { book: data.book, code: data.code, mapId: S.mapId })
      if (res.ok && res.body && res.body.ok !== false) {
        clearDraftFields()
        S.fitMode = true
        notify('已删除当前图')
        await syncNow()
      } else {
        editShowMsg('删除失败：' + formatApiError(res, '请求失败') + '。当前图保持不变。', 'error')
        notify('删除失败', true)
      }
    } catch (_) {
      notify('网络异常，删除没有完成', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onDeleteBundle() {
    if (S.busy.edit) return
    if (!window.confirm('删除本章整包导图？\n\n将移除章总览、所有逻辑链与内图、图层以及后台生成任务；不可恢复。')) return
    S.busy.edit = true
    S.busy.editKind = 'delete'
    updateEditAvailability()
    try {
      var res = await appPost('/math-figure/map-delete', { book: data.book, code: data.code, bundle: true })
      if (res.ok && res.body && res.body.ok !== false) {
        clearDraftFields()
        S.mapId = data.atlas || ATLAS
        S.selected = null
        S.fitMode = true
        notify('已删除本章整包导图')
        await syncNow()
      } else {
        editShowMsg('删除失败：' + formatApiError(res, '请求失败') + '。整包保持不变。', 'error')
        notify('删除整包失败', true)
      }
    } catch (_) {
      notify('网络异常，删除整包没有完成', true)
    } finally {
      S.busy.edit = false
      S.busy.editKind = ''
      updateEditAvailability()
    }
  }
  async function onAskSubmit() {
    if (S.busy.ask) return
    if (!(S.selected && S.selected.kind === 'node' && S.selected.mapId === S.mapId)) { askShowMsg('请先在图中选中一个节点，再提问。', 'error'); return }
    var question = String(askQuestionEl ? askQuestionEl.value : '').trim()
    if (question === '') { askShowMsg('请输入你的问题。', 'error'); return }
    var node = findNode(S.selected.id)
    var nodeLabel = node && typeof node.label === 'string' ? node.label : S.selected.id
    var reqMapId = S.mapId
    var reqNodeId = S.selected.id
    var cm = currentMap()
    var reqRev = cm && typeof cm.rev === 'number' ? cm.rev : 0
    S.busy.ask = true
    askShowMsg('', 'info')
    if (askAnswerEl) askAnswerEl.hidden = true
    updateAskUi()
    try {
      var res = await appPost('/math-figure/map-ask', { book: data.book, code: data.code, mapId: reqMapId, nodeId: reqNodeId, question: question })
      if (res.ok && res.body && res.body.ok !== false && typeof res.body.answer === 'string') {
        var meta = res.body.meta && typeof res.body.meta === 'object' ? res.body.meta : {}
        var metaMapId = typeof meta.mapId === 'string' && meta.mapId ? meta.mapId : reqMapId
        var metaRev = typeof meta.rev === 'number' ? meta.rev : reqRev
        var metaMap = data.maps && data.maps[metaMapId]
        var metaTitle = metaMap && metaMap.title ? metaMap.title : metaMapId
        var metaText = '引用：' + metaTitle + ' · 节点「' + nodeLabel + '」 · rev ' + metaRev
        var curM = currentMap()
        if (metaMapId !== S.mapId || metaRev !== (curM && curM.rev)) {
          metaText += '（回答对应旧快照；当前图 rev ' + (curM && curM.rev) + '）'
        }
        if (askMetaEl) askMetaEl.textContent = metaText
        if (askTextEl) askTextEl.textContent = res.body.answer
        if (askAnswerEl) askAnswerEl.hidden = false
      } else if (res.status === 404) {
        askShowMsg('问 AI 暂不可用：这个功能还没有启用（404）。图没有任何变化。', 'error')
      } else {
        askShowMsg('提问失败：' + formatApiError(res, '请求失败') + '。图没有任何变化。', 'error')
      }
    } catch (_) {
      askShowMsg('网络异常，问题没有送达。图没有任何变化。', 'error')
    } finally {
      S.busy.ask = false
      updateAskUi()
    }
  }

  /* ---- wiring ----------------------------------------------------------- */
  function onAppClick(e) {
    var t = e.target
    if (!t || typeof t.closest !== 'function') return
    var layerGen = t.closest('[data-mm-layer-generate]')
    if (layerGen) {
      if (layerGen.disabled) return
      e.preventDefault()
      onLayerGenerateClick(layerGen)
      return
    }
    var gen = t.closest('[data-mm-generate]')
    if (gen) {
      if (gen.disabled) return
      e.preventDefault()
      onGenerateClick(gen)
      return
    }
    var btn = t.closest('button[data-mm-action]')
    if (!btn || btn.disabled) return
    var action = btn.getAttribute('data-mm-action')
    if (action === 'edit-toggle') { e.preventDefault(); onEditToggle(); return }
    if (action === 'ask-toggle') { e.preventDefault(); onAskToggle(); return }
    if (action === 'save-title') { e.preventDefault(); onSaveTitle(); return }
    if (action === 'revise') { e.preventDefault(); onRevise(); return }
    if (action === 'apply-json') { e.preventDefault(); onApplyJson(); return }
    if (action === 'undo') { e.preventDefault(); onUndo(); return }
    if (action === 'rebuild-current') { e.preventDefault(); onRebuildCurrent(); return }
    if (action === 'sync-now') { e.preventDefault(); onSyncNow(); return }
    if (action === 'delete-map') { e.preventDefault(); onDeleteMap(); return }
    if (action === 'delete-bundle') { e.preventDefault(); onDeleteBundle(); return }
    if (action === 'ask-submit') { e.preventDefault(); onAskSubmit(); return }
  }
  function bindAppEvents() {
    if (appWired) return
    appWired = true
    doc.addEventListener('click', onAppClick)
    editTitleEl = qs('[data-mm-edit-title]', appEl)
    editInstructionEl = qs('[data-mm-edit-instruction]', appEl)
    editJsonEl = qs('[data-mm-edit-json]', appEl)
    editMsgEl = qs('[data-mm-edit-msg]', appEl)
    editStateEl = qs('[data-mm-edit-state]', appEl)
    askQuestionEl = qs('[data-mm-ask-question]', appEl)
    askMsgEl = qs('[data-mm-ask-msg]', appEl)
    askAnswerEl = qs('[data-mm-ask-answer]', appEl)
    askMetaEl = qs('[data-mm-ask-meta]', appEl)
    askTextEl = qs('[data-mm-ask-text]', appEl)
    askContextEl = qs('[data-mm-ask-context]', appEl)
    if (editTitleEl) editTitleEl.addEventListener('input', function () {
      S.dirty.title = true
      S.serverUpdatedWhileDirty = false
      editClearMsg()
      updateEditAvailability()
    })
    if (editInstructionEl) editInstructionEl.addEventListener('input', function () {
      S.dirty.instruction = String(editInstructionEl.value || '').trim() !== ''
      S.serverUpdatedWhileDirty = false
      editClearMsg()
      updateEditAvailability()
    })
    if (editJsonEl) editJsonEl.addEventListener('input', function () {
      S.dirty.json = true
      S.serverUpdatedWhileDirty = false
      editClearMsg()
      updateEditAvailability()
    })
    if (askQuestionEl) {
      askQuestionEl.addEventListener('input', updateAskUi)
      askQuestionEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          onAskSubmit()
        }
      })
    }
    doc.addEventListener('visibilitychange', function () {
      if (pollTimer) clearTimeout(pollTimer)
      schedulePoll(document.hidden ? 3000 : 0)
    })
    window.addEventListener('message', function (e) {
      var msg = e && e.data
      if (!msg || msg.type !== 'pdfdesk-ext:mindmap') return
      if (msg.action === 'theme' && (msg.theme === 'light' || msg.theme === 'dark')) {
        data.theme = msg.theme
        doc.documentElement.setAttribute('data-theme', msg.theme)
        if (studio && studio.active()) renderCurrentCanvas(true)
        updateExportLink()
      }
      if (msg.action === 'style' && (msg.style === 'focus' || msg.style === 'rail')) {
        setMindmapStyle(msg.style, { persist: false })
        updateExportLink()
      }
    })
  }
  function appOnCoreReady() {
    bindAppEvents()
    S.lastUiMapId = S.mapId
    updateExportLink()
    clearDraftFields()
    syncEditFields(true)
    editClearMsg()
    updateEditAvailability()
    updateAskButton()
    syncAskContext()
    updateAskUi()
    setConn(true)
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ type: 'pdfdesk-ext:mindmap', action: 'ready' }, '*') } catch (_) {}
    }
    schedulePoll(800)
  }
  appApi = {
    isApp: true,
    canLeave: function () {
      if (!hasDirty()) return true
      return window.confirm('编辑面板里有尚未保存的修改，切换图会丢弃这些修改。继续？')
    },
    onSelectionChange: appOnSelectionChange,
    onMapChange: appOnMapChange,
    onViewUpdate: appOnViewUpdate,
    onPanelOpen: function (name) {
      if (name === 'edit') appOnEditOpen()
      else if (name === 'ask') appOnAskOpen()
    },
    onLayerActivate: function (item) {
      if (item.getAttribute('data-mm-layer-kind') === 'exr') {
        openExercise(item)
        return true
      }
      return false
    },
    onPanelClose: function () {},
    onStyleChange: appOnStyleChange,
    openExercise: openExercise,
    ensureFragment: function () {
      syncNow().then(function (ok) {
        if (!ok || typeof getFragment(S.mapId) !== 'string') notify('暂时没有拿到这张图的内容，稍后重试或点“刷新”', true)
      })
    },
    onCoreReady: appOnCoreReady,
  }
  /* mm:app-only:end */

  initCore()
})()
