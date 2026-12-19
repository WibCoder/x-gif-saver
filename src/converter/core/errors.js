/** Typed-ish error helper with stable codes and readable Chinese messages. */

export class TranscodeError extends Error {
  /**
   * @param {string} code
   * @param {string} message Chinese message shown to the user
   * @param {unknown} [cause]
   */
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'TranscodeError';
    this.code = code;
  }
}

/**
 * @param {string} code
 * @param {string} message
 * @param {unknown} [cause]
 */
export function transcodeError(code, message, cause) {
  return new TranscodeError(code, message, cause);
}

/**
 * Convert an unknown thrown value into a readable Chinese message.
 * @param {unknown} error
 */
export function friendlyErrorMessage(error) {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String(/** @type {any} */ (error).message || '').trim();
    if (message) return message;
  }
  return '转换过程中发生未知错误，请重试或下载原 MP4。';
}
