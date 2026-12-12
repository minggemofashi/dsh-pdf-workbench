/**
 * Small display formats shared by the reader, the session list and the
 * artifact pane: byte sizes and dates. No locale lookup — the caller wraps
 * them in `format()` when a label is needed.
 * @module dsh-pdf-workbench/client/shared/format
 */

    /**
     * A file size a reader can compare at a glance.
     * @param {number} bytes - size in bytes.
     * @returns {string} `812 B`, `12.4 KB`, `1.2 MB`.
     */
    function formatSize(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
      if (bytes < 1024) return `${bytes} B`
      const units = ['KB', 'MB', 'GB']
      let value = bytes / 1024
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit += 1
      }
      return `${value < 10 ? value.toFixed(1) : String(Math.round(value))} ${units[unit]}`
    }

    /**
     * Full local date for a produced file.
     * @param {number} timestamp - epoch milliseconds.
     * @returns {string} `YYYY/MM/DD HH:MM`, or empty when the time is unknown.
     */
    function formatDate(timestamp) {
      if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return ''
      const date = new Date(timestamp)
      const pad = value => String(value).padStart(2, '0')
      return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /**
     * Short time for a message list: today shows the clock, older days show M/D.
     * @param {number} timestamp - epoch milliseconds.
     * @returns {string} `HH:MM`, `M/D`, or '' when the time is unknown.
     */
    function formatTime(timestamp) {
      if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return ''
      const date = new Date(timestamp)
      const now = new Date()
      const sameDay = date.getFullYear() === now.getFullYear()
        && date.getMonth() === now.getMonth()
        && date.getDate() === now.getDate()
      if (sameDay) {
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      }
      return `${date.getMonth() + 1}/${date.getDate()}`
    }

export {
  formatSize,
  formatDate,
  formatTime,
}
