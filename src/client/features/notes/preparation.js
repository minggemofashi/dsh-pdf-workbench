/**
 * Note-tab preparation view for a chapter with no saved cards yet.
 *
 * It explains the normal flow and reuses the chat pane's one shared-prefix
 * hook (`useChatPrefix` → the same `createChatPrefix` callback and Host
 * `chapter-prefix` route). Nothing here starts a note model run or creates a
 * second prefix/OCR path.
 */
import { h } from '../../shared/react.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { chatPrefixAction, chatPrefixPhase, useChatPrefix } from '../chat/prefix.js'

/**
 * @param {{ bookId: string, code: string, onCreatePrefix?: Function }} props - chapter and the existing chat prefix verb.
 * @returns {object} the shared-prefix state used by the view.
 */
export function useNotePreparation(props) {
  return useChatPrefix({
    bookId: props.bookId,
    code: props.code,
    onCreatePrefix: props.onCreatePrefix,
  })
}

/**
 * The note-styled preparation sheet. The caller hides it once prefix/OCR is
 * ready, returning to the existing note skeleton and its own generate action.
 * @param {{ prefix: object }} props - {@link useNotePreparation} result.
 * @returns {import('react').ReactElement} the guide.
 */
export function NotePreparation(props) {
  const prefix = props.prefix
  const action = chatPrefixAction({
    phase: chatPrefixPhase(prefix.status),
    building: prefix.building,
    failure: prefix.failure,
    hasSession: false,
  })
  const busy = action === 'building' || action === 'loading'
  const canBuild = action === 'prefix' || action === 'retry'
  const label = action === 'building'
    ? format('chatPrefixBuilding')
    : action === 'retry'
      ? format('chatPrefixRetry')
      : format('chatPrefixCreate')
  const start = () => {
    if (!canBuild) return
    void prefix.create('prefix', 'qa')
  }
  return h('div', { className: 'md-note-prep', 'data-note-prep': action },
    h('div', { className: 'md-note-prep-sheet' },
      h('p', { className: 'md-note-prep-eyebrow' }, '笔记准备'),
      h('h2', { className: 'md-note-prep-title' }, '准备生成本章笔记'),
      h('p', { className: 'md-note-prep-lead' }, '本章还没有可生成的笔记。先把共用的前置内容准备好，再让模型按原文生成笔记。'),
      h('section', { className: 'md-note-prep-flowbox' },
        h('p', { className: 'md-note-prep-flow-label' }, '一般流程'),
        h('p', { className: 'md-note-prep-flow' }, '打开 PDF → 聊天 → 建立前缀与 OCR → 生成笔记 → 提取原文为卡片。')),
      h('p', { className: 'md-note-prep-body' }, '前缀与 OCR 每章只需建立一次。这里的按钮和聊天页的「建立前缀与 OCR」调用同一套流程，两边生成的结果完全互用。'),
      h('p', { className: 'md-note-prep-state' }, action === 'prefix'
        ? '当前还没有可共用的前缀与 OCR。先建立，再回到笔记页生成内容。'
        : action === 'loading'
          ? '正在读取本章的前缀与 OCR 状态…'
          : action === 'building'
            ? '正在建立前缀与 OCR，完成后本页会自动继续；也可以先去聊天页使用同一份结果。'
            : '前缀与 OCR 已建立，可以继续生成笔记。'),
      prefix.failure === null || prefix.failure === undefined
        ? null
        : h('p', { className: 'md-note-prep-error', role: 'alert' }, format('chatPrefixFailed', { message: String(prefix.failure.message ?? '') })),
      h('div', { className: 'md-note-prep-actions' },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-note-prep-start',
          disabled: !canBuild || busy,
          'aria-busy': busy ? 'true' : undefined,
          onClick: start,
        }, label),
        action === 'retry'
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-prep-reload',
            onClick: () => { void prefix.reload() },
          }, '重新读取')
          : null,
        h('p', { className: 'md-note-prep-shared' }, '建立一次，聊天、笔记与习题共用')))
  )
}
