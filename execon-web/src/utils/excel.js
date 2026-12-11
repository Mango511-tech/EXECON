/*
  Genera y descarga un archivo .xlsx real sin librerías: un .xlsx es un ZIP con XML.
  Solo lo necesario: una hoja, encabezado en negritas y fijo, filtro automático,
  números como números. Se importa con import() para no cargarlo hasta exportar.
*/
const codificar = (texto) => new TextEncoder().encode(texto);

const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ZIP sin compresión. archivos: [[ruta, texto]]
function crearZip(archivos) {
  const partes = [];
  const directorio = [];
  let posicion = 0;
  archivos.forEach(([ruta, texto]) => {
    const nombre = codificar(ruta);
    const datos = codificar(texto);
    // Campos comunes al encabezado local y al del directorio
    const comun = new DataView(new ArrayBuffer(26));
    comun.setUint16(0, 20, true); // versión
    comun.setUint16(2, 0x0800, true); // nombres en UTF-8
    comun.setUint16(8, 0x21, true); // fecha DOS 1980-01-01
    comun.setUint32(10, crc32(datos), true);
    comun.setUint32(14, datos.length, true);
    comun.setUint32(18, datos.length, true);
    comun.setUint16(22, nombre.length, true);
    const campos = new Uint8Array(comun.buffer);

    partes.push(new Uint8Array([0x50, 0x4b, 3, 4]), campos, nombre, datos);

    const fin = new DataView(new ArrayBuffer(14)); // comentario, disco y atributos en 0
    fin.setUint32(10, posicion, true);
    directorio.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), campos, new Uint8Array(fin.buffer), nombre);
    posicion += 30 + nombre.length + datos.length;
  });
  const tamano = directorio.reduce((s, p) => s + p.length, 0);
  const cierre = new DataView(new ArrayBuffer(22));
  cierre.setUint32(0, 0x06054b50, true);
  cierre.setUint16(8, archivos.length, true);
  cierre.setUint16(10, archivos.length, true);
  cierre.setUint32(12, tamano, true);
  cierre.setUint32(16, posicion, true);
  return [...partes, ...directorio, new Uint8Array(cierre.buffer)];
}

// Sin los caracteres de control que XML no admite
const limpio = (v) => Array.from(String(v)).filter((ch) => ch >= ' ' || ch === '\n' || ch === '\t').join('');
const escapar = (v) => limpio(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function letraColumna(i) {
  return i < 26 ? String.fromCharCode(65 + i) : letraColumna(Math.floor(i / 26) - 1) + letraColumna(i % 26);
}

function celda(valor, columna, fila) {
  if (valor == null || valor === '') return '';
  const ref = `${letraColumna(columna)}${fila}`;
  const estilo = fila === 1 ? ' s="1"' : '';
  if (typeof valor === 'number' && Number.isFinite(valor)) return `<c r="${ref}"${estilo}><v>${valor}</v></c>`;
  return `<c r="${ref}"${estilo} t="inlineStr"><is><t xml:space="preserve">${escapar(valor)}</t></is></c>`;
}

export function crearExcel(hoja, encabezados, filas) {
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const P = 'http://schemas.openxmlformats.org/package/2006';
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const todas = [encabezados, ...filas];
  const rango = `A1:${letraColumna(encabezados.length - 1)}${todas.length}`;
  const anchos = encabezados.map((_, i) => Math.min(50, Math.max(10, ...todas.map((f) => String(f[i] ?? '').length + 2))));

  const partes = crearZip([
    ['[Content_Types].xml', `${XML}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${T}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="${escapar(hoja)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${XML}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF003359"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0" xfId="0"/><xf fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${XML}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${todas.map((f, n) => `<row r="${n + 1}">${f.map((v, i) => celda(v, i, n + 1)).join('')}</row>`).join('')}</sheetData><autoFilter ref="${rango}"/></worksheet>`],
  ]);
  return new Blob(partes, { type: `${T}.sheet` });
}

export function descargarExcel(nombre, hoja, encabezados, filas) {
  const url = URL.createObjectURL(crearExcel(hoja, encabezados, filas));
  const link = document.createElement('a');
  link.href = url;
  link.download = nombre;
  link.click();
  URL.revokeObjectURL(url);
}
