/** Formatting helpers shared by the converter UI and unit tests. */

/**
 * @param {number} bytes
 */
export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * Local-time timestamp YYYYMMDD-HHmmss.
 * @param {Date} [date]
 */
export function formatTimestamp(date = new Date()) {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

/**
 * @param {Date} [date]
 */
export function gifFilename(date = new Date()) {
  return `x-gif-${formatTimestamp(date)}.gif`;
}

/**
 * @param {Date} [date]
 */
export function videoFilename(date = new Date()) {
  return `x-video-${formatTimestamp(date)}.mp4`;
}
