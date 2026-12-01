import { describe, it, expect } from 'vitest';
import {
  listZipEntries,
  hwpxSectionXmlToText,
  extractHwpxText,
  extractZipCandidateFiles
} from './archiveAndHwpReader';

/**
 * Pure-JS helper to build a valid uncompressed (STORE, method 0) ZIP archive
 * in an ArrayBuffer for deterministic unit testing.
 */
function buildTestZip(entries) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBytes = enc.encode(name);
    const dataBytes = typeof content === 'string' ? enc.encode(content) : new Uint8Array(content);

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true);
    lhv.setUint16(4, 20, true);
    lhv.setUint16(8, 0, true); // STORE
    lhv.setUint32(18, dataBytes.length, true);
    lhv.setUint32(22, dataBytes.length, true);
    lhv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const chv = new DataView(ch.buffer);
    chv.setUint32(0, 0x02014b50, true);
    chv.setUint16(4, 20, true);
    chv.setUint16(6, 20, true);
    chv.setUint16(10, 0, true); // STORE
    chv.setUint32(20, dataBytes.length, true);
    chv.setUint32(24, dataBytes.length, true);
    chv.setUint16(28, nameBytes.length, true);
    chv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    localParts.push(lh, dataBytes);
    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out.buffer;
}

describe('archiveAndHwpReader (ZIP 일괄 압축 해제 및 한글 HWPX 파싱)', () => {
  it('ZIP 아카이브의 엔트리를 정상 파싱하고 __MACOSX 숨김 파일을 제외한다', async () => {
    const zipBuf = buildTestZip([
      { name: '김지원_이력서.txt', content: '성운이엔지 PLC 설비 제어 5년 경력 지원서입니다.' },
      { name: '__MACOSX/._김지원_이력서.txt', content: 'junk' },
      { name: '이철수_자소서.txt', content: '품질 관리 및 공정 개선으로 불량률 18%를 절감했습니다.' }
    ]);

    const entries = await listZipEntries(zipBuf);
    expect(entries).toHaveLength(3);

    const extracted = await extractZipCandidateFiles(zipBuf);
    expect(extracted).toHaveLength(2);
    expect(extracted.map((f) => f.name)).toEqual(['김지원_이력서.txt', '이철수_자소서.txt']);
  });

  it('HWPX 섹션 XML에서 한글 본문 텍스트를 정확히 추출한다', () => {
    const xml = `
      <hs:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
        <hp:p><hp:run><hp:t>지원동기: 성운이엔지의 설비 자동화 기술에 기여하겠습니다.</hp:t></hp:run></hp:p>
        <hp:p><hp:run><hp:t>주요 성과: 공정 사이클 타임 22% 단축 &amp; 안전사고 0건 달성</hp:t></hp:run></hp:p>
      </hs:sec>
    `;
    const text = hwpxSectionXmlToText(xml);
    expect(text).toContain('성운이엔지의 설비 자동화 기술');
    expect(text).toContain('단축 & 안전사고 0건');
  });

  it('실제 HWPX(ZIP 구조) 파일에서 Contents/section0.xml 텍스트를 추출한다', async () => {
    const hwpxBuf = buildTestZip([
      {
        name: 'Contents/section0.xml',
        content: '<hs:sec><hp:p><hp:t>한글 HWPX 자기소개서 본문 테스트입니다.</hp:t></hp:p></hs:sec>'
      }
    ]);
    const text = await extractHwpxText(hwpxBuf);
    expect(text).toContain('한글 HWPX 자기소개서 본문 테스트입니다.');
  });
});
