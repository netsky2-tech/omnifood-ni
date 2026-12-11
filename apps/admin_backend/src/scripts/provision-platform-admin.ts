import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../core/app/app.module';
import {
  PLATFORM_ROLES,
  PlatformAdmin,
} from '../modules/platform/entities/platform-admin.entity';

const BCRYPT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 12;

function readArg(flag: string): string | undefined {
  const prefix = `${flag}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) {
    return inline.slice(prefix.length);
  }
  const index = process.argv.indexOf(flag);
  if (index !== -1 && index + 1 < process.argv.length) {
    return process.argv[index + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  const rawEmail = readArg('--email')?.trim() ?? '';
  const rawName = readArg('--name')?.trim() ?? '';
  const rawPassword = readArg('--password') ?? '';

  if (!rawEmail || !rawEmail.includes('@')) {
    throw new Error('Uso: --email=<correo> --name=<nombre> --password=<clave>');
  }
  if (!rawName) {
    throw new Error('El parámetro --name es obligatorio.');
  }
  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    );
  }

  const normalizedEmail = rawEmail.toLowerCase();
  const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_ROUNDS);

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const dataSource = app.get(DataSource);
    const repo = dataSource.getRepository(PlatformAdmin);

    const existing = await repo
      .createQueryBuilder('admin')
      .where('LOWER(admin.email) = :email', { email: normalizedEmail })
      .getOne();

    if (existing) {
      existing.full_name = rawName;
      existing.password_hash = passwordHash;
      existing.role = PLATFORM_ROLES.PLATFORM_ADMIN;
      existing.is_active = true;
      existing.security_version += 1;
      existing.refresh_token_hash = null;
      existing.refresh_token_family_id = null;
      await repo.save(existing);
      console.log(
        `PlatformAdmin actualizado: id=${existing.id} email=${existing.email}`,
      );
    } else {
      const created = repo.create({
        email: normalizedEmail,
        full_name: rawName,
        password_hash: passwordHash,
        role: PLATFORM_ROLES.PLATFORM_ADMIN,
        is_active: true,
        security_version: 1,
      });
      const saved = await repo.save(created);
      console.log(`PlatformAdmin creado: id=${saved.id} email=${saved.email}`);
    }
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : JSON.stringify(error);
  console.error(`Error al provisionar PlatformAdmin: ${message}`);
  process.exit(1);
});
