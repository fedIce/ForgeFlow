import bcrypt from 'bcryptjs';

const ROUNDS = 10;

export function hashPasswordSync(password: string): string {
  return bcrypt.hashSync(password, ROUNDS);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
