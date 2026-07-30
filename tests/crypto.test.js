import { describe, it, expect } from './harness.js';
import {
  CIPHER_PREFIX,
  CryptoError,
  PLAIN_PREFIX,
  createCipher,
  createMemoryKeyStore,
  decryptString,
  encryptString,
  fromBase64,
  generateKey,
  getOrCreateKey,
  hasWebCrypto,
  isCipherText,
  isPlainText,
  toBase64,
  unwrapPlain,
  wrapPlain,
} from '../src/store/crypto.js';

/** WebCrypto が無い環境ではテストの意味が無いので、はっきり落とす */
function requireWebCrypto() {
  if (!hasWebCrypto()) {
    throw new Error(
      'WebCrypto が使えません。file:// ではなく http://localhost/ でテストを開いてください。'
    );
  }
}

describe('crypto: Base64', () => {
  it('往復する', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual([0, 1, 2, 250, 255]);
  });

  it('空でも往復する', () => {
    expect(toBase64(new Uint8Array(0))).toBe('');
    expect(fromBase64('')).toHaveLength(0);
  });

  it('大きい配列でも往復する', () => {
    const bytes = new Uint8Array(100000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
    const back = fromBase64(toBase64(bytes));
    expect(back).toHaveLength(bytes.length);
    expect(back[99999]).toBe(bytes[99999]);
  });
});

describe('crypto: 鍵', () => {
  it('鍵は AES-GCM 256bit で作られる', async () => {
    requireWebCrypto();
    const key = await generateKey();
    expect(key.algorithm.name).toBe('AES-GCM');
    expect(key.algorithm.length).toBe(256);
  });

  it('鍵は取り出せない（extractable=false）', async () => {
    requireWebCrypto();
    const key = await generateKey();
    expect(key.extractable).toBeFalsy();
    await expect(crypto.subtle.exportKey('raw', key)).toReject();
  });

  it('鍵の用途は暗号化と復号だけ', async () => {
    requireWebCrypto();
    const key = await generateKey();
    expect([...key.usages].sort()).toEqual(['decrypt', 'encrypt']);
  });

  it('getOrCreateKey は無ければ作って保存する', async () => {
    requireWebCrypto();
    const store = createMemoryKeyStore();
    expect(await store.get()).toBeNull();
    const key = await getOrCreateKey(store);
    expect(await store.get()).toBe(key);
  });

  it('getOrCreateKey は 2 回目は同じ鍵を返す', async () => {
    requireWebCrypto();
    const store = createMemoryKeyStore();
    const first = await getOrCreateKey(store);
    const second = await getOrCreateKey(store);
    expect(second).toBe(first);
  });

  it('鍵置き場を消すと次は新しい鍵になる', async () => {
    requireWebCrypto();
    const store = createMemoryKeyStore();
    const first = await getOrCreateKey(store);
    await store.clear();
    const second = await getOrCreateKey(store);
    expect(second === first).toBeFalsy();
  });
});

describe('crypto: 暗号化と復号', () => {
  it('往復する', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const payload = await encryptString('ようちえん', key);
    expect(await decryptString(payload, key)).toBe('ようちえん');
  });

  it('日本語と絵文字が壊れない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const text = 'ようちえん🏫 ピアノ🎹 👨‍👩‍👧 改行\nタブ\t"引用"';
    expect(await decryptString(await encryptString(text, key), key)).toBe(text);
  });

  it('空文字も往復する', async () => {
    requireWebCrypto();
    const key = await generateKey();
    expect(await decryptString(await encryptString('', key), key)).toBe('');
  });

  it('長い文字列も往復する', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const text = 'あ'.repeat(50000);
    expect(await decryptString(await encryptString(text, key), key)).toBe(text);
  });

  it('暗号文には接頭辞が付く', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const payload = await encryptString('x', key);
    expect(payload.startsWith(CIPHER_PREFIX)).toBeTruthy();
    expect(isCipherText(payload)).toBeTruthy();
  });

  it('同じ平文でも毎回ちがう暗号文になる（IV が毎回ちがう）', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const a = await encryptString('ようちえん', key);
    const b = await encryptString('ようちえん', key);
    expect(a === b).toBeFalsy();
    expect(a.split('.')[1] === b.split('.')[1]).toBeFalsy();
  });

  it('暗号文に平文が現れない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const payload = await encryptString('ようちえん', key);
    expect(payload.includes('ようちえん')).toBeFalsy();
  });

  it('別の鍵では復号できない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const other = await generateKey();
    const payload = await encryptString('ひみつ', key);
    await expect(decryptString(payload, other)).toReject(/復号に失敗/);
  });

  it('1 文字でも改竄されたら復号できない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const payload = await encryptString('ひみつ', key);
    const parts = payload.slice(CIPHER_PREFIX.length).split('.');
    const bytes = fromBase64(parts[1]);
    bytes[0] ^= 0xff;
    const tampered = `${CIPHER_PREFIX}${parts[0]}.${toBase64(bytes)}`;
    await expect(decryptString(tampered, key)).toReject(/復号に失敗/);
  });

  it('IV を差し替えても復号できない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const payload = await encryptString('ひみつ', key);
    const parts = payload.slice(CIPHER_PREFIX.length).split('.');
    const iv = fromBase64(parts[0]);
    iv[0] ^= 0x01;
    await expect(decryptString(`${CIPHER_PREFIX}${toBase64(iv)}.${parts[1]}`, key)).toReject();
  });

  it('形式が違えば復号を試みない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    await expect(decryptString('なまの文字列', key)).toReject(/形式/);
    await expect(decryptString(`${CIPHER_PREFIX}abc`, key)).toReject(/壊れ/);
  });

  it('IV の長さが違えば弾く', async () => {
    requireWebCrypto();
    const key = await generateKey();
    const payload = `${CIPHER_PREFIX}${toBase64(new Uint8Array(8))}.${toBase64(new Uint8Array(16))}`;
    await expect(decryptString(payload, key)).toReject(/IV/);
  });

  it('文字列以外は暗号化できない', async () => {
    requireWebCrypto();
    const key = await generateKey();
    await expect(encryptString(42, key)).toReject();
  });
});

describe('crypto: 平文フォールバック', () => {
  it('包んで剥がせる', () => {
    expect(unwrapPlain(wrapPlain('ようちえん'))).toBe('ようちえん');
    expect(isPlainText(wrapPlain('x'))).toBeTruthy();
    expect(wrapPlain('x').startsWith(PLAIN_PREFIX)).toBeTruthy();
  });

  it('形式が違えば剥がせない', () => {
    expect(() => unwrapPlain('なまの文字列')).toThrow(CryptoError);
  });

  it('暗号文と平文を見分ける', () => {
    expect(isCipherText(`${CIPHER_PREFIX}a.b`)).toBeTruthy();
    expect(isCipherText(wrapPlain('x'))).toBeFalsy();
    expect(isPlainText(`${CIPHER_PREFIX}a.b`)).toBeFalsy();
    expect(isCipherText(null)).toBeFalsy();
  });
});

describe('crypto: createCipher', () => {
  it('鍵が用意できれば encrypted になる', async () => {
    requireWebCrypto();
    const cipher = await createCipher({ keyStore: createMemoryKeyStore() });
    expect(cipher.mode).toBe('encrypted');
    expect(await cipher.decrypt(await cipher.encrypt('ようちえん'))).toBe('ようちえん');
  });

  it('鍵置き場が壊れていたら平文に落ちる', async () => {
    const broken = {
      async get() {
        throw new Error('IndexedDB が開けません');
      },
      async set() {},
      async clear() {},
    };
    const cipher = await createCipher({ keyStore: broken });
    expect(cipher.mode).toBe('plain');
    expect(cipher.reason).toMatch(/鍵/);
    expect(await cipher.decrypt(await cipher.encrypt('ようちえん'))).toBe('ようちえん');
  });

  it('フォールバックを禁止すれば投げる', async () => {
    const broken = {
      async get() {
        throw new Error('だめ');
      },
      async set() {},
      async clear() {},
    };
    await expect(createCipher({ keyStore: broken, allowPlainFallback: false })).toReject();
  });

  it('平文モードでは暗号文を復号できないと分かる', async () => {
    const broken = {
      async get() {
        throw new Error('だめ');
      },
      async set() {},
      async clear() {},
    };
    const cipher = await createCipher({ keyStore: broken });
    await expect(cipher.decrypt(`${CIPHER_PREFIX}a.b`)).toReject(/復号できません/);
  });

  it('一度きりの失敗のあとは作り直せる', async () => {
    requireWebCrypto();
    let fail = true;
    const flaky = {
      async get() {
        if (fail) {
          fail = false;
          throw new Error('一時的な失敗');
        }
        return null;
      },
      async set() {},
      async clear() {},
    };
    const first = await createCipher({ keyStore: flaky });
    expect(first.mode).toBe('plain');
    const second = await createCipher({ keyStore: flaky });
    expect(second.mode).toBe('encrypted');
  });

  it('clearKey で鍵を消せる', async () => {
    requireWebCrypto();
    const store = createMemoryKeyStore();
    const cipher = await createCipher({ keyStore: store });
    await cipher.clearKey();
    expect(await store.get()).toBeNull();
  });
});
