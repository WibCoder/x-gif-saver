/**
 * Minimal, dependency-free GIF89a block walker used by unit tests and the browser e2e test.
 * It validates block structure and extracts dimensions, frame count, delays, loop count,
 * global/local palette usage and the trailer. It intentionally does not decode LZW pixels.
 */

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  throw new TypeError('parseGif expects a Uint8Array, Buffer or ArrayBuffer');
}

/**
 * @param {Uint8Array | ArrayBuffer} input
 */
export function parseGif(input) {
  const buf = toBuffer(input);
  if (buf.length < 14) throw new Error('GIF 数据太短');

  const signature = buf.subarray(0, 6).toString('latin1');
  if (signature !== 'GIF89a' && signature !== 'GIF87a') {
    throw new Error(`不是 GIF 文件（文件头为 ${JSON.stringify(signature)}）`);
  }
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const packed = buf[10];
  const gctFlag = (packed & 0x80) !== 0;
  const gctColorCount = gctFlag ? 1 << ((packed & 0x07) + 1) : 0;
  let pos = 13 + (gctFlag ? gctColorCount * 3 : 0);
  if (pos > buf.length) throw new Error('GIF 全局调色板被截断');

  const skipSubBlocks = () => {
    for (;;) {
      if (pos >= buf.length) throw new Error('GIF 子块被截断');
      const len = buf[pos];
      pos += 1;
      if (len === 0) break;
      pos += len;
      if (pos > buf.length) throw new Error('GIF 数据块被截断');
    }
  };

  const frames = [];
  let netscape = false;
  let loop = null;
  let pendingGce = null;
  let localColorTables = 0;
  let trailer = false;
  let imageDataMinCodeSize = null;

  while (pos < buf.length) {
    const introducer = buf[pos];
    pos += 1;
    if (introducer === 0x3b) {
      trailer = true;
      break;
    }
    if (introducer === 0x21) {
      if (pos >= buf.length) throw new Error('GIF 扩展块被截断');
      const label = buf[pos];
      pos += 1;
      if (label === 0xf9) {
        // Graphic Control Extension: 21 F9 04 [packed, delayLE, transparentIndex] 00
        if (buf[pos] !== 4) throw new Error('GIF 图形控制扩展长度异常');
        pos += 1;
        const gcePacked = buf[pos];
        const delayCs = buf.readUInt16LE(pos + 1);
        pos += 4;
        if (buf[pos] !== 0) throw new Error('GIF 图形控制扩展缺少终止符');
        pos += 1;
        pendingGce = {
          delayCs,
          disposal: (gcePacked >> 2) & 0x07,
          transparent: Boolean(gcePacked & 0x01),
        };
      } else if (label === 0xff) {
        // Application Extension: 21 FF 0B identifier(8) auth(3) sub-blocks... 00
        const blockSize = buf[pos];
        pos += 1;
        const appId = buf.subarray(pos, pos + blockSize).toString('latin1');
        pos += blockSize;
        let firstSub = null;
        for (;;) {
          if (pos >= buf.length) throw new Error('GIF 应用扩展被截断');
          const len = buf[pos];
          pos += 1;
          if (len === 0) break;
          const data = buf.subarray(pos, pos + len);
          if (firstSub === null) firstSub = data;
          pos += len;
        }
        if (appId === 'NETSCAPE2.0') {
          netscape = true;
          if (firstSub && firstSub.length >= 3 && firstSub[0] === 1) {
            loop = firstSub.readUInt16LE(1); // 0 = loop forever
          }
        }
      } else {
        skipSubBlocks();
      }
      continue;
    }
    if (introducer === 0x2c) {
      if (pos + 9 > buf.length) throw new Error('GIF 图像描述符被截断');
      const left = buf.readUInt16LE(pos);
      const top = buf.readUInt16LE(pos + 2);
      const frameWidth = buf.readUInt16LE(pos + 4);
      const frameHeight = buf.readUInt16LE(pos + 6);
      const imagePacked = buf[pos + 8];
      pos += 9;
      const lctFlag = (imagePacked & 0x80) !== 0;
      if (lctFlag) {
        localColorTables += 1;
        pos += 3 * (1 << ((imagePacked & 0x07) + 1));
      }
      if (pos >= buf.length) throw new Error('GIF 图像数据被截断');
      const minCodeSize = buf[pos];
      pos += 1;
      imageDataMinCodeSize = minCodeSize;
      skipSubBlocks();
      frames.push({
        left,
        top,
        width: frameWidth,
        height: frameHeight,
        delayCs: pendingGce ? pendingGce.delayCs : 0,
        disposal: pendingGce ? pendingGce.disposal : 0,
        transparent: pendingGce ? pendingGce.transparent : false,
        localPalette: lctFlag,
        minCodeSize,
      });
      pendingGce = null;
      continue;
    }
    throw new Error(`GIF 中出现未知块 0x${introducer.toString(16)}（偏移 ${pos - 1}）`);
  }

  if (!trailer) throw new Error('GIF 缺少结束字节 0x3B');
  if (frames.length === 0) throw new Error('GIF 中没有图像帧');

  const delaysCs = frames.map((frame) => frame.delayCs);
  return {
    signature,
    width,
    height,
    gctFlag,
    gctColorCount,
    loop,
    loopForever: loop === 0,
    netscape,
    frames,
    frameCount: frames.length,
    delaysCs,
    totalDurationSec: delaysCs.reduce((sum, value) => sum + value, 0) / 100,
    localColorTables,
    imageDataMinCodeSize,
    trailer,
    bytes: buf.length,
  };
}
