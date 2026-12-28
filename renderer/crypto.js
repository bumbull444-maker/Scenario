/* Сквозное шифрование библиотеки (AES-GCM + PBKDF2) через Web Crypto.
 * Сервер и общая папка хранят только зашифрованный блоб и не видят тексты.
 */
(function (KDR) {
  'use strict';

  function supported() {
    return Boolean(window.crypto && window.crypto.subtle);
  }

  function b64encode(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function b64decode(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(password, salt) {
    const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptJson(obj, password) {
    if (!supported()) throw new Error('Web Crypto недоступен (нужен HTTPS или localhost)');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt);
    const plain = new TextEncoder().encode(JSON.stringify(obj));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
    return {
      encrypted: true,
      v: 1,
      alg: 'AES-GCM-256',
      salt: b64encode(salt),
      iv: b64encode(iv),
      data: b64encode(new Uint8Array(cipher))
    };
  }

  async function decryptJson(envelope, password) {
    if (!supported()) throw new Error('Web Crypto недоступен');
    if (!envelope || !envelope.encrypted || !envelope.data) throw new Error('Блоб не зашифрован');
    const salt = b64decode(envelope.salt);
    const iv = b64decode(envelope.iv);
    const key = await deriveKey(password, salt);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, b64decode(envelope.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  KDR.Crypto = { supported, encryptJson, decryptJson };
})(window.KDR = window.KDR || {});
