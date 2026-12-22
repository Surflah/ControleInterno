/**
 * Gerador ZIP Store (sem compressão, zero dependências externas) com CRC32 padrão.
 * Ideal para empacotar a extensão do Chrome pré-configurada no servidor.
 */

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function criarZipStore(
  arquivos: Array<{ nome: string; conteudo: Buffer }>
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const arquivo of arquivos) {
    const nomeBuf = Buffer.from(arquivo.nome.replace(/^\/+/, ''), 'utf8');
    const data = arquivo.conteudo;
    const crc = crc32(data);
    const size = data.length;

    // Local File Header (30 bytes + nome)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // assinatura
    local.writeUInt16LE(20, 4); // versão necessária (2.0)
    local.writeUInt16LE(0x0800, 6); // flag UTF-8
    local.writeUInt16LE(0, 8); // método: 0 (store)
    local.writeUInt16LE(0, 10); // hora
    local.writeUInt16LE(0, 12); // data
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len

    localParts.push(local, nomeBuf, data);

    // Central Directory Header (46 bytes + nome)
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // assinatura
    central.writeUInt16LE(20, 4); // versão criada por
    central.writeUInt16LE(20, 6); // versão necessária
    central.writeUInt16LE(0x0800, 8); // flag UTF-8
    central.writeUInt16LE(0, 10); // método: 0 (store)
    central.writeUInt16LE(0, 12); // hora
    central.writeUInt16LE(0, 14); // data
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nomeBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk number start
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42); // relative offset

    centralParts.push(central, nomeBuf);
    offset += local.length + nomeBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // End of Central Directory
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(arquivos.length, 8);
  end.writeUInt16LE(arquivos.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, end]);
}
