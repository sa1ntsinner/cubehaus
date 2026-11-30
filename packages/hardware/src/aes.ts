/**
 * AES-128 on single 16-byte blocks (FIPS-197), for the QiYi timer's ECB frames. WebCrypto
 * offers no ECB mode. The S-box is computed from its definition (the multiplicative
 * inverse in GF(2^8), then the affine map) instead of being typed in.
 */
function xtime(a: number): number {
  return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
}

function multiply(a: number, b: number): number {
  let product = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) product ^= a;
    a = xtime(a);
    b >>= 1;
  }
  return product;
}

const SBOX = new Uint8Array(256);
const INVERSE_SBOX = new Uint8Array(256);
for (let x = 0; x < 256; x++) {
  let inverse = 0;
  if (x !== 0)
    for (let y = 1; y < 256; y++)
      if (multiply(x, y) === 1) {
        inverse = y;
        break;
      }
  let s = inverse;
  for (let i = 1; i <= 4; i++)
    s ^= ((inverse << i) | (inverse >> (8 - i))) & 0xff;
  s ^= 0x63;
  SBOX[x] = s;
  INVERSE_SBOX[s] = x;
}

function expandKey(key: ArrayLike<number>): Uint8Array {
  if (key.length !== 16) throw new Error("AES-128 needs a 16-byte key");
  const words = new Uint8Array(176);
  for (let i = 0; i < 16; i++) words[i] = key[i] ?? 0;
  let rcon = 1;
  for (let i = 16; i < 176; i += 4) {
    let t = [words[i - 4], words[i - 3], words[i - 2], words[i - 1]].map(
      (v) => v ?? 0,
    );
    if (i % 16 === 0) {
      t = [t[1], t[2], t[3], t[0]].map((v) => SBOX[v ?? 0] ?? 0);
      t[0] = (t[0] ?? 0) ^ rcon;
      rcon = xtime(rcon);
    }
    for (let j = 0; j < 4; j++)
      words[i + j] = (words[i + j - 16] ?? 0) ^ (t[j] ?? 0);
  }
  return words;
}

function addRoundKey(state: Uint8Array, keys: Uint8Array, round: number) {
  for (let i = 0; i < 16; i++)
    state[i] = (state[i] ?? 0) ^ (keys[round * 16 + i] ?? 0);
}

function shiftRows(state: Uint8Array, inverse: boolean) {
  const copy = state.slice();
  for (let row = 1; row < 4; row++)
    for (let col = 0; col < 4; col++) {
      const from = inverse ? (col - row + 4) % 4 : (col + row) % 4;
      state[col * 4 + row] = copy[from * 4 + row] ?? 0;
    }
}

function mixColumns(state: Uint8Array, inverse: boolean) {
  const m = inverse ? [14, 11, 13, 9] : [2, 3, 1, 1];
  for (let col = 0; col < 4; col++) {
    const c = [0, 1, 2, 3].map((r) => state[col * 4 + r] ?? 0);
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v ^= multiply(c[(r + k) % 4] ?? 0, m[k] ?? 0);
      state[col * 4 + r] = v;
    }
  }
}

export class Aes128 {
  private readonly keys: Uint8Array;
  constructor(key: ArrayLike<number>) {
    this.keys = expandKey(key);
  }

  encrypt(block: ArrayLike<number>): Uint8Array {
    const state = Uint8Array.from(block);
    addRoundKey(state, this.keys, 0);
    for (let round = 1; round <= 10; round++) {
      for (let i = 0; i < 16; i++) state[i] = SBOX[state[i] ?? 0] ?? 0;
      shiftRows(state, false);
      if (round < 10) mixColumns(state, false);
      addRoundKey(state, this.keys, round);
    }
    return state;
  }

  decrypt(block: ArrayLike<number>): Uint8Array {
    const state = Uint8Array.from(block);
    addRoundKey(state, this.keys, 10);
    for (let round = 9; round >= 0; round--) {
      shiftRows(state, true);
      for (let i = 0; i < 16; i++) state[i] = INVERSE_SBOX[state[i] ?? 0] ?? 0;
      addRoundKey(state, this.keys, round);
      if (round > 0) mixColumns(state, true);
    }
    return state;
  }
}
