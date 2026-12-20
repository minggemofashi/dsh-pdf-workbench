/**
 * Neutral standalone pages for question-HTML documents owned by general
 * conversations.
 *
 * The writer's answer Markdown goes through the same Host renderer as every
 * other artifact (Markdown, KaTeX, code fences and tables), and the page is
 * self-contained: no book, chapter, library or network reference is emitted.
 * Its shell reuses the exercise-bank star-map / single-question interaction
 * and CSS, with neutral question wording. Each document is its own closed
 * world: stars are questions, previews carry the document's own keywords, and
 * question actions speak to the same-origin parent through fixed messages.
 *
 * @module dsh-pdf-workbench/general-document-html
 */
import {
  documentHtml,
  escapeAttr,
  escapeHtml,
  katexStylesheet,
  renderMarkdownFragment,
} from './html-render.js'
import { BANK_CSS, BANK_SCRIPT } from './exercise-bank-assets.js'
import { galaxyPagesOf } from './exercise-catalog.js'
import { galaxyLayout } from './exercise-galaxy.js'

const MAX_MAP_KEYWORDS = 16

/**
 * Turn one answer's Markdown into the safe HTML fragment stored in the
 * document. Raw HTML in the Markdown is text, not markup (html: false in the
 * shared renderer); only this renderer's own markup reaches the final page.
 * @param {unknown} markdown - the answer source written by the model.
 * @returns {Promise<string>} a Markdown-rendered body fragment.
 */
export async function renderGeneralAnswerHtml(markdown) {
  const source = typeof markdown === 'string' ? markdown : ''
  const fragment = await renderMarkdownFragment(source, { exerciseLeads: false })
  return fragment.body
}

/** A two-digit label (01, 02, …). */
function pad2(value) {
  const number = Math.max(0, Math.trunc(Number(value) || 0))
  return number < 10 ? `0${number}` : String(number)
}

/** Plain, short prose from one question Markdown (never markup). */
function excerpt(value, limit = 140) {
  const text = String(value ?? '')
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/[#>*_`~$[\]()!-]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  const chars = Array.from(text)
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : chars.join('')
}

/**
 * The labels of every AI-map keyword that links to each question. Relations
 * and keyword nodes are deliberately not rendered as a second map: the star
 * map is one planet per question, and the document's own keywords live in the
 * question preview instead.
 * @param {object} document - the stored document.
 * @param {Array<{id: string}>} questions - normalized questions.
 * @returns {Map<string, string[]>} keyword labels per question id.
 */
function keywordLabelsFor(document, questions) {
  const questionIds = new Set(questions.map(question => question.id))
  const labels = new Map(questions.map(question => [question.id, []]))
  const raw = document.map !== null && typeof document.map === 'object' ? document.map : null
  if (raw === null) return labels
  const seen = new Set()
  let count = 0
  for (const keyword of Array.isArray(raw.keywords) ? raw.keywords : []) {
    if (count >= MAX_MAP_KEYWORDS) break
    if (keyword === null || typeof keyword !== 'object' || typeof keyword.id !== 'string' || seen.has(keyword.id)) continue
    const label = typeof keyword.label === 'string' ? keyword.label.trim() : ''
    if (label === '') continue
    const linked = []
    for (const id of Array.isArray(keyword.questions) ? keyword.questions : []) {
      if (questionIds.has(id) && !linked.includes(id)) linked.push(id)
    }
    if (linked.length === 0) continue
    seen.add(keyword.id)
    count += 1
    for (const id of linked) {
      const bucket = labels.get(id)
      if (bucket !== undefined) bucket.push(label)
    }
  }
  return labels
}

/** Build the inline style for a planet button from its layout. */
function planetStyle(ring) {
  return `--bank-x:${ring.x / 10};--bank-y:${ring.y / 6.8};--bank-planet-scale:${ring.scale}`
}

/**
 * The SVG sky for one galaxy page. Rings, stars and ticks are all decorative;
 * the accessible controls are the HTML planet buttons on top.
 * @param {object} layout - deterministic geometry from galaxyLayout().
 * @param {number} count - question count on this page.
 * @param {number} pageNumber - one-based galaxy page number.
 * @returns {string} SVG HTML.
 */
function skySvg(layout, count, pageNumber) {
  const stars = layout.stars.map(star =>
    `<circle class="bank-star${star.bright ? ' bank-star-bright' : ''}" cx="${star.x}" cy="${star.y}" r="${star.r}" opacity="${star.opacity}"/>`,
  ).join('')
  const maxIndex = layout.rings.length - 1
  const ellipses = layout.rings.map((ring, index) => {
    const t = maxIndex === 0 ? 1 : index / maxIndex
    const outer = index === maxIndex
    const width = outer ? 1.35 : 0.5 + 0.3 * t
    const opacity = outer ? 0.88 : 0.2 + 0.32 * t
    const cls = outer ? 'bank-ring bank-ring-outer' : 'bank-ring'
    return `<ellipse class="${cls}" cx="${layout.centerX}" cy="${layout.centerY}" rx="${ring.rx}" ry="${ring.ry}" transform="rotate(${ring.tiltDeg} ${layout.centerX} ${layout.centerY})" style="stroke-width:${width};opacity:${opacity}"/>`
  }).join('')
  const outer = layout.rings[maxIndex]
  const ticks = []
  const tilt = outer.tiltDeg * Math.PI / 180
  for (let i = 0; i < 36; i += 1) {
    const angle = (i / 36) * Math.PI * 2
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const innerX = layout.centerX + outer.rx * c * Math.cos(tilt) - outer.ry * s * Math.sin(tilt)
    const innerY = layout.centerY + outer.rx * c * Math.sin(tilt) + outer.ry * s * Math.cos(tilt)
    const outerX = layout.centerX + (outer.rx + (i % 3 === 0 ? 8 : 4)) * c * Math.cos(tilt) - (outer.ry + (i % 3 === 0 ? 8 : 4)) * s * Math.sin(tilt)
    const outerY = layout.centerY + (outer.rx + (i % 3 === 0 ? 8 : 4)) * c * Math.sin(tilt) + (outer.ry + (i % 3 === 0 ? 8 : 4)) * s * Math.cos(tilt)
    ticks.push(`<line class="bank-tick" x1="${innerX.toFixed(1)}" y1="${innerY.toFixed(1)}" x2="${outerX.toFixed(1)}" y2="${outerY.toFixed(1)}" opacity="${i % 3 === 0 ? .55 : .28}"/>`)
  }
  return `<svg class="bank-orbit-map" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="第 ${pageNumber} 个星系，${count} 个问题，${count} 条星环">`
    + `<g class="bank-starfield" aria-hidden="true">${stars}</g>`
    + `<line class="bank-axis" x1="44" y1="${layout.centerY}" x2="${layout.width - 44}" y2="${layout.centerY}"/>`
    + `<line class="bank-axis" x1="${layout.centerX}" y1="26" x2="${layout.centerX}" y2="${layout.height - 26}"/>`
    + `<circle class="bank-core-halo" cx="${layout.centerX}" cy="${layout.centerY}" r="56"/>`
    + `<g aria-hidden="true">${ellipses}</g>`
    + `<g aria-hidden="true">${ticks.join('')}</g>`
    + `<circle class="bank-core" cx="${layout.centerX}" cy="${layout.centerY}" r="13" style="stroke-width:1"/>`
    + `<circle class="bank-core-dot" cx="${layout.centerX}" cy="${layout.centerY}" r="3.2"/>`
    + '</svg>'
}

/** JSON safe to sit inside an inline HTML script element. */
function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')
}

const GENERAL_DOCUMENT_CSS = `
/* ── General question document: neutral wording over the bank shell ────── */
.pdfdesk-bank.gd-doc .bank-title {
  margin: clamp(24px, 5vh, 54px) 0 12px;
  white-space: normal; overflow-wrap: anywhere;
  font-size: clamp(34px, 4.4vw, 68px); line-height: 1.08; letter-spacing: -.04em;
}
.pdfdesk-bank.gd-doc .bank-kicker { margin-bottom: clamp(16px, 2.8vh, 28px); }
.pdfdesk-bank.gd-doc .bank-chapter { margin-bottom: clamp(24px, 4vh, 44px); font-size: clamp(14px, 1.35vw, 18px); letter-spacing: .03em; }
.gd-bounty-keywords { margin: 0 0 10px; color: var(--bk-ink-2); font: 500 12px/1.55 var(--bk-sans); overflow-wrap: anywhere; }
.gd-bounty-keywords:empty { display: none; }
.gd-empty-page { min-height: 100vh; display: flex; flex-direction: column; justify-content: center; gap: 12px; padding: clamp(24px, 8vw, 96px); color: var(--bk-ink); }
.gd-empty-page h1 { margin: 0; font: 650 clamp(28px, 4vw, 52px)/1.2 var(--bk-sans); letter-spacing: -.035em; overflow-wrap: anywhere; }
.gd-empty-kicker { margin: 0; color: var(--bk-accent); font: 700 12px/1.3 var(--bk-mono); letter-spacing: .14em; }
.gd-empty-copy { margin: 0; color: var(--bk-ink-2); font: 15px/1.7 var(--bk-serif); }
.gd-feedback { margin: 16px 0 0; padding: 8px 16px; border: 1px dashed var(--note-border-strong); border-radius: 10px; }
.gd-feedback > summary { cursor: pointer; color: var(--note-text-sub); font-size: 12px; }
.gd-feedback-label { display: block; margin: 8px 0 4px; color: var(--note-text-sub); font-size: 12px; }
.gd-feedback-input { display: block; width: 100%; resize: vertical; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--note-border-strong); border-radius: 6px; background: var(--note-bg); color: var(--note-text); font: inherit; font-size: 13px; line-height: 1.5; }
.gd-feedback-input:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.gd-feedback-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.gd-feedback-send { padding: 4px 12px; border: 1px solid var(--note-link); border-radius: 6px; background: var(--note-link); color: var(--note-bg); font: inherit; font-size: 12px; cursor: pointer; }
.gd-feedback-send:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }
.gd-feedback-status { color: var(--note-text-sub); font-size: 12px; }
.gd-actions { margin: 28px 0 0; padding-top: 20px; border-top: 1px solid var(--bk-line); }
.gd-actions-label { margin: 0 0 10px; color: var(--bk-muted); font: 600 12px/1.3 var(--bk-sans); letter-spacing: .05em; }
.gd-action-row { display: flex; flex-wrap: wrap; gap: 8px; }
.gd-actions .bank-btn { margin-top: 0; }
.gd-action-form { margin: 12px 0 0; padding: 14px 16px; border: 1px solid var(--bk-line); border-radius: 10px; background: var(--bk-soft); }
.gd-action-form[hidden] { display: none !important; }
.gd-action-label { display: block; margin: 0 0 6px; color: var(--bk-ink-2); font: 600 12px/1.5 var(--bk-sans); }
.gd-action-input { display: block; width: 100%; min-height: 76px; box-sizing: border-box; resize: vertical; padding: 8px 10px; border: 1px solid var(--bk-line-strong); border-radius: 8px; background: var(--bk-bg); color: var(--bk-ink); font: 14px/1.55 var(--bk-sans); }
.gd-action-input:focus-visible { outline: 2px solid var(--bk-accent); outline-offset: 1px; }
.gd-action-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.gd-action-question { margin: 0 0 10px; color: var(--bk-ink); font: 14px/1.6 var(--bk-sans); }
.gd-action-status { min-height: 1.3em; margin: 8px 0 0; color: var(--bk-ink-2); font: 12px/1.5 var(--bk-sans); }
/* The question reader has two independently scrolling panes. Keep both bars
   quiet like the reader stage: an invisible track, a slim rounded thumb that
   only shows while that pane is scrolling (or while the directory is hovered).
   The root bar needs its own colours because --bk-* lives on <body>. */
html:has(body.gd-body) { --gd-scroll-thumb: rgba(24, 57, 91, .34); scrollbar-width: thin; scrollbar-color: transparent transparent; }
html[data-theme="dark"]:has(body.gd-body) { --gd-scroll-thumb: rgba(211, 255, 99, .34); }
html:has(body.gd-body)::-webkit-scrollbar { width: 10px; height: 10px; }
html:has(body.gd-body)::-webkit-scrollbar-track { background: transparent; }
html:has(body.gd-body)::-webkit-scrollbar-thumb { background: transparent; border: 3px solid transparent; border-radius: 8px; background-clip: content-box; }
html.gd-page-scrolling { scrollbar-color: var(--gd-scroll-thumb) transparent; }
html.gd-page-scrolling::-webkit-scrollbar-thumb { background: var(--gd-scroll-thumb); background-clip: content-box; }
.gd-doc .bank-toc { scrollbar-width: thin; scrollbar-color: transparent transparent; }
.gd-doc .bank-toc:hover, .gd-doc .bank-toc.gd-toc-scrolling { scrollbar-color: var(--bk-line-strong) transparent; }
.gd-doc .bank-toc::-webkit-scrollbar { width: 10px; height: 10px; }
.gd-doc .bank-toc::-webkit-scrollbar-track { background: transparent; }
.gd-doc .bank-toc::-webkit-scrollbar-thumb { background: transparent; border: 3px solid transparent; border-radius: 8px; background-clip: content-box; }
.gd-doc .bank-toc:hover::-webkit-scrollbar-thumb, .gd-doc .bank-toc.gd-toc-scrolling::-webkit-scrollbar-thumb { background: var(--bk-line-strong); background-clip: content-box; }
@media print {
  .gd-feedback, .gd-actions { display: none !important; }
  /* General questions have no tab strip: "打印本页" shows the whole question,
     including its answer, just like print-all does. */
  .pdfdesk-bank.gd-doc[data-print="current"] .bank-question[data-bank-print-current="true"] .bank-panel[data-bank-panel="answer"] { display: block !important; }
}
`

const GENERAL_DOCUMENT_SCRIPT = String.raw`(function () {
  var root = document.querySelector('[data-bank-root]');
  var dataNode = document.getElementById('bank-data');
  if (root === null || dataNode === null) return;
  var data;
  try { data = JSON.parse(dataNode.textContent || '{}'); } catch (error) { return; }
  var questions = Array.isArray(data.questions) ? data.questions : [];
  var documentId = typeof data.documentId === 'string' ? data.documentId : '';
  var pageOrigin = window.location.origin;
  var pending = null;

  function hostWindow() { return window.parent !== window ? window.parent : null; }
  function questionAt(index) { return Number.isInteger(index) && index >= 0 && index < questions.length ? questions[index] : null; }
  function questionIndexById(id) {
    for (var i = 0; i < questions.length; i += 1) {
      if (String(questions[i].id) === String(id)) return i;
    }
    return -1;
  }
  function articleAt(index) { return root.querySelector('[data-bank-question="' + index + '"]'); }
  function setStatus(article, text) {
    var node = article === null ? null : article.querySelector('[data-gd-action-status]');
    if (node !== null) node.textContent = text || '';
  }
  function hideForms(article) {
    if (article === null) return;
    var forms = article.querySelectorAll('[data-gd-action-form]');
    for (var i = 0; i < forms.length; i += 1) forms[i].hidden = true;
  }
  function setControlsDisabled(article, disabled) {
    if (article === null) return;
    var nodes = article.querySelectorAll('[data-gd-actions] button, [data-gd-actions] textarea');
    for (var i = 0; i < nodes.length; i += 1) nodes[i].disabled = disabled === true;
  }
  function openForm(article, kind, question) {
    hideForms(article);
    setStatus(article, '');
    var forms = article.querySelectorAll('[data-gd-action-form]');
    var opened = null;
    for (var i = 0; i < forms.length; i += 1) {
      if (forms[i].getAttribute('data-gd-action-form') === kind) {
        forms[i].hidden = false;
        opened = forms[i];
      }
    }
    if (opened === null) return;
    var input = opened.querySelector('[data-gd-action-input]');
    if (input !== null) {
      input.value = kind === 'edit' ? String(question.prompt || '') : '';
      try { input.focus(); } catch (error) {}
      return;
    }
    var submit = opened.querySelector('[data-gd-action-submit]');
    if (submit !== null) { try { submit.focus(); } catch (error) {} }
  }

  /* Keep the bank shell's star map and single-question view, but expose the
     document's own question ids through #gd-q-<id> deep links. */
  function openFromHash() {
    var hash = window.location.hash || '';
    if (hash.indexOf('#gd-q-') !== 0) return false;
    var id = hash.slice(6);
    try { id = decodeURIComponent(id); } catch (error) { return false; }
    var index = questionIndexById(id);
    if (index < 0) return false;
    var shortcut = root.querySelector('[data-bank-shortcut="' + index + '"]');
    if (shortcut === null) return false;
    shortcut.click();
    return true;
  }
  window.addEventListener('hashchange', openFromHash);

  /* Mirror the host theme into the standalone document (both scopes are
     same-origin); a missing parent simply leaves the light default. */
  function syncTheme() {
    var host = hostWindow();
    if (host === null) return;
    try {
      var body = host.document.body;
      if (body === null) return;
      document.documentElement.setAttribute('data-theme', body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light');
    } catch (error) {}
  }
  syncTheme();
  try {
    var themeBody = hostWindow() === null ? null : hostWindow().document.body;
    if (themeBody !== null && typeof window.MutationObserver === 'function') {
      new window.MutationObserver(syncTheme).observe(themeBody, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
    }
  } catch (error) {}

  /* Existing feedback protocol: send one quoted-message update to the parent. */
  var feedbackButtons = document.querySelectorAll('[data-gd-feedback-send]');
  for (var feedbackIndex = 0; feedbackIndex < feedbackButtons.length; feedbackIndex += 1) {
    feedbackButtons[feedbackIndex].addEventListener('click', function (event) {
      var button = event.currentTarget;
      var section = button.closest('.gd-feedback');
      var input = section === null ? null : section.querySelector('[data-gd-feedback-input]');
      var status = section === null ? null : section.querySelector('[data-gd-feedback-status]');
      var text = input === null ? '' : input.value.trim();
      if (text === '') {
        if (status !== null) status.textContent = '先写一点反馈再发送。';
        return;
      }
      if (window.parent === window) {
        if (status !== null) status.textContent = '请在通用会话的文档页签里打开后再发送消息。';
        return;
      }
      window.parent.postMessage({
        type: 'pdfdesk:general-question-feedback',
        documentId: button.getAttribute('data-gd-document-id') || '',
        documentTitle: button.getAttribute('data-gd-document-title') || '',
        questionId: button.getAttribute('data-gd-question-id') || '',
        questionNumber: Number(button.getAttribute('data-gd-question-number') || '1'),
        text: text
      }, window.location.origin);
      if (status !== null) status.textContent = '已发送，回到聊天查看更新。';
      if (input !== null) input.value = '';
    });
  }

  root.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var exportButton = target.closest('button[data-gd-export-pdf]');
    if (exportButton !== null) {
      if (hostWindow() === null) {
        exportButton.textContent = '请在通用会话中打开';
        window.setTimeout(function () { exportButton.textContent = '导出 PDF'; }, 2000);
        return;
      }
      if (exportButton.disabled === true) return;
      exportButton.disabled = true;
      exportButton.textContent = '正在生成 PDF…';
      hostWindow().postMessage({ type: 'pdfdesk:general-export-pdf', documentId: documentId }, pageOrigin);
      return;
    }
    var article = target.closest('[data-bank-question]');
    if (article === null) return;
    if (target.closest('[data-gd-action-cancel]') !== null) {
      hideForms(article);
      setStatus(article, '');
      return;
    }
    var opener = target.closest('[data-gd-action]');
    if (opener !== null) {
      if (hostWindow() === null) {
        setStatus(article, '请在通用会话的文档页签里使用。');
        return;
      }
      if (pending !== null) return;
      var openIndex = Number(article.getAttribute('data-bank-question'));
      var openQuestion = questionAt(openIndex);
      var openKind = opener.getAttribute('data-gd-action');
      if (openQuestion === null || (openKind !== 'reanswer' && openKind !== 'edit' && openKind !== 'supplement' && openKind !== 'remove')) return;
      openForm(article, openKind, openQuestion);
      return;
    }
    var submit = target.closest('[data-gd-action-submit]');
    if (submit === null) return;
    if (hostWindow() === null) {
      setStatus(article, '请在通用会话的文档页签里使用。');
      return;
    }
    if (pending !== null) return;
    var kind = submit.getAttribute('data-gd-action-submit');
    var index = Number(article.getAttribute('data-bank-question'));
    var question = questionAt(index);
    if (question === null || (kind !== 'reanswer' && kind !== 'edit' && kind !== 'supplement' && kind !== 'remove')) return;
    var form = submit.closest('[data-gd-action-form]');
    var input = form === null ? null : form.querySelector('[data-gd-action-input]');
    var text = input === null ? '' : String(input.value || '').trim();
    var payload = {
      type: 'pdfdesk:general-question-action',
      documentId: documentId,
      questionId: question.id,
      action: kind
    };
    if (kind === 'edit') {
      if (text === '') { setStatus(article, '请填写修改后的完整问题。'); return; }
      payload.prompt = text;
      payload.note = '';
    } else if (kind === 'supplement') {
      if (text === '') { setStatus(article, '请填写补充要求。'); return; }
      payload.prompt = String(question.prompt || '');
      payload.note = text;
    } else if (kind === 'reanswer') {
      payload.prompt = String(question.prompt || '');
      payload.note = text;
    }
    pending = { questionId: String(question.id), action: kind, index: index };
    setControlsDisabled(article, true);
    setStatus(article, kind === 'remove' ? '正在移除本题…' : '已发送，正在等待新的回答…');
    hostWindow().postMessage(payload, pageOrigin);
  });

  window.addEventListener('message', function (event) {
    if (event.origin !== pageOrigin) return;
    var message = event.data;
    if (message === null || typeof message !== 'object') return;
    if (message.type === 'pdfdesk:general-export-pdf-result') {
      if (message.documentId !== documentId) return;
      var exportButton = root.querySelector('button[data-gd-export-pdf]');
      if (exportButton !== null) {
        exportButton.disabled = false;
        exportButton.textContent = '导出 PDF';
        exportButton.setAttribute('title', message.ok === true ? '已开始下载 PDF' : '导出失败，请查看文档上方提示');
        window.setTimeout(function () {
          exportButton.setAttribute('title', '导出整份问题集为带文本层的 PDF（使用本机 Edge/Chrome）');
        }, 3000);
      }
      return;
    }
    if (message.type !== 'pdfdesk:general-question-action-result') return;
    if (message.documentId !== documentId) return;
    if (pending === null || String(message.questionId) !== pending.questionId || message.action !== pending.action) return;
    var article = articleAt(pending.index);
    var ok = message.ok === true;
    var action = pending.action;
    pending = null;
    if (article === null) return;
    setControlsDisabled(article, false);
    if (ok) {
      hideForms(article);
      setStatus(article, action === 'remove' ? '已移除本题。' : '');
    } else {
      setStatus(article, '操作未完成，请查看文档上方提示后重试。');
    }
  });

  /* Same quiet-scrollbar cue as the reading stage: no timer until the pane
     really scrolls, then drop the visible thumb about half a second later. */
  var pageScrollTimer = 0;
  window.addEventListener('scroll', function () {
    document.documentElement.classList.add('gd-page-scrolling');
    if (pageScrollTimer !== 0) window.clearTimeout(pageScrollTimer);
    pageScrollTimer = window.setTimeout(function () {
      document.documentElement.classList.remove('gd-page-scrolling');
      pageScrollTimer = 0;
    }, 520);
  }, { passive: true });
  var tocScroll = root.querySelector('.bank-toc');
  if (tocScroll !== null) {
    var tocScrollTimer = 0;
    tocScroll.addEventListener('scroll', function () {
      tocScroll.classList.add('gd-toc-scrolling');
      if (tocScrollTimer !== 0) window.clearTimeout(tocScrollTimer);
      tocScrollTimer = window.setTimeout(function () {
        tocScroll.classList.remove('gd-toc-scrolling');
        tocScrollTimer = 0;
      }, 520);
    }, { passive: true });
  }

  openFromHash();
})()`

/**
 * Render one stored document as a complete, neutral HTML page.
 * @param {object} document - a document from `GeneralDocumentsStore`.
 * @param {{ inlineFonts?: boolean }} [options] - pass `inlineFonts: false` to
 *   keep KaTeX fonts external to the page (tests); default bundles them.
 * @returns {Promise<string>} a self-contained HTML document.
 */
export async function renderGeneralDocumentHtml(document, options = {}) {
  const value = document !== null && typeof document === 'object' ? document : {}
  const title = typeof value.title === 'string' && value.title.trim() !== '' ? value.title.trim() : '未命名文档'
  const questions = (Array.isArray(value.questions) ? value.questions : [])
    .filter(question => question !== null && typeof question === 'object' && typeof question.id === 'string' && question.id !== '')
  const keywordLabels = keywordLabelsFor(value, questions)
  const promptHtml = []
  const rows = []
  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index]
    const prompt = typeof question.prompt === 'string' ? question.prompt : ''
    const fragment = await renderMarkdownFragment(prompt, { exerciseLeads: false })
    promptHtml.push(fragment.body)
    const answerHtml = typeof question.answerHtml === 'string' ? question.answerHtml : ''
    const solved = answerHtml.trim() !== ''
    const labels = keywordLabels.get(question.id) ?? []
    rows.push({
      id: question.id,
      index,
      prompt,
      answerHtml,
      solved,
      tocTitle: excerpt(prompt, 36) || `问题 ${index + 1}`,
      summary: excerpt(prompt, 160) || '（题干为空）',
      keywordLine: labels.length === 0 ? '' : `关键词：${labels.join(' · ')}`,
    })
  }
  const solvedTotal = rows.filter(question => question.solved).length
  const pages = galaxyPagesOf(rows.length)
  const pageOfQuestion = new Map()
  pages.forEach(page => page.indexes.forEach(index => pageOfQuestion.set(index, page.pageIndex)))
  const seed = `general|${typeof value.id === 'string' && value.id !== '' ? value.id : title}`

  if (rows.length === 0) {
    const emptyBody = '<main class="gd-empty-page">'
      + '<p class="gd-empty-kicker">QUESTION SET</p>'
      + `<h1>${escapeHtml(title)}</h1>`
      + '<p class="gd-empty-copy">这份文档还没有问题。</p>'
      + '</main>'
    return documentHtml(title, emptyBody, '', {
      extraCss: BANK_CSS + '\n' + GENERAL_DOCUMENT_CSS,
      extraScript: GENERAL_DOCUMENT_SCRIPT,
      articleClass: 'pdfdesk-bank gd-doc',
      articleAttributes: 'data-bank-root data-view="home" data-galaxy-page="0" data-print="" data-print-tab="statement"',
      bodyClass: 'pdfdesk-bank-body gd-body',
    })
  }

  /* ---------------------------------------------------------------- home -- */
  const firstPage = pages[0]
  const shortcutPages = pages.map(page => {
    const buttons = page.indexes.map(index =>
      `<button type="button" class="bank-shortcut" data-bank-shortcut="${index}" aria-label="直接进入第 ${index + 1} 题" title="直接进入第 ${index + 1} 题">*</button>`,
    ).join('')
    return `<div class="bank-shortcuts" data-bank-shortcuts-page="${page.pageIndex}"${page.pageIndex === 0 ? '' : ' hidden'}>${buttons}</div>`
  }).join('')
  const galaxiesHtml = pages.map(page => {
    const pageSeed = page.pageIndex === 0 ? seed : `${seed}|p${page.pageIndex + 1}`
    const layout = galaxyLayout(pageSeed, page.indexes.length)
    const planets = page.indexes.map((index, localIndex) => {
      const question = rows[index]
      const ring = layout.rings[localIndex]
      const aria = `第 ${index + 1} 题，${question.tocTitle}，${question.solved ? '已解答' : '未解答'}`
      return `<button type="button" class="bank-planet" data-bank-planet="${index}" data-solved="${question.solved}" aria-pressed="false" aria-label="${escapeAttr(aria)}" style="${planetStyle(ring)}"><span aria-hidden="true"></span></button>`
    }).join('')
    return `<section class="bank-galaxy" data-bank-galaxy="${page.pageIndex}" aria-label="第 ${page.pageIndex + 1} 个星系"${page.pageIndex === 0 ? '' : ' hidden'}>`
      + `<div class="bank-orbit">${skySvg(layout, page.indexes.length, page.pageIndex + 1)}${planets}</div>`
      + `<div class="bank-galaxy-foot"><span>STAR MAP / ${pad2(page.pageIndex + 1)}</span><span>${pad2(page.indexes.length)} 题 · 一题一星</span></div>`
      + '</section>'
  }).join('')
  const galaxyNav = pages.length > 1
    ? '<div class="bank-galaxy-nav" role="group" aria-label="切换星系">'
      + '<button type="button" class="bank-galaxy-btn" data-bank-galaxy-prev aria-label="上一个星系" title="上一个星系" disabled>←</button>'
      + `<span class="bank-galaxy-count" data-bank-galaxy-count aria-live="polite">01 / ${pad2(pages.length)}</span>`
      + '<button type="button" class="bank-galaxy-btn" data-bank-galaxy-next aria-label="下一个星系" title="下一个星系">→</button>'
      + '</div>'
    : ''
  const homeHtml = '<section class="bank-home" aria-label="问题星图">'
    + `<header class="bank-home-top"><div class="bank-crumb"><b>${escapeHtml(title)}</b></div><div class="bank-edition"><span class="bank-edition-accent">QUESTION SET</span><span class="bank-edition-sep">·</span><span>PAGE / <span data-bank-edition-page>01</span></span></div></header>`
    + '<div class="bank-home-body">'
    + '<div class="bank-intro">'
    + '<div class="bank-kicker"><span class="bank-kicker-rule" aria-hidden="true"></span><span>QUESTION SET</span><span class="bank-kicker-sep" aria-hidden="true">/</span><span>' + pad2(rows.length) + ' 个问题</span></div>'
    + shortcutPages
    + `<h1 class="bank-title">${escapeHtml(title)}</h1>`
    + '<p class="bank-chapter"><span>点击星球预览题目，进入后可查看完整解答</span></p>'
    + '<div class="bank-stats" aria-label="题目统计">'
    + `<div class="bank-stat"><strong>${pad2(rows.length)}</strong><span>问题数</span></div>`
    + `<div class="bank-stat"><strong>${pad2(solvedTotal)}</strong><span>已解答数</span></div>`
    + '</div>'
    + '</div>'
    + '<div class="bank-sky">'
    + `<div class="bank-counter" aria-hidden="true"><strong data-bank-counter>${pad2(firstPage.indexes.length)}</strong><span>问题<em>本页</em></span></div>`
    + galaxiesHtml
    + '</div></div>'
    + `<footer class="bank-home-foot"><div class="bank-foot-note"><b>QUESTION SET</b> · 共 ${pad2(rows.length)} 题</div><div class="bank-foot-end"><span class="bank-foot-hint">点击星球预览题目 · 点 <b>*</b> 直达题目 <i aria-hidden="true">→</i></span>${galaxyNav}</div></footer>`
    + '</section>'

  /* -------------------------------------------------------------- preview -- */
  const bountyHtml = '<aside class="bank-bounty" data-bank-bounty hidden data-bank-pinned="false" role="dialog" aria-label="题目预览">'
    + '<div class="bank-bounty-top"><span>题目预览 / PREVIEW</span><span class="bank-bounty-rule" aria-hidden="true"></span><span class="bank-bounty-no" data-bank-bounty-number>01</span></div>'
    + '<h2 class="bank-bounty-title" data-bank-bounty-title></h2>'
    + '<p class="bank-bounty-summary" data-bank-bounty-summary></p>'
    + '<p class="gd-bounty-keywords" data-bank-bounty-tags></p>'
    + '<p class="bank-bounty-status" data-bank-bounty-status></p>'
    + '<button type="button" class="bank-cta" data-bank-investigate>进入本题 <span aria-hidden="true">→</span></button>'
    + '<p class="bank-bounty-hint">点击星球查看题目预览</p>'
    + '</aside>'
    + '<div class="bank-arrival" data-bank-arrival hidden aria-hidden="true"><div class="bank-arrival-streaks"></div><div class="bank-arrival-planet" data-bank-arrival-planet></div><div class="bank-arrival-label">APPROACHING</div></div>'

  /* ---------------------------------------------------------------- reader -- */
  const tocHtml = '<nav class="bank-toc-list" aria-label="题目目录">' + rows.map(question =>
    `<button type="button" class="bank-toc-item" data-bank-jump="${question.index}" aria-current="false">`
    + `<span class="bank-toc-no">${pad2(question.index + 1)}</span>`
    + `<span class="bank-toc-title" title="${escapeAttr(question.tocTitle)}">${escapeHtml(question.tocTitle)}</span>`
    + `<span class="bank-toc-dot" data-solved="${question.solved}" aria-hidden="true"></span>`
    + `<span class="bank-sr">${question.solved ? '已解答' : '未解答'}</span>`
    + '</button>',
  ).join('') + '</nav>'
  const toolbarHtml = '<header class="bank-qtoolbar">'
    + '<div class="bank-qtools-left"><button type="button" class="bank-backbtn" data-bank-home title="返回星图"><span aria-hidden="true">←</span><span>返回星图</span></button><button type="button" class="bank-toc-toggle" data-bank-toc-open aria-controls="gd-toc" aria-expanded="false">目录</button></div>'
    + '<div class="bank-progress" aria-live="polite"><span class="bank-progress-label">题目进度</span><span>第</span><strong data-bank-progress>01</strong><span aria-hidden="true">/</span><span class="bank-progress-total" data-bank-progress-total>' + pad2(rows.length) + '</span><span>题</span><span class="bank-progress-track" aria-hidden="true"><i data-bank-progress-bar></i></span></div>'
    + '<div class="bank-qtools-right"><div class="bank-stepnav" role="group" aria-label="切换题目"><button type="button" data-bank-prev disabled>← 上一题</button><button type="button" data-bank-next' + (rows.length <= 1 ? ' disabled' : '') + '>下一题 →</button></div>'
    + '<div class="bank-printbtns" role="group" aria-label="打印与导出"><button type="button" data-bank-print-all>打印全部</button><button type="button" data-bank-print-current>打印本页</button><button type="button" data-gd-export-pdf title="导出整份问题集为带文本层的 PDF（使用本机 Edge/Chrome）">导出 PDF</button></div></div>'
    + '</header>'

  const questionsHtml = rows.map((question, index) => {
    const answerBody = question.answerHtml.trim() === '' ? '<p>这道题还没有解答。</p>' : question.answerHtml
    return `<article class="bank-question" id="gd-q-${escapeAttr(question.id)}" data-bank-question="${index}" data-solved="${question.solved}" hidden tabindex="-1" aria-labelledby="gd-qtitle-${index}">`
      + '<header class="bank-qhead">'
      + `<div class="bank-qno" aria-hidden="true"><span>Q</span><strong>${pad2(index + 1)}</strong></div>`
      + '<div class="bank-qheading">'
      + `<p class="bank-qkicker">${escapeHtml(title)} · 第 ${index + 1} 题</p>`
      + `<h2 class="bank-qtitle" id="gd-qtitle-${index}" data-bank-qtitle tabindex="-1">问题 ${index + 1}</h2>`
      + '</div></header>'
      + `<section class="bank-statement" aria-label="题干"><div class="bank-sectionlabel"><span>题干</span><i>PROBLEM</i></div><div class="bank-prose bank-statement-prose">${promptHtml[index] || '<p>（题干为空）</p>'}</div></section>`
      + '<div class="bank-actbar">'
      + '<button type="button" class="bank-cta bank-reveal" data-bank-reveal aria-expanded="false">显示解答</button>'
      + '</div>'
      + `<section class="bank-panel bank-panel-answer" id="gd-panel-${index}-answer" data-bank-panel="answer" data-bank-existing="${question.solved}" aria-label="完整解答" hidden>`
      + '<div class="bank-panel-head"><h3>完整解答</h3><span>SOLUTION</span></div>'
      + `<div class="bank-prose bank-proof-prose">${answerBody}</div>`
      + '</section>'
      + '<details class="gd-feedback"><summary>发送消息</summary>'
      + `<label class="gd-feedback-label" for="gd-feedback-${escapeAttr(question.id)}">对这个问题发送消息</label>`
      + `<textarea id="gd-feedback-${escapeAttr(question.id)}" class="gd-feedback-input" data-gd-feedback-input rows="2" maxlength="4000" placeholder="不满意哪里，或还有什么要求？"></textarea>`
      + `<div class="gd-feedback-actions"><button type="button" class="gd-feedback-send" data-gd-feedback-send data-gd-document-id="${escapeAttr(value.id || '')}" data-gd-document-title="${escapeAttr(title)}" data-gd-question-id="${escapeAttr(question.id)}" data-gd-question-number="${index + 1}">发送消息</button>`
      + '<span class="gd-feedback-status" data-gd-feedback-status role="status"></span></div></details>'
      + '<div class="gd-actions" data-gd-actions>'
      + '<p class="gd-actions-label">本题操作</p>'
      + '<div class="gd-action-row">'
      + '<button type="button" class="bank-btn gd-action-btn" data-gd-action="reanswer">重新回答</button>'
      + '<button type="button" class="bank-btn gd-action-btn" data-gd-action="edit">修改问题</button>'
      + '<button type="button" class="bank-btn gd-action-btn" data-gd-action="supplement">补充要求</button>'
      + '<button type="button" class="bank-btn gd-action-btn" data-gd-action="remove">移除本题</button>'
      + '</div>'
      + `<div class="gd-action-form" data-gd-action-form="reanswer" hidden><label class="gd-action-label" for="gd-reanswer-${index}">不满意之处（可以留空）</label><textarea class="gd-action-input" id="gd-reanswer-${index}" data-gd-action-input rows="2" maxlength="12000" placeholder="不满意之处（可以留空）"></textarea><div class="gd-action-buttons"><button type="button" class="bank-btn bank-btn-solid" data-gd-action-submit="reanswer">重新回答</button><button type="button" class="bank-btn" data-gd-action-cancel>取消</button></div></div>`
      + `<div class="gd-action-form" data-gd-action-form="edit" hidden><label class="gd-action-label" for="gd-edit-${index}">修改后的完整问题</label><textarea class="gd-action-input" id="gd-edit-${index}" data-gd-action-input rows="4" maxlength="12000" placeholder="修改后的完整问题"></textarea><div class="gd-action-buttons"><button type="button" class="bank-btn bank-btn-solid" data-gd-action-submit="edit">修改问题后重答</button><button type="button" class="bank-btn" data-gd-action-cancel>取消</button></div></div>`
      + `<div class="gd-action-form" data-gd-action-form="supplement" hidden><label class="gd-action-label" for="gd-supplement-${index}">对回答的补充要求</label><textarea class="gd-action-input" id="gd-supplement-${index}" data-gd-action-input rows="2" maxlength="12000" placeholder="对回答的补充要求"></textarea><div class="gd-action-buttons"><button type="button" class="bank-btn bank-btn-solid" data-gd-action-submit="supplement">补充要求后重答</button><button type="button" class="bank-btn" data-gd-action-cancel>取消</button></div></div>`
      + '<div class="gd-action-form" data-gd-action-form="remove" hidden><p class="gd-action-question">移除本题？只从这份文档移除，聊天记录保留。</p><div class="gd-action-buttons"><button type="button" class="bank-btn bank-btn-solid" data-gd-action-submit="remove">确认移除</button><button type="button" class="bank-btn" data-gd-action-cancel>取消</button></div></div>'
      + '<p class="gd-action-status" data-gd-action-status role="status"></p>'
      + '</div>'
      + '</article>'
  }).join('')

  const readerHtml = '<div class="bank-reader" data-bank-reader data-toc-open="false">'
    + '<button type="button" class="bank-toc-scrim" data-bank-toc-close aria-label="关闭题目目录" tabindex="-1"></button>'
    + '<aside class="bank-toc" id="gd-toc" aria-label="题目目录">'
    + '<div class="bank-toc-head"><div><span class="bank-toc-kicker">CONTENTS</span><h2>题目目录</h2></div><button type="button" class="bank-toc-close" data-bank-toc-close aria-label="关闭题目目录">×</button></div>'
    + `<p class="bank-toc-mention">${escapeHtml(title)} · 共 ${rows.length} 题</p>`
    + tocHtml
    + `<div class="bank-toc-foot"><span data-bank-toc-progress>01</span> / ${pad2(rows.length)}</div>`
    + '</aside>'
    + '<main class="bank-main">' + toolbarHtml
    + `<div class="bank-question-viewport" data-bank-question-viewport>${questionsHtml}</div>`
    + '</main></div>'

  const bankData = {
    documentId: typeof value.id === 'string' ? value.id : '',
    groupLabel: '',
    pageStem: '',
    questions: rows.map(question => ({
      id: question.id,
      index: question.index,
      page: pageOfQuestion.get(question.index) ?? 0,
      address: question.id,
      number: pad2(question.index + 1),
      title: `问题 ${question.index + 1}`,
      stars: '',
      summary: question.summary,
      tags: question.keywordLine,
      statusItems: [{ label: question.solved ? '已解答' : '未解答', on: question.solved }],
      solved: question.solved,
      same: false,
      steps: false,
      auto: false,
      actText: '',
      prompt: question.prompt,
    })),
    pages: pages.map(page => ({ index: page.pageIndex, start: page.start, end: page.end, count: page.indexes.length })),
  }
  const dataScript = `<script type="application/json" id="bank-data">${jsonForScript(bankData)}</script>`
  const body = homeHtml + bountyHtml + readerHtml + dataScript
  const mathCss = body.includes('class="katex') ? await katexStylesheet(body, options.inlineFonts !== false) : ''
  const printAll = options.print === 'all'
  return documentHtml(title, body, mathCss, {
    extraCss: BANK_CSS + '\n' + GENERAL_DOCUMENT_CSS,
    extraScript: printAll ? '' : BANK_SCRIPT + '\n' + GENERAL_DOCUMENT_SCRIPT,
    articleClass: 'pdfdesk-bank gd-doc',
    articleAttributes: printAll
      ? 'data-bank-root data-view="home" data-galaxy-page="0" data-print="all" data-print-tab="all"'
      : 'data-bank-root data-view="home" data-galaxy-page="0" data-print="" data-print-tab="statement"',
    bodyClass: 'pdfdesk-bank-body gd-body',
  })
}

/**
 * The same question document as a static print-only page for browser PDF
 * export. No reader script runs, so the root stays in `data-print="all"` and
 * Chromium's print stylesheet emits every question with its full answer.
 * @param {object} document - a document from `GeneralDocumentsStore`.
 * @returns {Promise<string>} a self-contained HTML page.
 */
export async function renderGeneralDocumentPrintHtml(document) {
  return renderGeneralDocumentHtml(document, { print: 'all' })
}
