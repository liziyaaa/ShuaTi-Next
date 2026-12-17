// Minimal XLSX reader. Only local worksheet data, no formulas, macros or external entities.
const decode = (b) => new TextDecoder().decode(b);
const bad = (message) => {
  throw Error(message || "工作簿已损坏，请用 Excel 另存为 .xlsx 后重试");
};
async function archive(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()),
    v = new DataView(bytes.buffer);
  const word = (i) => v.getUint16(i, true),
    long = (i) => v.getUint32(i, true);
  let end = bytes.length - 22;
  while (end >= 0 && long(end) !== 0x06054b50) end--;
  if (end < 0 || word(end + 10) > 1500) bad();
  const files = new Map();
  let budget = 32 * 1024 * 1024;
  for (let i = 0, p = long(end + 16); i < word(end + 10); i++) {
    if (long(p) !== 0x02014b50 || word(p + 8) & 1) bad();
    const checksum = long(p + 16),
      method = word(p + 10),
      n = long(p + 20),
      size = long(p + 24),
      len = word(p + 28),
      o = long(p + 42);
    const name = decode(bytes.subarray(p + 46, p + 46 + len)),
      offset = o + 30 + word(o + 26) + word(o + 28);
    files.set(name, async () => {
      if ((budget -= size) < 0) bad("解压内容过大，请拆分工作表");
      let stream = new Blob([bytes.subarray(offset, offset + n)]).stream();
      if (method === 8)
        stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
      else if (method !== 0) bad();
      const reader = stream.getReader(),
        buffer = new Uint8Array(size);
      let written = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (written + value.length > size) {
          reader.cancel();
          bad();
        }
        buffer.set(value, written);
        written += value.length;
      }
      let crc = -1;
      for (const b of buffer) {
        crc ^= b;
        for (let j = 0; j < 8; j++)
          crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      if (written !== size || ~crc >>> 0 !== checksum) bad();
      const xml = decode(buffer);
      if (/<!DOCTYPE/i.test(xml)) bad();
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      if (doc.querySelector("parsererror")) bad();
      return doc;
    });
    p += 46 + len + word(p + 30) + word(p + 32);
  }
  return files;
}
const nodes = (doc, name) => [...doc.getElementsByTagNameNS("*", name)];
const strings = (el) =>
  nodes(el, "t")
    .map((t) => t.textContent)
    .join("");
export async function sheets(file) {
  const f = await archive(file);
  const xml = async (name) => (f.has(name) ? await f.get(name)() : bad());
  const rel = new Map(
    nodes(await xml("xl/_rels/workbook.xml.rels"), "Relationship").map((el) => [
      el.getAttribute("Id"),
      el.getAttribute("Target"),
    ]),
  );
  const dict = f.has("xl/sharedStrings.xml")
    ? nodes(await xml("xl/sharedStrings.xml"), "si").map(strings)
    : [];
  const result = [];
  for (const sheet of nodes(await xml("xl/workbook.xml"), "sheet")) {
    const target = rel.get(sheet.getAttribute("r:id"));
    if (!target || !target.includes("worksheets/")) continue;
    const doc = await xml(
      target.startsWith("/") ? target.slice(1) : "xl/" + target,
    );
    const rows = nodes(doc, "row")
      .map((r, i) => {
        const cells = Array(10).fill("");
        for (const c of nodes(r, "c")) {
          const m = /^([A-J])\d+$/.exec(c.getAttribute("r"));
          if (!m) continue;
          const t = c.getAttribute("t"),
            v = nodes(c, "v")[0]?.textContent || "";
          cells[m[1].charCodeAt() - 65] =
            nodes(c, "f").length || t === "e"
              ? null
              : t === "s"
                ? dict[+v]
                : t === "inlineStr"
                  ? strings(c)
                  : t === "b"
                    ? v === "1"
                      ? "TRUE"
                      : "FALSE"
                    : v;
        }
        return { cells, line: +r.getAttribute("r") || i + 1 };
      })
      .filter((r) => r.cells.some((x) => x !== ""));
    result.push({ title: sheet.getAttribute("name"), rows });
  }
  return result;
}
