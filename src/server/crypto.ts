import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const N = 2 ** 15
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, { N, r: 8, p: 1, maxmem: 128 * N * 8 * 2 }, (err, key) => (err ? reject(err) : resolve(key))))

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64url')}.${(await derive(password, salt)).toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split('.').map((part) => Buffer.from(part, 'base64url'))
  return timingSafeEqual(await derive(password, salt), key)
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')
export const newId = () => randomToken(12)
export const sha256 = (value: string) => createHash('sha256').update(value).digest('base64url')
