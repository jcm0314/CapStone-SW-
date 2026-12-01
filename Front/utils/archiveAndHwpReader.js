/**
 * Zero-dependency ZIP Archive & Korean Hangul (.hwpx / .hwp) Text Extractor
 * Supports Saramin/JobKorea bulk .zip archives and Korean .hwpx XML documents in the browser.
 */

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

const XML_ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };
const SUPPORTED_INNER_EXT = new Set(['pdf', 'docx', 'hwpx', 'hwp', 'txt', 'md']);

async function inflateRawBytes(data) {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error('이 환경에서는 압축 해제(DecompressionStream)를 지원하지 않습니다.');
}

/**
 * Reads all entries from a ZIP Uint8Array without external libraries.
 * Returns [{ name, method, data }] where data is compressed bytes.
 */
export function listZipEntries(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i -= 1) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('유효한 ZIP/HWPX 형식이 아닙니다.');

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries = [];

  for (let n = 0; n < count; n += 1) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== SIG_CENTRAL) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));

    if (!name.endsWith('/') && localOffset + 30 <= bytes.length && view.getUint32(localOffset, true) === SIG_LOCAL) {
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      if (start + compSize <= bytes.length) {
        entries.push({ name, method, data: bytes.subarray(start, start + compSize) });
      }
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function decodeZipEntry(entry) {
  if (entry.method === 0) return entry.data;
  if (entry.method === 8) return inflateRawBytes(entry.data);
  return null;
}

/** HWPX section XML -> readable paragraph text */
export function hwpxSectionXmlToText(xml) {
  return String(xml || '')
    .replace(/<hp:tab[^>]*\/>/g, '\t')
    .replace(/<hp:lineBreak[^>]*\/>/g, '\n')
    .replace(/<\/hp:p>/g, '\n')
    .replace(/<hp:t(?:\s[^>]*)?>([^<]*)<\/hp:t>/g, '\u0000$1\u0000')
    .replace(/<[^>]+>/g, '')
    .replace(/\u0000/g, '')
    .replace(/&(lt|gt|amp|quot|apos);/g, (m) => XML_ENTITIES[m])
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts text from a Korean Hangul .hwpx ArrayBuffer (Contents/section0.xml, section1.xml, ...)
 */
export async function extractHwpxText(arrayBuffer) {
  try {
    const entries = listZipEntries(new Uint8Array(arrayBuffer));
    const sectionEntries = entries
      .filter((e) => /^Contents\/section\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (sectionEntries.length === 0) return '';
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const parts = [];
    for (const entry of sectionEntries) {
      const bytes = await decodeZipEntry(entry);
      if (bytes) {
        const text = hwpxSectionXmlToText(decoder.decode(bytes));
        if (text) parts.push(text);
      }
    }
    return parts.join('\n\n').trim();
  } catch (err) {
    console.warn('hwpx 본문 추출 실패:', err);
    return '';
  }
}

/**
 * Best-effort UTF-16LE preview text extractor for legacy binary .hwp (OLE2) files.
 * Extracts Korean/ASCII preview runs stored in PrvText or uncompressed streams.
 */
export function extractLegacyHwpText(arrayBuffer) {
  try {
    const decoder = new TextDecoder('utf-16le', { fatal: false });
    const decoded = decoder.decode(arrayBuffer);
    const matches = decoded.match(/[가-힣][가-힣a-zA-Z0-9\s.,!?()/:%\-]{12,}/g) || [];
    const cleaned = matches
      .map((chunk) => chunk.replace(/\s+/g, ' ').trim())
      .filter((chunk) => chunk.length >= 15 && !/Root Entry|FileHeader|BodyText|DocInfo/i.test(chunk));
    const joined = Array.from(new Set(cleaned)).join('\n').trim();
    return joined.length >= 25 ? joined : '';
  } catch {
    return '';
  }
}

/**
 * Unpacks a bulk .zip archive (e.g., Saramin/JobKorea export) into File objects for batch parsing.
 */
export async function extractZipCandidateFiles(arrayBuffer, maxFiles = 100) {
  const entries = listZipEntries(new Uint8Array(arrayBuffer));
  const files = [];

  for (const entry of entries) {
    if (files.length >= maxFiles) break;
    const baseName = entry.name.split('/').pop() || '';
    if (!baseName || baseName.startsWith('.') || entry.name.includes('__MACOSX/')) continue;
    const ext = baseName.split('.').pop()?.toLowerCase() || '';
    if (!SUPPORTED_INNER_EXT.has(ext)) continue;

    try {
      const bytes = await decodeZipEntry(entry);
      if (!bytes || bytes.length === 0) continue;
      if (typeof File !== 'undefined') {
        files.push(new File([bytes], baseName));
      } else {
        files.push({
          name: baseName,
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        });
      }
    } catch {
      // skip corrupted inner entry
    }
  }
  return files;
}
