const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = string => Uint8Array.from(atob(string), value => value.charCodeAt(0));
const random = length => crypto.getRandomValues(new Uint8Array(length));
const purpose = new TextEncoder().encode('Vault local ledger v1');

export function canProtect() {
  return Boolean(globalThis.isSecureContext && globalThis.PublicKeyCredential && navigator.credentials && crypto.subtle);
}

export async function createCredential() {
  const salt = random(32);
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'Vault', id: location.hostname },
      user: { id: random(32), name: 'vault-local', displayName: 'Vault' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      attestation: 'none',
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  if (!credential || credential.getClientExtensionResults().prf?.enabled === false) {
    throw new Error('Esta llave de acceso no permite cifrar los registros de Vault.');
  }
  return { credentialId: encode(credential.rawId), salt: encode(salt) };
}

export async function requestKey(config) {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: random(32), rpId: location.hostname, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: decode(config.credentialId), transports: ['internal'] }],
      extensions: { prf: { eval: { first: decode(config.salt) } } },
    },
  });
  const secret = assertion?.getClientExtensionResults().prf?.results?.first;
  if (!secret || secret.byteLength !== 32) {
    throw new Error('Este dispositivo o proveedor de llaves no permite desbloquear Vault con cifrado.');
  }
  return crypto.subtle.importKey('raw', secret, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function seal(records, key, config) {
  const iv = random(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(records));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: purpose }, key, plaintext);
  const bytes = new Uint8Array(ciphertext);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { mode: 'protected', config, iv: encode(iv), data: btoa(binary) };
}

export async function unseal(store, key) {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(store.iv), additionalData: purpose }, key, decode(store.data));
  return JSON.parse(new TextDecoder().decode(plaintext));
}
