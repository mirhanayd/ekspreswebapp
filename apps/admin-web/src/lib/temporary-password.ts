/** Without 0/o and 1/l, because it is often read out over the phone. 32 letters: no bias. */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** "k7mq-4wzn-p8xd-3hfa": the driver has to replace it at the first sign-in. */
export function createTemporaryPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const text = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
  return text.match(/.{4}/g)!.join('-');
}
