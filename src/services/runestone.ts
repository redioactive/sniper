const TAGS = {
  MINT: 20,
};

const hexToBytes = (value: string) => {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < value.length; index += 2) {
    bytes[index / 2] = Number.parseInt(value.slice(index, index + 2), 16);
  }
  return bytes;
};

const readLeb128 = (bytes: Uint8Array, startIndex: number) => {
  let result = 0;
  let shift = 0;
  let index = startIndex;
  let byte: number;

  do {
    byte = bytes[index] ?? 0;
    result |= (byte & 0x7f) << shift;
    shift += 7;
    index += 1;
  } while (byte >= 0x80 && index < bytes.length);

  return { value: result, nextIndex: index };
};

export const decodeRunestoneMint = (scriptPubkey?: string) => {
  if (!scriptPubkey) return null;
  const bytes = hexToBytes(scriptPubkey);
  if (!bytes.length || bytes[0] !== 0x6a) return null;

  let index = 1;
  if (bytes[index] !== 0x5d) {
    const pushLength = bytes[index];
    if (!pushLength || pushLength < 1) return null;
    index += 1;
    if (bytes[index] !== 0x5d) return null;
  }

  index += 1;
  while (index < bytes.length) {
    const tag = bytes[index];
    index += 1;

    if (tag !== TAGS.MINT) continue;

    const block = readLeb128(bytes, index);
    index = block.nextIndex;
    if (bytes[index] !== TAGS.MINT) return null;
    index += 1;
    const tx = readLeb128(bytes, index);
    return `${block.value}:${tx.value}`;
  }

  return null;
};
