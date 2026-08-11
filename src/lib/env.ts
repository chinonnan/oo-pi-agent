import dotenv from 'dotenv'

export function loadEnv() {
  dotenv.config({ path: '.env' })
  dotenv.config({ path: '.env.local', override: true })
}

export function requiredEnv(name: string) {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is not configured`)
  }
  return value
}

export function optionalBooleanEnv(name: string, defaultValue: boolean) {
  const value = process.env[name]
  if (value == null || value === '') {
    return defaultValue
  }
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase())
}
