import { AsyncLocalStorage } from 'node:async_hooks';
import pino from 'pino';
import { env } from './env';

const baseLogger = pino({
  level: env().LOG_LEVEL,
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
});

type Ctx = { correlationId: string };
const als = new AsyncLocalStorage<Ctx>();

export function withCorrelationId<T>(correlationId: string, fn: () => T): T {
  return als.run({ correlationId }, fn);
}

export function currentCorrelationId(): string | undefined {
  return als.getStore()?.correlationId;
}

export const logger = {
  debug: (obj: object, msg?: string) =>
    baseLogger.debug({ ...obj, cid: currentCorrelationId() }, msg),
  info: (obj: object, msg?: string) =>
    baseLogger.info({ ...obj, cid: currentCorrelationId() }, msg),
  warn: (obj: object, msg?: string) =>
    baseLogger.warn({ ...obj, cid: currentCorrelationId() }, msg),
  error: (obj: object, msg?: string) =>
    baseLogger.error({ ...obj, cid: currentCorrelationId() }, msg),
};
