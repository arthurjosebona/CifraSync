/** Escreve um PDF de páginas A4 em que cada página é uma imagem em tons de cinza. */

/** A4 em pontos (1/72 de polegada). */
const A4 = { width: 595.28, height: 841.89 };

export interface PdfPage {
  width: number;
  height: number;
  /** Um byte por ponto, da esquerda para a direita e de cima para baixo. */
  gray: Uint8Array<ArrayBuffer>;
}

/** Texto em UTF-16, para o título aceitar acentos. */
const hexText = (s: string) =>
  `<FEFF${[...Array(s.length).keys()]
    .map((i) => s.charCodeAt(i).toString(16).padStart(4, '0'))
    .join('')
    .toUpperCase()}>`;

async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Recebe as páginas uma a uma: cada imagem é comprimida e solta antes da próxima. */
export async function buildPdf(title: string, pages: Iterable<PdfPage>): Promise<Blob> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (part: string | Uint8Array<ArrayBuffer>) => {
    const bytes = typeof part === 'string' ? new TextEncoder().encode(part) : part;
    chunks.push(bytes);
    size += bytes.length;
  };
  const object = (id: number, dict: string, stream?: Uint8Array<ArrayBuffer>) => {
    offsets[id] = size;
    put(`${id} 0 obj\n${dict}\n`);
    if (stream) {
      put('stream\n');
      put(stream);
      put('\nendstream\n');
    }
    put('endobj\n');
  };

  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // marca o arquivo como binário
  // 1 = catálogo, 2 = lista de páginas, 3 = informações; depois, três objetos por página
  let next = 4;
  const kids: number[] = [];
  for (const page of pages) {
    const [pageId, contentId, imageId] = [next, next + 1, next + 2];
    next += 3;
    kids.push(pageId);
    const image = await deflate(page.gray);
    const draw = `q ${A4.width} 0 0 ${A4.height} 0 0 cm /I Do Q`;
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] ` +
        `/Resources << /XObject << /I ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    object(contentId, `<< /Length ${draw.length} >>`, new TextEncoder().encode(draw));
    object(
      imageId,
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.length} >>`,
      image,
    );
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(
    2,
    `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`,
  );
  object(3, `<< /Title ${hexText(title)} /Producer (CifraSync) >>`);

  const xref = size;
  put(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let id = 1; id < next; id++) put(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${next} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
