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
      rp: { name: 'SAVITTAL', id: location.hostname },
      user: { id: random(32), name: 'vault-local', displayName: 'SAVITTAL' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      attestation: 'none',
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  if (!credential || credential.getClientExtensionResults().prf?.enabled === false) {
    throw new Error('Esta llave de acceso no permite cifrar los registros de SAVITTAL.');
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
    throw new Error('Este dispositivo o proveedor de llaves no permite desbloquear SAVITTAL con cifrado.');
  }
  return crypto.subtle.importKey('raw', secret, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function seal(records, key, config, context = purpose) {
  const iv = random(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(records));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context }, key, plaintext);
  const bytes = new Uint8Array(ciphertext);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { mode: 'protected', config, iv: encode(iv), data: btoa(binary) };
}

export async function unseal(store, key, context = purpose) {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(store.iv), additionalData: context }, key, decode(store.data));
  return JSON.parse(new TextDecoder().decode(plaintext));
}

const backupFormat = 'vault-backup';
const backupVersion = 1;
const backupContext = new TextEncoder().encode('Vault portable backup v1');
export const maxBackupBytes = 12 * 1024 * 1024;

async function backupKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function exportBackup(payload, password) {
  if (password.length < 12 || password.length > 256) throw new Error('Elegí una contraseña de 12 a 256 caracteres.');
  const salt = random(16);
  const key = await backupKey(password, salt);
  const { iv, data } = await seal(payload, key, undefined, backupContext);
  const file = JSON.stringify({ format: backupFormat, version: backupVersion, salt: encode(salt), iv, data });
  if (file.length > maxBackupBytes) throw new Error('La copia supera el tamaño admitido.');
  return file;
}

export async function importBackup(text, password) {
  if (text.length > maxBackupBytes) throw new Error('La copia supera el tamaño admitido.');
  let file, salt;
  try {
    file = JSON.parse(text);
    if (file?.format !== backupFormat || file.version !== backupVersion) throw new Error();
    if (typeof file.salt !== 'string' || file.salt.length !== 24
        || typeof file.iv !== 'string' || file.iv.length !== 16
        || typeof file.data !== 'string' || file.data.length < 24) throw new Error();
    salt = decode(file.salt);
    if (salt.length !== 16 || decode(file.iv).length !== 12) throw new Error();
  } catch {
    throw new Error('El archivo no es una copia de SAVITTAL compatible.');
  }
  try {
    return await unseal(file, await backupKey(password, salt), backupContext);
  } catch {
    throw new Error('La contraseña no coincide o el archivo está dañado.');
  }
}
