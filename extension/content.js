(() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));

  // node_modules/gifenc/dist/gifenc.js
  var require_gifenc = __commonJS({
    "node_modules/gifenc/dist/gifenc.js"(exports) {
      var __defProp2 = Object.defineProperty;
      var __markAsModule = (target) => __defProp2(target, "__esModule", { value: true });
      var __export = (target, all) => {
        for (var name in all)
          __defProp2(target, name, { get: all[name], enumerable: true });
      };
      __markAsModule(exports);
      __export(exports, {
        GIFEncoder: () => GIFEncoder2,
        applyPalette: () => applyPalette2,
        default: () => src_default,
        nearestColor: () => nearestColor,
        nearestColorIndex: () => nearestColorIndex,
        nearestColorIndexWithDistance: () => nearestColorIndexWithDistance,
        prequantize: () => prequantize,
        quantize: () => quantize2,
        snapColorsToPalette: () => snapColorsToPalette
      });
      var constants_default = {
        signature: "GIF",
        version: "89a",
        trailer: 59,
        extensionIntroducer: 33,
        applicationExtensionLabel: 255,
        graphicControlExtensionLabel: 249,
        imageSeparator: 44,
        signatureSize: 3,
        versionSize: 3,
        globalColorTableFlagMask: 128,
        colorResolutionMask: 112,
        sortFlagMask: 8,
        globalColorTableSizeMask: 7,
        applicationIdentifierSize: 8,
        applicationAuthCodeSize: 3,
        disposalMethodMask: 28,
        userInputFlagMask: 2,
        transparentColorFlagMask: 1,
        localColorTableFlagMask: 128,
        interlaceFlagMask: 64,
        idSortFlagMask: 32,
        localColorTableSizeMask: 7
      };
      function createStream(initialCapacity = 256) {
        let cursor = 0;
        let contents = new Uint8Array(initialCapacity);
        return {
          get buffer() {
            return contents.buffer;
          },
          reset() {
            cursor = 0;
          },
          bytesView() {
            return contents.subarray(0, cursor);
          },
          bytes() {
            return contents.slice(0, cursor);
          },
          writeByte(byte) {
            expand(cursor + 1);
            contents[cursor] = byte;
            cursor++;
          },
          writeBytes(data, offset = 0, byteLength = data.length) {
            expand(cursor + byteLength);
            for (let i = 0; i < byteLength; i++) {
              contents[cursor++] = data[i + offset];
            }
          },
          writeBytesView(data, offset = 0, byteLength = data.byteLength) {
            expand(cursor + byteLength);
            contents.set(data.subarray(offset, offset + byteLength), cursor);
            cursor += byteLength;
          }
        };
        function expand(newCapacity) {
          var prevCapacity = contents.length;
          if (prevCapacity >= newCapacity)
            return;
          var CAPACITY_DOUBLING_MAX = 1024 * 1024;
          newCapacity = Math.max(newCapacity, prevCapacity * (prevCapacity < CAPACITY_DOUBLING_MAX ? 2 : 1.125) >>> 0);
          if (prevCapacity != 0)
            newCapacity = Math.max(newCapacity, 256);
          const oldContents = contents;
          contents = new Uint8Array(newCapacity);
          if (cursor > 0)
            contents.set(oldContents.subarray(0, cursor), 0);
        }
      }
      var BITS = 12;
      var DEFAULT_HSIZE = 5003;
      var MASKS = [
        0,
        1,
        3,
        7,
        15,
        31,
        63,
        127,
        255,
        511,
        1023,
        2047,
        4095,
        8191,
        16383,
        32767,
        65535
      ];
      function lzwEncode(width, height, pixels, colorDepth, outStream = createStream(512), accum = new Uint8Array(256), htab = new Int32Array(DEFAULT_HSIZE), codetab = new Int32Array(DEFAULT_HSIZE)) {
        const hsize = htab.length;
        const initCodeSize = Math.max(2, colorDepth);
        accum.fill(0);
        codetab.fill(0);
        htab.fill(-1);
        let cur_accum = 0;
        let cur_bits = 0;
        const init_bits = initCodeSize + 1;
        const g_init_bits = init_bits;
        let clear_flg = false;
        let n_bits = g_init_bits;
        let maxcode = (1 << n_bits) - 1;
        const ClearCode = 1 << init_bits - 1;
        const EOFCode = ClearCode + 1;
        let free_ent = ClearCode + 2;
        let a_count = 0;
        let ent = pixels[0];
        let hshift = 0;
        for (let fcode = hsize; fcode < 65536; fcode *= 2) {
          ++hshift;
        }
        hshift = 8 - hshift;
        outStream.writeByte(initCodeSize);
        output(ClearCode);
        const length = pixels.length;
        for (let idx = 1; idx < length; idx++) {
          next_block: {
            const c = pixels[idx];
            const fcode = (c << BITS) + ent;
            let i = c << hshift ^ ent;
            if (htab[i] === fcode) {
              ent = codetab[i];
              break next_block;
            }
            const disp = i === 0 ? 1 : hsize - i;
            while (htab[i] >= 0) {
              i -= disp;
              if (i < 0)
                i += hsize;
              if (htab[i] === fcode) {
                ent = codetab[i];
                break next_block;
              }
            }
            output(ent);
            ent = c;
            if (free_ent < 1 << BITS) {
              codetab[i] = free_ent++;
              htab[i] = fcode;
            } else {
              htab.fill(-1);
              free_ent = ClearCode + 2;
              clear_flg = true;
              output(ClearCode);
            }
          }
        }
        output(ent);
        output(EOFCode);
        outStream.writeByte(0);
        return outStream.bytesView();
        function output(code) {
          cur_accum &= MASKS[cur_bits];
          if (cur_bits > 0)
            cur_accum |= code << cur_bits;
          else
            cur_accum = code;
          cur_bits += n_bits;
          while (cur_bits >= 8) {
            accum[a_count++] = cur_accum & 255;
            if (a_count >= 254) {
              outStream.writeByte(a_count);
              outStream.writeBytesView(accum, 0, a_count);
              a_count = 0;
            }
            cur_accum >>= 8;
            cur_bits -= 8;
          }
          if (free_ent > maxcode || clear_flg) {
            if (clear_flg) {
              n_bits = g_init_bits;
              maxcode = (1 << n_bits) - 1;
              clear_flg = false;
            } else {
              ++n_bits;
              maxcode = n_bits === BITS ? 1 << n_bits : (1 << n_bits) - 1;
            }
          }
          if (code == EOFCode) {
            while (cur_bits > 0) {
              accum[a_count++] = cur_accum & 255;
              if (a_count >= 254) {
                outStream.writeByte(a_count);
                outStream.writeBytesView(accum, 0, a_count);
                a_count = 0;
              }
              cur_accum >>= 8;
              cur_bits -= 8;
            }
            if (a_count > 0) {
              outStream.writeByte(a_count);
              outStream.writeBytesView(accum, 0, a_count);
              a_count = 0;
            }
          }
        }
      }
      var lzwEncode_default = lzwEncode;
      function rgb888_to_rgb565(r, g, b) {
        return r << 8 & 63488 | g << 2 & 992 | b >> 3;
      }
      function rgba8888_to_rgba4444(r, g, b, a) {
        return r >> 4 | g & 240 | (b & 240) << 4 | (a & 240) << 8;
      }
      function rgb888_to_rgb444(r, g, b) {
        return r >> 4 << 8 | g & 240 | b >> 4;
      }
      function clamp(value, min, max) {
        return value < min ? min : value > max ? max : value;
      }
      function sqr(value) {
        return value * value;
      }
      function find_nn(bins, idx, hasAlpha) {
        var nn = 0;
        var err = 1e100;
        const bin1 = bins[idx];
        const n1 = bin1.cnt;
        const wa = bin1.ac;
        const wr = bin1.rc;
        const wg = bin1.gc;
        const wb = bin1.bc;
        for (var i = bin1.fw; i != 0; i = bins[i].fw) {
          const bin = bins[i];
          const n2 = bin.cnt;
          const nerr2 = n1 * n2 / (n1 + n2);
          if (nerr2 >= err)
            continue;
          var nerr = 0;
          if (hasAlpha) {
            nerr += nerr2 * sqr(bin.ac - wa);
            if (nerr >= err)
              continue;
          }
          nerr += nerr2 * sqr(bin.rc - wr);
          if (nerr >= err)
            continue;
          nerr += nerr2 * sqr(bin.gc - wg);
          if (nerr >= err)
            continue;
          nerr += nerr2 * sqr(bin.bc - wb);
          if (nerr >= err)
            continue;
          err = nerr;
          nn = i;
        }
        bin1.err = err;
        bin1.nn = nn;
      }
      function create_bin() {
        return {
          ac: 0,
          rc: 0,
          gc: 0,
          bc: 0,
          cnt: 0,
          nn: 0,
          fw: 0,
          bk: 0,
          tm: 0,
          mtm: 0,
          err: 0
        };
      }
      function create_bin_list(data, format) {
        const bincount = format === "rgb444" ? 4096 : 65536;
        const bins = new Array(bincount);
        const size = data.length;
        if (format === "rgba4444") {
          for (let i = 0; i < size; ++i) {
            const color = data[i];
            const a = color >> 24 & 255;
            const b = color >> 16 & 255;
            const g = color >> 8 & 255;
            const r = color & 255;
            const index = rgba8888_to_rgba4444(r, g, b, a);
            let bin = index in bins ? bins[index] : bins[index] = create_bin();
            bin.rc += r;
            bin.gc += g;
            bin.bc += b;
            bin.ac += a;
            bin.cnt++;
          }
        } else if (format === "rgb444") {
          for (let i = 0; i < size; ++i) {
            const color = data[i];
            const b = color >> 16 & 255;
            const g = color >> 8 & 255;
            const r = color & 255;
            const index = rgb888_to_rgb444(r, g, b);
            let bin = index in bins ? bins[index] : bins[index] = create_bin();
            bin.rc += r;
            bin.gc += g;
            bin.bc += b;
            bin.cnt++;
          }
        } else {
          for (let i = 0; i < size; ++i) {
            const color = data[i];
            const b = color >> 16 & 255;
            const g = color >> 8 & 255;
            const r = color & 255;
            const index = rgb888_to_rgb565(r, g, b);
            let bin = index in bins ? bins[index] : bins[index] = create_bin();
            bin.rc += r;
            bin.gc += g;
            bin.bc += b;
            bin.cnt++;
          }
        }
        return bins;
      }
      function quantize2(rgba, maxColors, opts = {}) {
        const {
          format = "rgb565",
          clearAlpha = true,
          clearAlphaColor = 0,
          clearAlphaThreshold = 0,
          oneBitAlpha = false
        } = opts;
        if (!rgba || !rgba.buffer) {
          throw new Error("quantize() expected RGBA Uint8Array data");
        }
        if (!(rgba instanceof Uint8Array) && !(rgba instanceof Uint8ClampedArray)) {
          throw new Error("quantize() expected RGBA Uint8Array data");
        }
        const data = new Uint32Array(rgba.buffer);
        let useSqrt = opts.useSqrt !== false;
        const hasAlpha = format === "rgba4444";
        const bins = create_bin_list(data, format);
        const bincount = bins.length;
        const bincountMinusOne = bincount - 1;
        const heap = new Uint32Array(bincount + 1);
        var maxbins = 0;
        for (var i = 0; i < bincount; ++i) {
          const bin = bins[i];
          if (bin != null) {
            var d = 1 / bin.cnt;
            if (hasAlpha)
              bin.ac *= d;
            bin.rc *= d;
            bin.gc *= d;
            bin.bc *= d;
            bins[maxbins++] = bin;
          }
        }
        if (sqr(maxColors) / maxbins < 0.022) {
          useSqrt = false;
        }
        var i = 0;
        for (; i < maxbins - 1; ++i) {
          bins[i].fw = i + 1;
          bins[i + 1].bk = i;
          if (useSqrt)
            bins[i].cnt = Math.sqrt(bins[i].cnt);
        }
        if (useSqrt)
          bins[i].cnt = Math.sqrt(bins[i].cnt);
        var h, l, l2;
        for (i = 0; i < maxbins; ++i) {
          find_nn(bins, i, false);
          var err = bins[i].err;
          for (l = ++heap[0]; l > 1; l = l2) {
            l2 = l >> 1;
            if (bins[h = heap[l2]].err <= err)
              break;
            heap[l] = h;
          }
          heap[l] = i;
        }
        var extbins = maxbins - maxColors;
        for (i = 0; i < extbins; ) {
          var tb;
          for (; ; ) {
            var b1 = heap[1];
            tb = bins[b1];
            if (tb.tm >= tb.mtm && bins[tb.nn].mtm <= tb.tm)
              break;
            if (tb.mtm == bincountMinusOne)
              b1 = heap[1] = heap[heap[0]--];
            else {
              find_nn(bins, b1, false);
              tb.tm = i;
            }
            var err = bins[b1].err;
            for (l = 1; (l2 = l + l) <= heap[0]; l = l2) {
              if (l2 < heap[0] && bins[heap[l2]].err > bins[heap[l2 + 1]].err)
                l2++;
              if (err <= bins[h = heap[l2]].err)
                break;
              heap[l] = h;
            }
            heap[l] = b1;
          }
          var nb = bins[tb.nn];
          var n1 = tb.cnt;
          var n2 = nb.cnt;
          var d = 1 / (n1 + n2);
          if (hasAlpha)
            tb.ac = d * (n1 * tb.ac + n2 * nb.ac);
          tb.rc = d * (n1 * tb.rc + n2 * nb.rc);
          tb.gc = d * (n1 * tb.gc + n2 * nb.gc);
          tb.bc = d * (n1 * tb.bc + n2 * nb.bc);
          tb.cnt += nb.cnt;
          tb.mtm = ++i;
          bins[nb.bk].fw = nb.fw;
          bins[nb.fw].bk = nb.bk;
          nb.mtm = bincountMinusOne;
        }
        let palette = [];
        var k = 0;
        for (i = 0; ; ++k) {
          let r = clamp(Math.round(bins[i].rc), 0, 255);
          let g = clamp(Math.round(bins[i].gc), 0, 255);
          let b = clamp(Math.round(bins[i].bc), 0, 255);
          let a = 255;
          if (hasAlpha) {
            a = clamp(Math.round(bins[i].ac), 0, 255);
            if (oneBitAlpha) {
              const threshold = typeof oneBitAlpha === "number" ? oneBitAlpha : 127;
              a = a <= threshold ? 0 : 255;
            }
            if (clearAlpha && a <= clearAlphaThreshold) {
              r = g = b = clearAlphaColor;
              a = 0;
            }
          }
          const color = hasAlpha ? [r, g, b, a] : [r, g, b];
          const exists = existsInPalette(palette, color);
          if (!exists)
            palette.push(color);
          if ((i = bins[i].fw) == 0)
            break;
        }
        return palette;
      }
      function existsInPalette(palette, color) {
        for (let i = 0; i < palette.length; i++) {
          const p = palette[i];
          let matchesRGB = p[0] === color[0] && p[1] === color[1] && p[2] === color[2];
          let matchesAlpha = p.length >= 4 && color.length >= 4 ? p[3] === color[3] : true;
          if (matchesRGB && matchesAlpha)
            return true;
        }
        return false;
      }
      function euclideanDistanceSquared(a, b) {
        var sum = 0;
        var n;
        for (n = 0; n < a.length; n++) {
          const dx = a[n] - b[n];
          sum += dx * dx;
        }
        return sum;
      }
      function roundStep(byte, step) {
        return step > 1 ? Math.round(byte / step) * step : byte;
      }
      function prequantize(rgba, { roundRGB = 5, roundAlpha = 10, oneBitAlpha = null } = {}) {
        const data = new Uint32Array(rgba.buffer);
        for (let i = 0; i < data.length; i++) {
          const color = data[i];
          let a = color >> 24 & 255;
          let b = color >> 16 & 255;
          let g = color >> 8 & 255;
          let r = color & 255;
          a = roundStep(a, roundAlpha);
          if (oneBitAlpha) {
            const threshold = typeof oneBitAlpha === "number" ? oneBitAlpha : 127;
            a = a <= threshold ? 0 : 255;
          }
          r = roundStep(r, roundRGB);
          g = roundStep(g, roundRGB);
          b = roundStep(b, roundRGB);
          data[i] = a << 24 | b << 16 | g << 8 | r << 0;
        }
      }
      function applyPalette2(rgba, palette, format = "rgb565") {
        if (!rgba || !rgba.buffer) {
          throw new Error("quantize() expected RGBA Uint8Array data");
        }
        if (!(rgba instanceof Uint8Array) && !(rgba instanceof Uint8ClampedArray)) {
          throw new Error("quantize() expected RGBA Uint8Array data");
        }
        if (palette.length > 256) {
          throw new Error("applyPalette() only works with 256 colors or less");
        }
        const data = new Uint32Array(rgba.buffer);
        const length = data.length;
        const bincount = format === "rgb444" ? 4096 : 65536;
        const index = new Uint8Array(length);
        const cache = new Array(bincount);
        const hasAlpha = format === "rgba4444";
        if (format === "rgba4444") {
          for (let i = 0; i < length; i++) {
            const color = data[i];
            const a = color >> 24 & 255;
            const b = color >> 16 & 255;
            const g = color >> 8 & 255;
            const r = color & 255;
            const key = rgba8888_to_rgba4444(r, g, b, a);
            const idx = key in cache ? cache[key] : cache[key] = nearestColorIndexRGBA(r, g, b, a, palette);
            index[i] = idx;
          }
        } else {
          const rgb888_to_key = format === "rgb444" ? rgb888_to_rgb444 : rgb888_to_rgb565;
          for (let i = 0; i < length; i++) {
            const color = data[i];
            const b = color >> 16 & 255;
            const g = color >> 8 & 255;
            const r = color & 255;
            const key = rgb888_to_key(r, g, b);
            const idx = key in cache ? cache[key] : cache[key] = nearestColorIndexRGB(r, g, b, palette);
            index[i] = idx;
          }
        }
        return index;
      }
      function nearestColorIndexRGBA(r, g, b, a, palette) {
        let k = 0;
        let mindist = 1e100;
        for (let i = 0; i < palette.length; i++) {
          const px2 = palette[i];
          const a2 = px2[3];
          let curdist = sqr2(a2 - a);
          if (curdist > mindist)
            continue;
          const r2 = px2[0];
          curdist += sqr2(r2 - r);
          if (curdist > mindist)
            continue;
          const g2 = px2[1];
          curdist += sqr2(g2 - g);
          if (curdist > mindist)
            continue;
          const b2 = px2[2];
          curdist += sqr2(b2 - b);
          if (curdist > mindist)
            continue;
          mindist = curdist;
          k = i;
        }
        return k;
      }
      function nearestColorIndexRGB(r, g, b, palette) {
        let k = 0;
        let mindist = 1e100;
        for (let i = 0; i < palette.length; i++) {
          const px2 = palette[i];
          const r2 = px2[0];
          let curdist = sqr2(r2 - r);
          if (curdist > mindist)
            continue;
          const g2 = px2[1];
          curdist += sqr2(g2 - g);
          if (curdist > mindist)
            continue;
          const b2 = px2[2];
          curdist += sqr2(b2 - b);
          if (curdist > mindist)
            continue;
          mindist = curdist;
          k = i;
        }
        return k;
      }
      function snapColorsToPalette(palette, knownColors, threshold = 5) {
        if (!palette.length || !knownColors.length)
          return;
        const paletteRGB = palette.map((p) => p.slice(0, 3));
        const thresholdSq = threshold * threshold;
        const dim = palette[0].length;
        for (let i = 0; i < knownColors.length; i++) {
          let color = knownColors[i];
          if (color.length < dim) {
            color = [color[0], color[1], color[2], 255];
          } else if (color.length > dim) {
            color = color.slice(0, 3);
          } else {
            color = color.slice();
          }
          const r = nearestColorIndexWithDistance(paletteRGB, color.slice(0, 3), euclideanDistanceSquared);
          const idx = r[0];
          const distanceSq = r[1];
          if (distanceSq > 0 && distanceSq <= thresholdSq) {
            palette[idx] = color;
          }
        }
      }
      function sqr2(a) {
        return a * a;
      }
      function nearestColorIndex(colors, pixel, distanceFn = euclideanDistanceSquared) {
        let minDist = Infinity;
        let minDistIndex = -1;
        for (let j = 0; j < colors.length; j++) {
          const paletteColor = colors[j];
          const dist = distanceFn(pixel, paletteColor);
          if (dist < minDist) {
            minDist = dist;
            minDistIndex = j;
          }
        }
        return minDistIndex;
      }
      function nearestColorIndexWithDistance(colors, pixel, distanceFn = euclideanDistanceSquared) {
        let minDist = Infinity;
        let minDistIndex = -1;
        for (let j = 0; j < colors.length; j++) {
          const paletteColor = colors[j];
          const dist = distanceFn(pixel, paletteColor);
          if (dist < minDist) {
            minDist = dist;
            minDistIndex = j;
          }
        }
        return [minDistIndex, minDist];
      }
      function nearestColor(colors, pixel, distanceFn = euclideanDistanceSquared) {
        return colors[nearestColorIndex(colors, pixel, distanceFn)];
      }
      function GIFEncoder2(opt = {}) {
        const { initialCapacity = 4096, auto = true } = opt;
        const stream = createStream(initialCapacity);
        const HSIZE = 5003;
        const accum = new Uint8Array(256);
        const htab = new Int32Array(HSIZE);
        const codetab = new Int32Array(HSIZE);
        let hasInit = false;
        return {
          reset() {
            stream.reset();
            hasInit = false;
          },
          finish() {
            stream.writeByte(constants_default.trailer);
          },
          bytes() {
            return stream.bytes();
          },
          bytesView() {
            return stream.bytesView();
          },
          get buffer() {
            return stream.buffer;
          },
          get stream() {
            return stream;
          },
          writeHeader,
          writeFrame(index, width, height, opts = {}) {
            const {
              transparent = false,
              transparentIndex = 0,
              delay = 0,
              palette = null,
              repeat = 0,
              colorDepth = 8,
              dispose = -1
            } = opts;
            let first = false;
            if (auto) {
              if (!hasInit) {
                first = true;
                writeHeader();
                hasInit = true;
              }
            } else {
              first = Boolean(opts.first);
            }
            width = Math.max(0, Math.floor(width));
            height = Math.max(0, Math.floor(height));
            if (first) {
              if (!palette) {
                throw new Error("First frame must include a { palette } option");
              }
              encodeLogicalScreenDescriptor(stream, width, height, palette, colorDepth);
              encodeColorTable(stream, palette);
              if (repeat >= 0) {
                encodeNetscapeExt(stream, repeat);
              }
            }
            const delayTime = Math.round(delay / 10);
            encodeGraphicControlExt(stream, dispose, delayTime, transparent, transparentIndex);
            const useLocalColorTable = Boolean(palette) && !first;
            encodeImageDescriptor(stream, width, height, useLocalColorTable ? palette : null);
            if (useLocalColorTable)
              encodeColorTable(stream, palette);
            encodePixels(stream, index, width, height, colorDepth, accum, htab, codetab);
          }
        };
        function writeHeader() {
          writeUTFBytes(stream, "GIF89a");
        }
      }
      function encodeGraphicControlExt(stream, dispose, delay, transparent, transparentIndex) {
        stream.writeByte(33);
        stream.writeByte(249);
        stream.writeByte(4);
        if (transparentIndex < 0) {
          transparentIndex = 0;
          transparent = false;
        }
        var transp, disp;
        if (!transparent) {
          transp = 0;
          disp = 0;
        } else {
          transp = 1;
          disp = 2;
        }
        if (dispose >= 0) {
          disp = dispose & 7;
        }
        disp <<= 2;
        const userInput = 0;
        stream.writeByte(0 | disp | userInput | transp);
        writeUInt16(stream, delay);
        stream.writeByte(transparentIndex || 0);
        stream.writeByte(0);
      }
      function encodeLogicalScreenDescriptor(stream, width, height, palette, colorDepth = 8) {
        const globalColorTableFlag = 1;
        const sortFlag = 0;
        const globalColorTableSize = colorTableSize(palette.length) - 1;
        const fields = globalColorTableFlag << 7 | colorDepth - 1 << 4 | sortFlag << 3 | globalColorTableSize;
        const backgroundColorIndex = 0;
        const pixelAspectRatio = 0;
        writeUInt16(stream, width);
        writeUInt16(stream, height);
        stream.writeBytes([fields, backgroundColorIndex, pixelAspectRatio]);
      }
      function encodeNetscapeExt(stream, repeat) {
        stream.writeByte(33);
        stream.writeByte(255);
        stream.writeByte(11);
        writeUTFBytes(stream, "NETSCAPE2.0");
        stream.writeByte(3);
        stream.writeByte(1);
        writeUInt16(stream, repeat);
        stream.writeByte(0);
      }
      function encodeColorTable(stream, palette) {
        const colorTableLength = 1 << colorTableSize(palette.length);
        for (let i = 0; i < colorTableLength; i++) {
          let color = [0, 0, 0];
          if (i < palette.length) {
            color = palette[i];
          }
          stream.writeByte(color[0]);
          stream.writeByte(color[1]);
          stream.writeByte(color[2]);
        }
      }
      function encodeImageDescriptor(stream, width, height, localPalette) {
        stream.writeByte(44);
        writeUInt16(stream, 0);
        writeUInt16(stream, 0);
        writeUInt16(stream, width);
        writeUInt16(stream, height);
        if (localPalette) {
          const interlace = 0;
          const sorted = 0;
          const palSize = colorTableSize(localPalette.length) - 1;
          stream.writeByte(128 | interlace | sorted | 0 | palSize);
        } else {
          stream.writeByte(0);
        }
      }
      function encodePixels(stream, index, width, height, colorDepth = 8, accum, htab, codetab) {
        lzwEncode_default(width, height, index, colorDepth, stream, accum, htab, codetab);
      }
      function writeUInt16(stream, short) {
        stream.writeByte(short & 255);
        stream.writeByte(short >> 8 & 255);
      }
      function writeUTFBytes(stream, text) {
        for (var i = 0; i < text.length; i++) {
          stream.writeByte(text.charCodeAt(i));
        }
      }
      function colorTableSize(length) {
        return Math.max(Math.ceil(Math.log2(length)), 1);
      }
      var src_default = GIFEncoder2;
    }
  });

  // src/shared/url.js
  var TWIMG_HOST = "video.twimg.com";
  function parseTwimgMp4Url(raw) {
    if (typeof raw !== "string") return null;
    const text = raw.trim();
    if (!text || text.length > 4096) return null;
    let url;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    if (url.protocol !== "https:") return null;
    if (url.hostname !== TWIMG_HOST) return null;
    if (url.port !== "") return null;
    if (url.username !== "" || url.password !== "") return null;
    if (!/\.mp4$/i.test(url.pathname)) return null;
    url.hash = "";
    return url.href;
  }

  // src/background/helpers.js
  var MSG_OPEN_CONVERTER = "XGS_OPEN_CONVERTER";

  // src/converter/core/format.js
  function formatBytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value < 0) return "\u2014";
    if (value < 1024) return `${Math.round(value)} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  }
  function pad2(value) {
    return String(value).padStart(2, "0");
  }
  function formatTimestamp(date = /* @__PURE__ */ new Date()) {
    return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  }
  function gifFilename(date = /* @__PURE__ */ new Date()) {
    return `x-gif-${formatTimestamp(date)}.gif`;
  }

  // src/converter/core/gifenc.js
  var gifencNamespace = __toESM(require_gifenc(), 1);
  var gifenc = gifencNamespace.default ?? gifencNamespace;
  var GIFEncoder = gifenc.GIFEncoder;
  var quantize = gifenc.quantize;
  var applyPalette = gifenc.applyPalette;

  // src/converter/core/palette.js
  function paletteFromRgbaFrames(rgbaFrames, width, height, { maxColors = 256, sampleStride } = {}) {
    if (!Array.isArray(rgbaFrames) || rgbaFrames.length === 0) {
      throw new RangeError("\u6CA1\u6709\u53EF\u7528\u4E8E\u53D6\u8272\u7684\u753B\u9762");
    }
    const pixelCount = width * height;
    const frameBytes = pixelCount * 4;
    for (const frame of rgbaFrames) {
      if (!frame || frame.length !== frameBytes) throw new RangeError("\u53D6\u8272\u753B\u9762\u7684\u5C3A\u5BF8\u4E0D\u4E00\u81F4");
    }
    const stride = sampleStride || (pixelCount > 2e5 ? 4 : 2);
    const pixelsPerFrame = Math.ceil(pixelCount / stride);
    const sample = new Uint8Array(rgbaFrames.length * pixelsPerFrame * 4);
    let offset = 0;
    for (const frame of rgbaFrames) {
      for (let p = 0; p < pixelCount; p += stride) {
        const i = p * 4;
        sample[offset] = frame[i];
        sample[offset + 1] = frame[i + 1];
        sample[offset + 2] = frame[i + 2];
        sample[offset + 3] = 255;
        offset += 4;
      }
    }
    const palette = quantize(sample, maxColors, { format: "rgb565" });
    if (!palette || palette.length === 0) throw new Error("\u65E0\u6CD5\u751F\u6210 GIF \u8C03\u8272\u677F");
    return palette;
  }

  // src/converter/core/timeline.js
  var GIF_DEFAULTS = Object.freeze({
    width: 480,
    fps: 15,
    maxDurationSec: 15,
    maxColors: 256,
    repeat: 0
    // 0 = loop forever in the NETSCAPE2.0 block
  });
  function computeOutputSize(sourceWidth, sourceHeight, targetWidth = GIF_DEFAULTS.width) {
    if (!(Number.isFinite(sourceWidth) && sourceWidth > 0 && Number.isFinite(sourceHeight) && sourceHeight > 0)) {
      throw new RangeError("\u89C6\u9891\u5C3A\u5BF8\u65E0\u6548");
    }
    if (!(Number.isFinite(targetWidth) && targetWidth > 0)) {
      throw new RangeError("\u76EE\u6807\u5BBD\u5EA6\u65E0\u6548");
    }
    const width = Math.max(2, Math.round(targetWidth / 2) * 2);
    const rawHeight = sourceHeight * width / sourceWidth;
    const height = Math.max(2, Math.round(rawHeight / 2) * 2);
    return { width, height };
  }
  function planGifTimeline(durationSec, { fps = GIF_DEFAULTS.fps, maxDurationSec = GIF_DEFAULTS.maxDurationSec } = {}) {
    const maxFrames = Math.max(1, Math.round(maxDurationSec * fps));
    const known = Number.isFinite(durationSec) && durationSec > 0;
    const sourceDurationSec = known ? durationSec : null;
    const truncated = known && durationSec > maxDurationSec + 1e-6;
    const plannedDuration = Math.min(known ? durationSec : maxDurationSec, maxDurationSec);
    const frameCount = Math.min(maxFrames, Math.max(1, Math.round(plannedDuration * fps)));
    return {
      frameCount,
      fps,
      truncated,
      sourceDurationSec,
      effectiveDurationSec: plannedDuration,
      gifDurationSec: frameCount / fps,
      maxDurationSec
    };
  }
  function buildDelayTable(frameCount, fps = GIF_DEFAULTS.fps) {
    if (!Number.isInteger(frameCount) || frameCount <= 0) throw new RangeError("\u5E27\u6570\u5FC5\u987B\u4E3A\u6B63\u6574\u6570");
    if (!(Number.isFinite(fps) && fps > 0)) throw new RangeError("\u5E27\u7387\u65E0\u6548");
    const delays = new Array(frameCount);
    for (let i = 0; i < frameCount; i += 1) {
      delays[i] = Math.round((i + 1) * 100 / fps) - Math.round(i * 100 / fps);
    }
    return delays;
  }

  // src/converter/core/gif-builder.js
  function encodeIndexedGif({
    width,
    height,
    frames,
    palette,
    fps = GIF_DEFAULTS.fps,
    repeat = GIF_DEFAULTS.repeat,
    delaysCs
  }) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new RangeError("GIF \u5C3A\u5BF8\u65E0\u6548");
    }
    if (!Array.isArray(frames) || frames.length === 0) {
      throw new RangeError("\u6CA1\u6709\u53EF\u7F16\u7801\u7684\u5E27");
    }
    if (!Array.isArray(palette) || palette.length < 1 || palette.length > 256) {
      throw new RangeError("\u8C03\u8272\u677F\u989C\u8272\u6570\u5FC5\u987B\u5728 1 \u5230 256 \u4E4B\u95F4");
    }
    const delays = delaysCs || buildDelayTable(frames.length, fps);
    if (delays.length !== frames.length) {
      throw new RangeError("\u5E27\u5EF6\u8FDF\u6570\u91CF\u4E0E\u5E27\u6570\u4E0D\u4E00\u81F4");
    }
    const pixelCount = width * height;
    const colorDepth = Math.min(8, Math.max(2, Math.ceil(Math.log2(Math.max(2, palette.length)))));
    const gif = GIFEncoder({ initialCapacity: Math.max(4096, pixelCount * 2) });
    for (let i = 0; i < frames.length; i += 1) {
      const frame = frames[i];
      if (!(frame instanceof Uint8Array) || frame.length !== pixelCount) {
        throw new RangeError(`\u7B2C ${i + 1} \u5E27\u7684\u5C3A\u5BF8\u4E0E\u753B\u5E03\u4E0D\u4E00\u81F4`);
      }
      const delayMs = delays[i] * 10;
      const options = i === 0 ? (
        // Palette is written as the global color table once; later frames reuse it
        // (passing palette again would emit redundant local color tables).
        { palette, delay: delayMs, repeat, colorDepth, first: true }
      ) : { delay: delayMs, colorDepth, first: false };
      gif.writeFrame(frame, width, height, options);
    }
    gif.finish();
    return {
      bytes: gif.bytes(),
      width,
      height,
      frameCount: frames.length,
      delaysCs: delays,
      paletteSize: palette.length,
      loop: repeat === 0 ? 0 : repeat
    };
  }

  // src/content/capture-core.js
  function finalizeCapturedFrames({
    width,
    height,
    frameCount,
    frames = [],
    queued = [],
    palette = null,
    fps = GIF_DEFAULTS.fps,
    maxColors = GIF_DEFAULTS.maxColors,
    truncated = false,
    sourceDurationSec = null,
    maxDurationSec = GIF_DEFAULTS.maxDurationSec
  }) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new RangeError("GIF \u5C3A\u5BF8\u65E0\u6548");
    }
    if (!Number.isInteger(frameCount) || frameCount <= 0) {
      throw new RangeError("GIF \u5E27\u6570\u5FC5\u987B\u4E3A\u6B63\u6574\u6570");
    }
    const pixelCount = width * height;
    const frameBytes = pixelCount * 4;
    const ready = Array.isArray(frames) ? frames.map((item) => ({ slot: item.slot, indices: item.indices })) : [];
    const raw = Array.isArray(queued) ? queued.slice() : [];
    for (const item of raw) {
      if (!item || !item.data || item.data.length !== frameBytes) {
        throw new RangeError("\u622A\u5E27\u753B\u9762\u7684\u5C3A\u5BF8\u4E0D\u4E00\u81F4");
      }
    }
    let finalPalette = palette && palette.length > 0 ? palette : null;
    if (!finalPalette) {
      if (raw.length === 0) throw new RangeError("\u6CA1\u6709\u53EF\u7F16\u7801\u7684\u753B\u9762");
      finalPalette = paletteFromRgbaFrames(
        raw.map((item) => item.data),
        width,
        height,
        { maxColors }
      );
    }
    for (const item of raw) {
      ready.push({ slot: item.slot, indices: applyPalette(item.data, finalPalette, "rgb565") });
    }
    const valid = ready.filter(
      (item) => item && Number.isInteger(item.slot) && item.slot >= 0 && item.slot < frameCount && item.indices instanceof Uint8Array && item.indices.length === pixelCount
    ).sort((a, b) => a.slot - b.slot);
    if (valid.length === 0) throw new RangeError("\u6CA1\u6709\u53EF\u7F16\u7801\u7684\u753B\u9762");
    const fullFrames = new Array(frameCount);
    const firstSlot = Math.max(0, Math.min(frameCount - 1, valid[0].slot));
    for (let s = 0; s < firstSlot; s += 1) fullFrames[s] = valid[0].indices;
    for (let i = 0; i < valid.length; i += 1) {
      const item = valid[i];
      fullFrames[item.slot] = item.indices;
      let nextSlot = frameCount;
      for (let j = i + 1; j < valid.length; j += 1) {
        if (valid[j].slot > item.slot) {
          nextSlot = Math.min(valid[j].slot, frameCount);
          break;
        }
      }
      for (let s = item.slot + 1; s < nextSlot; s += 1) fullFrames[s] = item.indices;
    }
    let lastFrame = valid[0].indices;
    for (let s = 0; s < frameCount; s += 1) {
      if (fullFrames[s]) lastFrame = fullFrames[s];
      else fullFrames[s] = lastFrame;
    }
    const encoded = encodeIndexedGif({
      width,
      height,
      frames: fullFrames,
      palette: finalPalette,
      fps,
      repeat: GIF_DEFAULTS.repeat
    });
    const totalDelayCs = encoded.delaysCs.reduce((sum, value) => sum + value, 0);
    return {
      bytes: encoded.bytes,
      width,
      height,
      frameCount: encoded.frameCount,
      fps,
      delaysCs: encoded.delaysCs,
      durationSec: totalDelayCs / 100,
      paletteSize: finalPalette.length,
      loop: GIF_DEFAULTS.repeat === 0 ? 0 : GIF_DEFAULTS.repeat,
      truncated,
      sourceDurationSec,
      maxDurationSec
    };
  }

  // src/content/capture-gif.js
  var CaptureError = class extends Error {
    /**
     * @param {string} code
     * @param {string} message Chinese message shown to the user
     * @param {unknown} [cause]
     */
    constructor(code, message, cause) {
      super(message, cause === void 0 ? void 0 : { cause });
      this.name = "CaptureError";
      this.code = code;
    }
  };
  var SAMPLE_PALETTE_FRAMES = 6;
  var PREPARE_WAIT_MS = 2500;
  var SEEK_WAIT_MS = 3500;
  var FIRST_FRAME_WAIT_MS = 250;
  var STALL_LIMIT_MS = 5e3;
  var PAUSE_RESUME_DELAY_MS = 400;
  var NOT_READY_MESSAGE = "\u89C6\u9891\u6E90\u6682\u65F6\u6CA1\u6709\u53EF\u622A\u53D6\u7684\u753B\u9762\uFF1A\u8BF7\u5148\u70B9\u4E00\u4E0B\u89C6\u9891\u64AD\u653E\uFF0C\u7B49\u753B\u9762\u51FA\u73B0\u540E\u518D\u70B9\u300C\u5B58 GIF\u300D\u3002";
  var VIDEO_ERROR_MESSAGE = "\u89C6\u9891\u6E90\u65E0\u6CD5\u64AD\u653E\u6216\u5DF2\u5931\u6548\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u518D\u70B9\u300C\u5B58 GIF\u300D\u3002";
  var SEEK_FAILED_MESSAGE = "\u89C6\u9891\u65E0\u6CD5\u56DE\u5230\u5F00\u5934\uFF0C\u4E0D\u80FD\u4ECE\u5934\u5F55\u5236 GIF\uFF1B\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u91CD\u8BD5\u3002";
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  function isPlayable(video) {
    return Boolean(video) && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
  }
  async function waitForPlayable(video, timeoutMs) {
    const started = performance.now();
    while (performance.now() - started < timeoutMs) {
      if (!video.isConnected || video.error) return false;
      if (isPlayable(video)) return true;
      await sleep(40);
    }
    return isPlayable(video);
  }
  function readVideoFrame(ctx, video, width, height) {
    try {
      ctx.drawImage(video, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height);
    } catch (error) {
      const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
      const raw = error && typeof error === "object" && "message" in error ? String(error.message) : "";
      if (name === "SecurityError" || /taint|cross-origin|insecure/i.test(raw)) {
        throw new CaptureError(
          "TAINTED",
          "\u65E0\u6CD5\u8BFB\u53D6\u8FD9\u6761\u89C6\u9891\u7684\u753B\u9762\uFF08\u53D7\u8DE8\u57DF\u4FDD\u62A4\u9650\u5236\uFF0Ccanvas \u88AB\u6C61\u67D3\uFF09\uFF0C\u4E0D\u80FD\u622A\u5E27\u8F6C GIF\u3002",
          error
        );
      }
      throw new CaptureError(
        "DRAW_FAILED",
        `\u622A\u53D6\u89C6\u9891\u753B\u9762\u5931\u8D25\uFF1A${raw || "\u6D4F\u89C8\u5668\u672A\u80FD\u7ED8\u5236\u5F53\u524D\u5E27"}`,
        error
      );
    }
  }
  function seekVideo(video, timeSec, timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        video.removeEventListener("seeked", onSeeked);
        clearTimeout(timer);
      };
      const finishOk = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const finishErr = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onSeeked = () => finishOk();
      const timer = setTimeout(() => {
        if (video.readyState >= 2 && Math.abs(video.currentTime - timeSec) <= 0.25) finishOk();
        else finishErr(new CaptureError("SEEK_FAILED", SEEK_FAILED_MESSAGE));
      }, timeoutMs);
      video.addEventListener("seeked", onSeeked);
      try {
        video.currentTime = timeSec;
        if (!video.seeking && Math.abs(video.currentTime - timeSec) < 0.01) finishOk();
      } catch (error) {
        finishErr(new CaptureError("SEEK_FAILED", SEEK_FAILED_MESSAGE, error));
      }
    });
  }
  function waitForPresentedFrame(video, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      let frameCallbackId = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (frameCallbackId !== null && typeof video.cancelVideoFrameCallback === "function") {
          try {
            video.cancelVideoFrameCallback(frameCallbackId);
          } catch {
          }
        }
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      if (typeof video.requestVideoFrameCallback === "function") {
        try {
          frameCallbackId = video.requestVideoFrameCallback(() => finish());
        } catch {
          frameCallbackId = null;
        }
      }
      if (frameCallbackId === null) {
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => finish());
      }
    });
  }
  function restoreVideoState(video, original) {
    if (!video || !video.isConnected) return;
    try {
      video.pause();
    } catch {
    }
    try {
      video.loop = original.loop;
    } catch {
    }
    try {
      video.playbackRate = original.playbackRate;
    } catch {
    }
    let targetTime = Number.isFinite(original.currentTime) && original.currentTime > 0 ? original.currentTime : 0;
    if (Number.isFinite(video.duration) && video.duration > 0 && targetTime > video.duration - 0.05) {
      targetTime = Math.max(0, video.duration - 0.1);
    }
    if (Math.abs(video.currentTime - targetTime) > 0.05) {
      try {
        video.currentTime = targetTime;
      } catch {
      }
    }
    if (original.paused) {
      try {
        video.muted = original.muted;
      } catch {
      }
      return;
    }
    try {
      video.muted = true;
    } catch {
    }
    let playResult;
    try {
      playResult = video.play();
    } catch {
      playResult = null;
    }
    const restoreMute = () => {
      if (!video.isConnected) return;
      try {
        video.muted = original.muted;
      } catch {
      }
    };
    if (playResult && typeof playResult.then === "function") {
      playResult.then(restoreMute, restoreMute);
    } else {
      restoreMute();
    }
  }
  async function captureVideoToGif(video, options = {}) {
    const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {
    };
    if (!video || !video.isConnected) {
      throw new CaptureError("NO_VIDEO", "\u89C6\u9891\u5DF2\u4E0D\u5728\u9875\u9762\u4E2D\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u63A8\u6587\u540E\u518D\u8BD5\u3002");
    }
    const original = {
      paused: video.paused,
      muted: video.muted,
      loop: video.loop,
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      playbackRate: video.playbackRate
    };
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      restoreVideoState(video, original);
    };
    const fps = GIF_DEFAULTS.fps;
    const maxDurationSec = GIF_DEFAULTS.maxDurationSec;
    const maxColors = GIF_DEFAULTS.maxColors;
    let ready = [];
    let queued = [];
    let palette = null;
    let lastSlot = 0;
    try {
      if (!isPlayable(video)) {
        try {
          video.muted = true;
          const nudge = video.play();
          if (nudge && typeof nudge.catch === "function") nudge.catch(() => {
          });
        } catch {
        }
        await waitForPlayable(video, PREPARE_WAIT_MS);
        if (!video.isConnected) {
          throw new CaptureError("REMOVED", "\u89C6\u9891\u5DF2\u88AB\u9875\u9762\u79FB\u9664\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u63A8\u6587\u540E\u518D\u8BD5\u3002");
        }
        if (!isPlayable(video)) {
          if (video.error) throw new CaptureError("VIDEO_ERROR", VIDEO_ERROR_MESSAGE);
          throw new CaptureError("NOT_READY", NOT_READY_MESSAGE);
        }
      }
      const { width: outWidth, height: outHeight } = computeOutputSize(
        video.videoWidth,
        video.videoHeight,
        GIF_DEFAULTS.width
      );
      const rawDuration = Number(video.duration);
      const knownDuration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : NaN;
      const plan = planGifTimeline(knownDuration, { fps, maxDurationSec });
      const plannedDuration = plan.effectiveDurationSec;
      const plannedFrames = plan.frameCount;
      onProgress({
        phase: "prepare",
        ratio: 0,
        durationSec: plannedDuration,
        frameCount: plannedFrames,
        width: outWidth,
        height: outHeight,
        truncated: plan.truncated
      });
      const canvas = document.createElement("canvas");
      canvas.width = outWidth;
      canvas.height = outHeight;
      let ctx = null;
      try {
        ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
      } catch {
        ctx = null;
      }
      if (!ctx) throw new CaptureError("NO_CANVAS", "\u6D4F\u89C8\u5668\u65E0\u6CD5\u521B\u5EFA\u753B\u5E03\u6765\u622A\u53D6\u89C6\u9891\u753B\u9762\u3002");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      try {
        video.pause();
      } catch {
      }
      try {
        video.muted = true;
      } catch {
      }
      try {
        video.loop = false;
      } catch {
      }
      try {
        video.playbackRate = 1;
      } catch {
      }
      if (Math.abs(video.currentTime) > 1e-3 || video.ended) {
        await seekVideo(video, 0, SEEK_WAIT_MS);
      }
      if (!isPlayable(video)) {
        const ok = await waitForPlayable(video, SEEK_WAIT_MS);
        if (!ok) {
          if (video.error) throw new CaptureError("VIDEO_ERROR", VIDEO_ERROR_MESSAGE);
          throw new CaptureError("NOT_READY", NOT_READY_MESSAGE);
        }
      }
      await waitForPresentedFrame(video, FIRST_FRAME_WAIT_MS);
      const storeFrame = (slot, imageData) => {
        if (!palette) {
          queued.push({ slot, data: imageData.data });
          const sampleTarget = Math.min(SAMPLE_PALETTE_FRAMES, plannedFrames);
          if (queued.length >= sampleTarget) {
            palette = paletteFromRgbaFrames(
              queued.map((item) => item.data),
              outWidth,
              outHeight,
              { maxColors }
            );
            for (const item of queued) {
              ready.push({ slot: item.slot, indices: applyPalette(item.data, palette, "rgb565") });
            }
            queued = [];
          }
        } else {
          ready.push({ slot, indices: applyPalette(imageData.data, palette, "rgb565") });
        }
      };
      const captureSlot = (slot) => {
        const imageData = readVideoFrame(ctx, video, outWidth, outHeight);
        storeFrame(slot, imageData);
        lastSlot = slot;
      };
      captureSlot(0);
      onProgress({
        phase: "recording",
        ratio: 0,
        currentTimeSec: 0,
        durationSec: plannedDuration,
        frameCount: plannedFrames,
        width: outWidth,
        height: outHeight
      });
      let playError = null;
      try {
        await video.play();
      } catch (error) {
        playError = error;
      }
      if (playError) {
        if (playError && playError.name === "NotAllowedError") {
          throw new CaptureError(
            "PLAY_BLOCKED",
            "\u6D4F\u89C8\u5668\u963B\u6B62\u4E86\u89C6\u9891\u81EA\u52A8\u64AD\u653E\uFF1A\u8BF7\u5148\u70B9\u4E00\u4E0B\u89C6\u9891\u5F00\u59CB\u64AD\u653E\uFF0C\u518D\u70B9\u300C\u5B58 GIF\u300D\u3002",
            playError
          );
        }
        throw new CaptureError(
          "PLAY_FAILED",
          `\u89C6\u9891\u65E0\u6CD5\u64AD\u653E\uFF0C\u4E0D\u80FD\u622A\u5E27\u8F6C GIF\uFF1A${playError && playError.message ? playError.message : "\u672A\u77E5\u9519\u8BEF"}`,
          playError
        );
      }
      const recordOutcome = await new Promise((resolve, reject) => {
        let rafId = 0;
        let settled = false;
        let highestSlot = 0;
        let lastNow = video.currentTime;
        let lastAdvanceAt = performance.now();
        let pausedSince = null;
        let pausedByVisibility = false;
        const cleanup = () => {
          settled = true;
          if (rafId) cancelAnimationFrame(rafId);
          document.removeEventListener("visibilitychange", onVisibility);
          video.removeEventListener("ended", onEnded);
          video.removeEventListener("error", onVideoError);
        };
        const finishOk = (outcome) => {
          if (settled) return;
          cleanup();
          resolve(outcome);
        };
        const finishErr = (error) => {
          if (settled) return;
          cleanup();
          reject(error);
        };
        const onEnded = () => finishOk({ ended: true });
        const onVideoError = () => finishErr(new CaptureError("VIDEO_ERROR", "\u89C6\u9891\u5728\u5F55\u5236\u8FC7\u7A0B\u4E2D\u51FA\u9519\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u91CD\u8BD5\u3002"));
        const onVisibility = () => {
          if (settled) return;
          if (document.hidden) {
            if (!video.paused && !video.ended) {
              pausedByVisibility = true;
              try {
                video.pause();
              } catch {
              }
            }
            return;
          }
          if (pausedByVisibility) {
            pausedByVisibility = false;
            pausedSince = null;
            lastAdvanceAt = performance.now();
            try {
              const resumed = video.play();
              if (resumed && typeof resumed.catch === "function") resumed.catch(() => {
              });
            } catch {
            }
          }
        };
        video.addEventListener("ended", onEnded);
        video.addEventListener("error", onVideoError);
        document.addEventListener("visibilitychange", onVisibility);
        if (document.hidden) onVisibility();
        const tick = () => {
          if (settled) return;
          const wallNow = performance.now();
          if (!video.isConnected) {
            finishErr(
              new CaptureError("REMOVED", "\u89C6\u9891\u5DF2\u88AB\u9875\u9762\u79FB\u9664\uFF0C\u5F55\u5236\u4E2D\u65AD\uFF1B\u8BF7\u91CD\u65B0\u70B9\u4E00\u4E0B\u89C6\u9891\u540E\u518D\u8BD5\u3002")
            );
            return;
          }
          if (video.error) {
            finishErr(new CaptureError("VIDEO_ERROR", "\u89C6\u9891\u5728\u5F55\u5236\u8FC7\u7A0B\u4E2D\u51FA\u9519\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u91CD\u8BD5\u3002"));
            return;
          }
          const now = video.currentTime;
          if (video.ended) {
            finishOk({ ended: true });
            return;
          }
          if (now >= plannedDuration - 2e-3) {
            finishOk({ reachedEnd: true });
            return;
          }
          if (now + 0.2 < lastNow) {
            finishOk({ wrapped: true });
            return;
          }
          if (now > lastNow + 5e-4) {
            lastNow = now;
            lastAdvanceAt = wallNow;
            pausedSince = null;
          } else if (video.paused && !video.ended && !pausedByVisibility && !document.hidden) {
            if (pausedSince === null) pausedSince = wallNow;
            if (wallNow - pausedSince > PAUSE_RESUME_DELAY_MS) {
              pausedSince = wallNow;
              try {
                const resumed = video.play();
                if (resumed && typeof resumed.catch === "function") resumed.catch(() => {
                });
              } catch {
              }
            }
          } else if (!video.paused) {
            pausedSince = null;
          }
          if (!document.hidden && !pausedByVisibility && wallNow - lastAdvanceAt > STALL_LIMIT_MS) {
            if (video.paused) {
              finishErr(
                new CaptureError(
                  "PAUSED",
                  "\u89C6\u9891\u5904\u4E8E\u6682\u505C\u72B6\u6001\uFF0C\u65E0\u6CD5\u7EE7\u7EED\u5F55\u5236\uFF1B\u8BF7\u4FDD\u6301\u89C6\u9891\u64AD\u653E\u540E\u518D\u70B9\u300C\u5B58 GIF\u300D\u3002"
                )
              );
            } else {
              finishErr(
                new CaptureError(
                  "STALLED",
                  "\u89C6\u9891\u64AD\u653E\u5361\u4F4F\u4E86\uFF0C\u5F55\u5236\u8D85\u65F6\uFF1B\u8BF7\u4FDD\u6301\u89C6\u9891\u6B63\u5E38\u64AD\u653E\u540E\u518D\u8BD5\u3002"
                )
              );
            }
            return;
          }
          const currentSlot = Math.min(plannedFrames - 1, Math.floor((now + 5e-4) * fps));
          if (currentSlot > highestSlot) {
            try {
              captureSlot(currentSlot);
              highestSlot = currentSlot;
              onProgress({
                phase: "recording",
                ratio: plannedDuration > 0 ? Math.min(1, now / plannedDuration) : 1,
                currentTimeSec: now,
                durationSec: plannedDuration,
                frameCount: plannedFrames,
                width: outWidth,
                height: outHeight
              });
            } catch (error) {
              finishErr(error);
              return;
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      });
      try {
        video.pause();
      } catch {
      }
      restore();
      onProgress({
        phase: "encoding",
        ratio: 1,
        durationSec: plannedDuration,
        frameCount: plannedFrames,
        width: outWidth,
        height: outHeight
      });
      await sleep(0);
      const unknownDuration = plan.sourceDurationSec === null;
      const endedEarly = unknownDuration && recordOutcome && (recordOutcome.ended || recordOutcome.wrapped);
      const totalFrames = endedEarly ? Math.max(1, Math.min(plannedFrames, lastSlot + 1)) : plannedFrames;
      const result = finalizeCapturedFrames({
        width: outWidth,
        height: outHeight,
        frameCount: totalFrames,
        frames: ready,
        queued,
        palette,
        fps,
        maxColors,
        truncated: plan.truncated,
        sourceDurationSec: plan.sourceDurationSec,
        maxDurationSec
      });
      onProgress({
        phase: "done",
        ratio: 1,
        durationSec: result.durationSec,
        frameCount: result.frameCount,
        width: result.width,
        height: result.height
      });
      return result;
    } catch (error) {
      restore();
      if (error instanceof CaptureError) throw error;
      throw new CaptureError(
        "CAPTURE_FAILED",
        `\u622A\u5E27\u8F6C GIF \u5931\u8D25\uFF1A${error && error.message ? error.message : "\u672A\u77E5\u9519\u8BEF"}`,
        error
      );
    }
  }

  // src/content/source-resolver.js
  var SOURCE_ERROR_MESSAGES = Object.freeze({
    "blob-no-source": "\u6CA1\u6709\u8BFB\u5230\u8FD9\u6761\u89C6\u9891\u7684 MP4 \u5730\u5740\uFF1A\u8BF7\u5148\u70B9\u4E00\u4E0B\u89C6\u9891\u64AD\u653E\uFF0C\u7B49\u753B\u9762\u51FA\u73B0\u540E\u518D\u70B9\u300C\u5B58 GIF\u300D\u3002",
    hls: "\u8FD9\u4E2A\u89C6\u9891\u4F7F\u7528 m3u8 \u6D41\u5A92\u4F53\uFF0C\u6682\u65F6\u65E0\u6CD5\u8F6C\u6210 GIF\u3002\u8BF7\u6362\u7528 MP4 \u7684 X \u52A8\u56FE/\u89C6\u9891\u3002",
    "unsupported-source": "\u53EA\u652F\u6301 video.twimg.com \u7684 MP4 \u89C6\u9891\uFF0C\u8FD9\u6761\u63A8\u6587\u7684\u89C6\u9891\u6E90\u4E0D\u53D7\u652F\u6301\u3002",
    "no-source": "\u8FD8\u6CA1\u627E\u5230\u8FD9\u6761\u63A8\u6587\u7684\u89C6\u9891\u6E90\uFF0C\u8BF7\u5148\u70B9\u4E00\u4E0B\u89C6\u9891\u64AD\u653E\u540E\u518D\u8BD5\u3002"
  });
  function extractDirectMp4Url(video) {
    if (!video) return null;
    const raw = [];
    if (typeof video.currentSrc === "string" && video.currentSrc) raw.push(video.currentSrc);
    if (typeof video.src === "string" && video.src) raw.push(video.src);
    let sources = [];
    if (typeof video.querySelectorAll === "function") {
      sources = Array.from(video.querySelectorAll("source"));
    } else if (Array.isArray(video.sources)) {
      sources = video.sources;
    }
    for (const source of sources) {
      if (typeof source === "string") {
        raw.push(source);
        continue;
      }
      if (!source) continue;
      if (typeof source.src === "string" && source.src) raw.push(source.src);
      else if (typeof source.getAttribute === "function") {
        const attr = source.getAttribute("src");
        if (attr) raw.push(attr);
      }
    }
    for (const candidate of raw) {
      const ok = parseTwimgMp4Url(candidate);
      if (ok) return ok;
    }
    return null;
  }
  function rawPrimarySrc(video) {
    if (!video) return "";
    if (typeof video.currentSrc === "string" && video.currentSrc) return video.currentSrc;
    if (typeof video.src === "string" && video.src) return video.src;
    if (typeof video.querySelector === "function") {
      const source = video.querySelector("source[src]");
      if (source) {
        const value = source.getAttribute("src") || source.src || "";
        if (value) return value;
      }
    }
    if (Array.isArray(video.sources) && video.sources.length) {
      const first = video.sources[0];
      if (typeof first === "string") return first;
      if (first && typeof first.src === "string") return first.src;
    }
    return "";
  }
  function resourceMp4Candidates(entries) {
    const byUrl = /* @__PURE__ */ new Map();
    for (const entry of entries || []) {
      if (!entry) continue;
      const ok = parseTwimgMp4Url(entry.name);
      if (!ok) continue;
      const start2 = Number.isFinite(entry.startTime) ? entry.startTime : 0;
      const prev = byUrl.get(ok);
      if (prev === void 0 || start2 > prev) byUrl.set(ok, start2);
    }
    return Array.from(byUrl, ([url, startTime]) => ({ url, startTime }));
  }
  function pickResourceMp4(entries, { seenAt = Number.NaN } = {}) {
    const candidates = resourceMp4Candidates(entries);
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0].url;
    if (Number.isFinite(seenAt)) {
      const startedBefore = candidates.filter((c) => c.startTime <= seenAt).sort((a, b) => b.startTime - a.startTime);
      if (startedBefore.length > 0) return startedBefore[0].url;
      return [...candidates].sort((a, b) => a.startTime - b.startTime)[0].url;
    }
    return [...candidates].sort((a, b) => b.startTime - a.startTime)[0].url;
  }
  function chooseSaveRoute(video, context = {}) {
    const resolved = resolveVideoSource(video, context);
    if (resolved.url && resolved.via === "direct") {
      return { mode: "converter", url: resolved.url, via: "direct" };
    }
    const primary = rawPrimarySrc(video).trim();
    if (/^blob:/i.test(primary)) return { mode: "capture", reason: "blob" };
    if (/\.m3u8(?:$|[?#])/i.test(primary)) return { mode: "capture", reason: "hls" };
    if (primary) return { mode: "capture", reason: "unsupported" };
    return { mode: "capture", reason: "no-source" };
  }
  function resolveVideoSource(video, { resources = [], seenAt = Number.NaN } = {}) {
    const direct = extractDirectMp4Url(video);
    if (direct) return { url: direct, via: "direct" };
    const primary = rawPrimarySrc(video).trim();
    if (/^blob:/i.test(primary)) {
      const picked = pickResourceMp4(resources, { seenAt });
      if (picked) return { url: picked, via: "resource" };
      return { url: null, error: "blob-no-source" };
    }
    if (/\.m3u8(?:$|[?#])/i.test(primary)) {
      return { url: null, error: "hls" };
    }
    if (primary) return { url: null, error: "unsupported-source" };
    return { url: null, error: "no-source" };
  }

  // src/content/index.js
  var OVERLAY_ATTR = "data-xgs-gif-host";
  var TOAST_ATTR = "data-xgs-gif-toast";
  var IDLE_LABEL = "\u5B58 GIF";
  var IDLE_ARIA = "\u4FDD\u5B58\u8FD9\u6761\u63A8\u6587\u91CC\u7684\u52A8\u56FE\u4E3A GIF";
  var BUTTON_CSS = `
  .xgs-save {
    all: unset;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 10px 0 8px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.34);
    background: rgba(15, 20, 25, 0.92);
    color: #ffffff;
    font: 700 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
    letter-spacing: 0.01em;
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
    user-select: none;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.38);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
  }
  .xgs-save:hover { background: #e11d48; border-color: #e11d48; }
  .xgs-save:active { transform: scale(0.96); }
  .xgs-save:focus-visible { outline: 2px solid #ffffff; outline-offset: 2px; }
  .xgs-save[data-state="busy"] { background: #1f2937; cursor: progress; }
  .xgs-save[data-state="capturing"] { background: #7c2d12; border-color: #fb923c; cursor: progress; }
  .xgs-save[data-state="opened"] { background: #047857; border-color: #10b981; cursor: default; }
  .xgs-save:disabled { opacity: 0.96; }
  .xgs-arrow {
    display: inline-block;
    font-size: 13px;
    line-height: 1;
    font-weight: 800;
    transform: translateY(-0.5px);
  }
  .xgs-save[data-state="busy"] .xgs-arrow,
  .xgs-save[data-state="capturing"] .xgs-arrow { animation: xgs-pulse 0.9s ease-in-out infinite; }
  @keyframes xgs-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
`;
  var TOAST_CSS = `
  .xgs-toast {
    box-sizing: border-box;
    max-width: min(440px, calc(100vw - 32px));
    padding: 10px 16px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-left: 4px solid #34d399;
    background: #0f1419;
    color: #ffffff;
    font: 600 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.42);
    text-align: left;
    opacity: 0;
    transform: translateY(10px);
    transition: opacity 0.18s ease, transform 0.18s ease;
  }
  .xgs-toast[data-show="true"] { opacity: 1; transform: translateY(0); }
  .xgs-toast[data-kind="error"] { border-left-color: #ff5a4f; }
`;
  function createShadow(host, cssText) {
    const shadow = host.attachShadow({ mode: "open" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
      shadow.adoptedStyleSheets = [sheet];
      return shadow;
    } catch {
      const style = document.createElement("style");
      style.textContent = cssText;
      shadow.appendChild(style);
      return shadow;
    }
  }
  var toastHost = null;
  var toastEl = null;
  var toastTimer = 0;
  function ensureToast() {
    if (toastHost && toastHost.isConnected) return;
    toastHost = document.createElement("div");
    toastHost.setAttribute(TOAST_ATTR, "");
    toastHost.style.cssText = "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;display:flex;justify-content:center;max-width:calc(100vw - 32px);";
    const shadow = createShadow(toastHost, TOAST_CSS);
    toastEl = document.createElement("div");
    toastEl.className = "xgs-toast";
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    toastEl.dataset.show = "false";
    toastEl.dataset.kind = "info";
    shadow.appendChild(toastEl);
    (document.body || document.documentElement).appendChild(toastHost);
  }
  function showToast(text, kind = "info", durationMs = 3800) {
    ensureToast();
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.dataset.kind = kind;
    toastEl.dataset.show = "true";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (toastEl) toastEl.dataset.show = "false";
    }, durationMs);
  }
  var records = /* @__PURE__ */ new Map();
  function isBoundary(el) {
    if (!(el instanceof Element)) return true;
    return el.matches(
      'article, [role="article"], [data-testid="cellInnerDiv"], [data-testid="tweet"], main, body, html'
    );
  }
  function containsOnlyVideo(el, video) {
    const videos = el.querySelectorAll("video");
    return videos.length === 1 && videos[0] === video;
  }
  function findMediaHost(video) {
    const preferred = ['[data-testid="videoPlayer"]', '[data-testid="videoComponent"]', '[data-testid="tweetPhoto"]'];
    for (const selector of preferred) {
      const el = video.closest(selector);
      if (el instanceof HTMLElement && !isBoundary(el) && containsOnlyVideo(el, video)) return el;
    }
    let node = video.parentElement;
    if (!node) return null;
    let best = null;
    for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
      if (isBoundary(node) || !containsOnlyVideo(node, video)) break;
      best = node;
    }
    return best || video.parentElement;
  }
  function ensurePositioned(host) {
    try {
      if (window.getComputedStyle(host).position === "static") host.style.position = "relative";
    } catch {
    }
  }
  function createOverlay(record, host) {
    const overlay = document.createElement("div");
    overlay.setAttribute(OVERLAY_ATTR, "");
    overlay.style.cssText = "position:absolute;top:8px;right:8px;z-index:30;display:block;margin:0;padding:0;line-height:0;pointer-events:none;width:auto;height:auto;";
    const shadow = createShadow(overlay, BUTTON_CSS);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "xgs-save";
    button.dataset.state = "idle";
    button.setAttribute("aria-label", IDLE_ARIA);
    button.title = "\u5728\u672C\u5730\u8F6C\u6210 GIF \u5E76\u81EA\u52A8\u4E0B\u8F7D\uFF08\u4E5F\u53EF\u4E0B\u8F7D\u539F MP4\uFF09";
    const arrow = document.createElement("span");
    arrow.className = "xgs-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "\u2193";
    const label = document.createElement("span");
    label.className = "xgs-label";
    label.textContent = IDLE_LABEL;
    button.append(arrow, label);
    shadow.appendChild(button);
    for (const type of ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "dblclick"]) {
      button.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
    }
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void handleSaveClick(record);
    });
    record.host = host;
    record.overlay = overlay;
    record.button = button;
    record.label = label;
    return overlay;
  }
  function setButtonState(record, state) {
    const { button, label } = record;
    if (!button || !label) return;
    button.dataset.state = state;
    if (state === "busy") {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.setAttribute("aria-label", "\u6B63\u5728\u6253\u5F00\u8F6C\u6362\u7A97\u53E3");
      label.textContent = "\u6B63\u5728\u6253\u5F00\u2026";
    } else if (state === "opened") {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.setAttribute("aria-label", "\u5DF2\u6253\u5F00\u8F6C\u6362\u7A97\u53E3");
      label.textContent = "\u5DF2\u6253\u5F00";
    } else {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.setAttribute("aria-label", IDLE_ARIA);
      label.textContent = IDLE_LABEL;
    }
  }
  function openFailedToast(responseError) {
    if (typeof responseError === "string" && responseError.trim()) return responseError.trim();
    return "\u6253\u5F00\u8F6C\u6362\u7A97\u53E3\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u91CD\u8BD5\u3002";
  }
  function setCaptureState(record, text) {
    const { button, label } = record;
    if (!button || !label) return;
    button.dataset.state = "capturing";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.setAttribute("aria-label", "\u6B63\u5728\u5F55\u5236\u89C6\u9891\u753B\u9762\u5E76\u8F6C\u4E3A GIF");
    label.textContent = text;
  }
  function triggerBlobDownload(blob, filename) {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    (document.body || document.documentElement).appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
      }
    }, 6e4);
  }
  async function openConverterFlow(record, mp4Url) {
    record.busy = true;
    if (record.cooldownTimer) {
      clearTimeout(record.cooldownTimer);
      record.cooldownTimer = 0;
    }
    setButtonState(record, "busy");
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: MSG_OPEN_CONVERTER, url: mp4Url });
    } catch (error) {
      const raw = String(error && error.message ? error.message : "");
      const detail = /Extension context invalidated/i.test(raw) ? "\u6269\u5C55\u521A\u521A\u66F4\u65B0\u6216\u91CD\u65B0\u52A0\u8F7D\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u518D\u8BD5\u3002" : openFailedToast("");
      showToast(detail, "error");
      record.busy = false;
      setButtonState(record, "idle");
      return;
    }
    if (!response || !response.ok) {
      showToast(openFailedToast(response && response.error), "error");
      record.busy = false;
      setButtonState(record, "idle");
      return;
    }
    setButtonState(record, "opened");
    showToast(
      response.focused ? "\u8F6C\u6362\u7A97\u53E3\u5DF2\u6253\u5F00\uFF0C\u5DF2\u5207\u6362\u5230\u4E4B\u524D\u7684\u7A97\u53E3\u3002" : "\u5DF2\u6253\u5F00\u8F6C\u6362\u7A97\u53E3\uFF0C\u5B8C\u6210\u540E\u4F1A\u81EA\u52A8\u4E0B\u8F7D GIF\u3002",
      "info"
    );
    record.cooldownTimer = window.setTimeout(() => {
      record.cooldownTimer = 0;
      record.busy = false;
      setButtonState(record, "idle");
    }, 1500);
  }
  async function runCaptureFlow(record) {
    const video = record.video;
    record.busy = true;
    if (record.cooldownTimer) {
      clearTimeout(record.cooldownTimer);
      record.cooldownTimer = 0;
    }
    setCaptureState(record, "\u51C6\u5907\u5F55\u5236\u2026");
    try {
      const result = await captureVideoToGif(video, {
        onProgress(progress) {
          if (!progress) return;
          if (progress.phase === "prepare") {
            setCaptureState(record, "\u51C6\u5907\u5F55\u5236\u2026");
            const seconds = Math.max(1, Math.ceil(progress.durationSec));
            showToast(
              `\u6B63\u5728\u5F55\u5236\u89C6\u9891\u753B\u9762\u8F6C GIF\uFF0C\u8BF7\u4FDD\u6301 X \u6807\u7B7E\u9875\u5728\u524D\u53F0\uFF08\u7EA6 ${seconds} \u79D2\uFF09\u2026`,
              "info",
              5e3
            );
          } else if (progress.phase === "recording") {
            setCaptureState(record, `\u5F55\u5236\u4E2D ${Math.round((progress.ratio || 0) * 100)}%`);
          } else if (progress.phase === "encoding") {
            setCaptureState(record, "\u8F6C GIF\u2026");
          }
        }
      });
      const blob = new Blob([result.bytes], { type: "image/gif" });
      const filename = gifFilename(/* @__PURE__ */ new Date());
      triggerBlobDownload(blob, filename);
      const truncatedNote = result.truncated ? `\uFF1B\u6E90\u89C6\u9891\u8D85\u8FC7 ${result.maxDurationSec} \u79D2\uFF0C\u5DF2\u622A\u53D6\u524D ${result.maxDurationSec} \u79D2` : "";
      showToast(
        `\u5DF2\u4FDD\u5B58 GIF\uFF1A${result.width}\xD7${result.height}\uFF0C${result.frameCount} \u5E27\uFF0C${formatBytes(result.bytes.byteLength)}\uFF0C${result.durationSec.toFixed(2)} \u79D2${truncatedNote}\u3002\u5DF2\u81EA\u52A8\u4E0B\u8F7D ${filename}\uFF08\u6D41\u5A92\u4F53/blob \u89C6\u9891\u6CA1\u6709\u539F MP4 \u53EF\u4E0B\u8F7D\uFF09\u3002`,
        "info",
        8e3
      );
    } catch (error) {
      const message = error && typeof error.message === "string" && error.message.trim() ? error.message.trim() : "\u622A\u5E27\u8F6C GIF \u5931\u8D25\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u91CD\u8BD5\u3002";
      console.warn("[X \u52A8\u56FE\u4FDD\u5B58\u5668] \u622A\u5E27\u8F6C GIF \u5931\u8D25\uFF1A", error);
      showToast(message, "error", 6e3);
    } finally {
      record.busy = false;
      setButtonState(record, "idle");
    }
  }
  async function handleSaveClick(record) {
    if (record.busy) return;
    const video = record.video;
    if (!video || !video.isConnected) return;
    let resources = [];
    try {
      resources = performance.getEntriesByType("resource");
    } catch {
      resources = [];
    }
    const route = chooseSaveRoute(video, { resources, seenAt: record.seenAt });
    if (route.mode === "converter") {
      await openConverterFlow(record, route.url);
      return;
    }
    await runCaptureFlow(record);
  }
  function scan() {
    if (!document.documentElement) return;
    const videos = Array.from(document.querySelectorAll("video")).filter(
      (v) => v instanceof HTMLVideoElement
    );
    const live = new Set(videos);
    for (const [video, record] of records) {
      if (!live.has(video) || !video.isConnected) {
        if (record.cooldownTimer) clearTimeout(record.cooldownTimer);
        if (record.overlay) record.overlay.remove();
        records.delete(video);
      }
    }
    const trackedOverlays = /* @__PURE__ */ new Set();
    for (const record of records.values()) {
      if (record.overlay) trackedOverlays.add(record.overlay);
    }
    for (const el of document.querySelectorAll(`[${OVERLAY_ATTR}]`)) {
      if (!trackedOverlays.has(el)) el.remove();
    }
    for (const video of videos) {
      let record = records.get(video);
      if (!record) {
        record = {
          video,
          seenAt: performance.now(),
          host: null,
          overlay: null,
          button: null,
          label: null,
          busy: false,
          cooldownTimer: 0
        };
        records.set(video, record);
      }
      const host = findMediaHost(video);
      if (!host) {
        if (record.overlay) record.overlay.remove();
        record.overlay = null;
        record.host = null;
        continue;
      }
      ensurePositioned(host);
      if (record.overlay && record.overlay.isConnected && record.host === host) {
        continue;
      }
      if (record.overlay) record.overlay.remove();
      for (const child of Array.from(host.children)) {
        if (child.hasAttribute(OVERLAY_ATTR)) child.remove();
      }
      host.appendChild(createOverlay(record, host));
    }
  }
  var debounceTimer = 0;
  function scheduleScan(delay = 120) {
    if (debounceTimer) return;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = 0;
      scan();
    }, delay);
  }
  function start() {
    scan();
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "childList" && (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0)) {
          scheduleScan();
          return;
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener("scroll", () => scheduleScan(150), { passive: true, capture: true });
    window.addEventListener("popstate", () => scheduleScan(60));
    window.addEventListener("hashchange", () => scheduleScan(60));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) scheduleScan(60);
    });
    window.setInterval(() => {
      if (!document.hidden) scan();
    }, 2e3);
  }
  if (document.documentElement) {
    start();
  } else {
    window.addEventListener("DOMContentLoaded", start, { once: true });
  }
})();
