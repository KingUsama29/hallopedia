import 'dotenv/config'
import { resolve } from 'node:path'
import readline from 'node:readline'
import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { disconnectPrisma, getPrismaClient } from '../src/config/prisma.js'

const BCRYPT_ROUNDS = 12
const BCRYPT_MAX_BYTES = 72

export const AdminCreateInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid').max(160),
  fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(120),
  whatsappNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s\-().]/g, ''))
    .refine((v) => /^(\+62|62|0)8[0-9]{7,12}$/.test(v), 'Nomor WhatsApp Indonesia tidak valid'),
  password: z
    .string()
    .min(12, 'Password admin wajib minimal 12 karakter')
    .refine(
      (v) => Buffer.byteLength(v, 'utf8') <= BCRYPT_MAX_BYTES,
      'Password maksimal 72 byte UTF-8 (batas bcrypt)',
    )
    .refine(
      (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /[0-9]/.test(v),
      'Password wajib mengandung huruf kecil, huruf besar, dan angka',
    ),
})

export interface PasswordKeystrokeResult {
  nextValue: string
  stdoutOutput: string
  action: 'continue' | 'submit' | 'cancel'
}

export function processPasswordChunk(
  currentValue: string,
  rawChunk: string,
): PasswordKeystrokeResult {
  const cleaned = rawChunk
    .replaceAll('\u001b[200~', '')
    .replaceAll('\u001b[201~', '')

  if (cleaned.startsWith('\u001b')) {
    return { nextValue: currentValue, stdoutOutput: '', action: 'continue' }
  }

  const chars = Array.from(currentValue)
  let stdoutOutput = ''

  for (const ch of cleaned) {
    if (ch === '\r' || ch === '\n') {
      return {
        nextValue: chars.join(''),
        stdoutOutput: `${stdoutOutput}\n`,
        action: 'submit',
      }
    }
    if (ch === '\u0003') {
      return {
        nextValue: '',
        stdoutOutput: `${stdoutOutput}\n`,
        action: 'cancel',
      }
    }
    if (ch === '\u0008' || ch === '\u007f') {
      if (chars.length > 0) {
        chars.pop()
        stdoutOutput += '\b \b'
      }
      continue
    }
    const codePoint = ch.codePointAt(0) ?? 0
    if (codePoint < 0x20) {
      continue
    }
    chars.push(ch)
    stdoutOutput += '*'
  }

  return {
    nextValue: chars.join(''),
    stdoutOutput,
    action: 'continue',
  }
}

function askQuestion(rl: readline.Interface, promptText: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(promptText, (answer) => {
      resolve(answer)
    })
  })
}

function askHiddenPassword(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('CLI admin:create harus dijalankan pada terminal interaktif (TTY).'))
      return
    }

    process.stdout.write(promptText)
    const stdin = process.stdin
    const wasRaw = stdin.isRaw
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')

    let value = ''
    const cleanup = () => {
      stdin.removeListener('data', onData)
      stdin.setRawMode(Boolean(wasRaw))
      stdin.pause()
    }

    const onData = (chunk: string) => {
      const result = processPasswordChunk(value, chunk)
      value = result.nextValue
      if (result.stdoutOutput.length > 0) {
        process.stdout.write(result.stdoutOutput)
      }
      if (result.action === 'submit') {
        cleanup()
        resolve(value)
        return
      }
      if (result.action === 'cancel') {
        cleanup()
        reject(new Error('Dibatalkan oleh pengguna.'))
      }
    }

    stdin.on('data', onData)
  })
}

async function main(): Promise<void> {
  console.log('=== Hallopedia — Pembuatan Akun Admin Operasional ===')
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  let email = ''
  let fullName = ''
  let whatsappNumber = ''
  try {
    email = await askQuestion(rl, 'Email Admin         : ')
    fullName = await askQuestion(rl, 'Nama Lengkap Admin  : ')
    whatsappNumber = await askQuestion(rl, 'Nomor WhatsApp (08..): ')
  } finally {
    rl.close()
  }

  console.log('(Syarat password: min. 12 karakter, wajib huruf besar + huruf kecil + angka)')
  const password = await askHiddenPassword('Password (>=12 char): ')
  const confirmPassword = await askHiddenPassword('Ulangi Password     : ')

  if (password !== confirmPassword) {
    throw new Error('Konfirmasi password tidak cocok.')
  }

  const parsed = AdminCreateInputSchema.safeParse({
    email,
    fullName,
    whatsappNumber,
    password,
  })

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `- ${i.message}`).join('\n')
    throw new Error(`Input tidak valid (panjang password terbaca: ${password.length} karakter):\n${details}`)
  }

  const prisma = getPrismaClient()
  try {
    const existing = await prisma.profile.findUnique({
      where: { email: parsed.data.email },
      select: { id: true, role: true },
    })

    if (existing) {
      throw new Error(
        `Email "${parsed.data.email}" sudah terdaftar (role: ${existing.role}). Gunakan email berbeda atau rotasi secara eksplisit.`,
      )
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, BCRYPT_ROUNDS)

    const created = await prisma.profile.create({
      data: {
        email: parsed.data.email,
        passwordHash,
        fullName: parsed.data.fullName,
        whatsappNumber: parsed.data.whatsappNumber,
        brandName: 'PT Hallopedia',
        role: 'ADMIN',
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        createdAt: true,
      },
    })

    console.log(
      `Akun ADMIN berhasil dibuat: id=${created.id}, email=${created.email}, role=${created.role}`,
    )
  } finally {
    await disconnectPrisma()
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url

if (isDirectExecution) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Gagal membuat akun admin.')
    process.exit(1)
  })
}

