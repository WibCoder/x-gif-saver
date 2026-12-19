import { createFile, DataStream, MP4BoxBuffer } from 'mp4box';
import { transcodeError } from './errors.js';

/**
 * Extract the AVC decoder configuration record (avcC box payload) from the sample entry.
 * @param {any} file mp4box file
 * @param {number} trackId
 * @returns {Uint8Array | null}
 */
function extractAvcCDescription(file, trackId) {
  try {
    const track = file.getTrackById(trackId);
    const entries = track?.mdia?.minf?.stbl?.stsd?.entries || [];
    for (const entry of entries) {
      const avcC = entry?.avcC;
      if (!avcC) continue;
      const stream = new DataStream(undefined, 0, DataStream.BIG_ENDIAN);
      avcC.write(stream);
      const written = Number(stream.position);
      const declared = Number(avcC.size);
      const totalSize = Number.isFinite(declared) && declared > 8 ? Math.min(declared, written || declared) : written;
      if (!(totalSize > 8)) continue;
      // The first 8 bytes are the box size + "avcC" fourcc; VideoDecoder wants only the payload.
      const view = new Uint8Array(stream.buffer, 8, totalSize - 8);
      return view.slice();
    }
  } catch {
    // Some codecs (e.g. avc3 with in-band parameter sets) may not carry avcC; let WebCodecs decide.
  }
  return null;
}

function codecPriority(track) {
  const codec = String(track?.codec || '').toLowerCase();
  if (codec.startsWith('avc1') || codec.startsWith('avc3')) return 0;
  return 1;
}

/**
 * Demux an MP4 into encoded H.264 samples for WebCodecs VideoDecoder.
 * Works in the browser and in Node (mp4box.js is pure JavaScript) so it can be unit tested.
 * Audio tracks are ignored.
 *
 * @param {ArrayBuffer | ArrayBufferView} input
 * @returns {Promise<{
 *   codec: string,
 *   codedWidth: number,
 *   codedHeight: number,
 *   width: number,
 *   height: number,
 *   timescale: number,
 *   durationSec: number,
 *   description: Uint8Array | null,
 *   samples: Array<{ data: Uint8Array, cts: number, dts: number, duration: number, isSync: boolean, timescale: number }>,
 * }>}
 */
export function demuxMp4Video(input) {
  return new Promise((resolve, reject) => {
    let arrayBuffer = input;
    if (ArrayBuffer.isView(arrayBuffer)) {
      arrayBuffer = arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength);
    }
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 16) {
      reject(transcodeError('MP4_PARSE', '读取 MP4 失败：文件为空或内容不完整。'));
      return;
    }

    let file;
    try {
      file = createFile(true);
    } catch (error) {
      reject(transcodeError('MP4_PARSE', '读取 MP4 失败：无法初始化 MP4 解析器。', error));
      return;
    }

    /** @type {any} */
    let movie = null;
    /** @type {any} */
    let selectedTrack = null;
    /** @type {Uint8Array | null} */
    let description = null;
    /** @type {any[]} */
    const rawSamples = [];
    /** @type {Error | null} */
    let parseError = null;

    file.onError = (module, message) => {
      parseError = transcodeError(
        'MP4_PARSE',
        `读取 MP4 失败：文件可能已损坏（${module || '解析器'}：${message || '未知错误'}）。`
      );
    };

    file.onReady = (info) => {
      movie = info;
      const tracks = Array.isArray(info.videoTracks) ? info.videoTracks.slice() : [];
      if (tracks.length === 0) return;
      tracks.sort((a, b) => codecPriority(a) - codecPriority(b));
      selectedTrack = tracks[0];
      description = extractAvcCDescription(file, selectedTrack.id);
      file.setExtractionOptions(selectedTrack.id, null, { nbSamples: 1000 });
      file.start();
    };

    file.onSamples = (id, _user, samples) => {
      if (!selectedTrack || id !== selectedTrack.id || !Array.isArray(samples)) return;
      for (const sample of samples) rawSamples.push(sample);
    };

    try {
      const boxBuffer = MP4BoxBuffer.fromArrayBuffer(arrayBuffer, 0);
      // "true" marks this as the last buffer, so all samples are extracted immediately.
      file.appendBuffer(boxBuffer, true);
      file.flush();
    } catch (error) {
      reject(transcodeError('MP4_PARSE', '读取 MP4 失败：文件可能已损坏或不是有效的 MP4。', error));
      return;
    }

    if (parseError) {
      reject(parseError);
      return;
    }
    if (!movie) {
      reject(transcodeError('MP4_PARSE', '读取 MP4 失败：文件可能已损坏或不是有效的 MP4。'));
      return;
    }
    if (!selectedTrack) {
      reject(transcodeError('NO_VIDEO_TRACK', '没有找到视频轨道：这个文件不是有效的 MP4，或只包含音频。'));
      return;
    }

    const trackTimescale = Number(selectedTrack.timescale) || Number(movie.timescale) || 1;
    const samples = [];
    for (const sample of rawSamples) {
      if (!sample || !sample.data || !sample.data.byteLength) continue;
      const sampleTimescale = Number(sample.timescale) || trackTimescale;
      samples.push({
        data: sample.data instanceof Uint8Array ? sample.data : new Uint8Array(sample.data),
        cts: Number(sample.cts) || 0,
        dts: Number(sample.dts) || 0,
        duration: Number(sample.duration) || 0,
        isSync: Boolean(sample.is_sync),
        timescale: sampleTimescale,
      });
    }
    if (samples.length === 0) {
      reject(transcodeError('NO_SAMPLES', 'MP4 里没有找到可解码的视频样本。'));
      return;
    }

    // Prefer the movie-header presentation duration (edit-list aware, e.g. 3.000s), then the
    // track's movie duration, then the raw track duration, then the sample range.
    const movieTimescale = Number(movie.timescale) || 1000;
    let durationSec = 0;
    if (Number.isFinite(Number(movie.duration)) && Number(movie.duration) > 0) {
      durationSec = Number(movie.duration) / movieTimescale;
    }
    if (!(durationSec > 0) && Number(selectedTrack.movie_duration) > 0) {
      durationSec = Number(selectedTrack.movie_duration) / movieTimescale;
    }
    if (!(durationSec > 0) && Number(selectedTrack.duration) > 0) {
      durationSec = Number(selectedTrack.duration) / trackTimescale;
    }
    if (!(durationSec > 0)) {
      // Fallback: derive duration from sample presentation ranges.
      let minStart = Infinity;
      let maxEnd = 0;
      for (const sample of samples) {
        const start = sample.cts / sample.timescale;
        const end = (sample.cts + sample.duration) / sample.timescale;
        if (start < minStart) minStart = start;
        if (end > maxEnd) maxEnd = end;
      }
      if (Number.isFinite(minStart)) durationSec = Math.max(0, maxEnd - minStart);
    }

    const codedWidth =
      Number(selectedTrack.video?.width) || Number(selectedTrack.track_width) || Number(selectedTrack.width) || 0;
    const codedHeight =
      Number(selectedTrack.video?.height) || Number(selectedTrack.track_height) || Number(selectedTrack.height) || 0;
    if (!(codedWidth > 0 && codedHeight > 0)) {
      reject(transcodeError('MP4_PARSE', '读取 MP4 失败：没有找到有效的视频尺寸信息。'));
      return;
    }

    resolve({
      codec: String(selectedTrack.codec || ''),
      codedWidth,
      codedHeight,
      width: codedWidth,
      height: codedHeight,
      timescale: trackTimescale,
      durationSec,
      description,
      samples,
    });
  });
}
