import type { Instrumentation } from 'next';
import { installStructuredConsoleBridge, logger } from '@/lib/logger';

declare global {
  // eslint-disable-next-line no-var
  var __sparkleOperationsHooksInstalled: boolean | undefined;
}

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && !globalThis.__sparkleOperationsHooksInstalled) {
    globalThis.__sparkleOperationsHooksInstalled = true;

    if (process.env.NODE_ENV === 'production' || process.env.STRUCTURED_LOGGING === 'true') {
      const { recordError } = await import('@/lib/telemetry');
      installStructuredConsoleBridge((label) => void recordError('SERVER_ERROR', label));
    }

    process.on('unhandledRejection', (reason) => {
      logger.error('unhandled_rejection', { reason });
    });

    process.on('uncaughtException', (error) => {
      logger.error('uncaught_exception', { error });
    });

    logger.info('server_runtime_initialized', {
      structuredConsoleBridge:
        process.env.NODE_ENV === 'production' || process.env.STRUCTURED_LOGGING === 'true',
    });
  }
}

/** Errors no route handled. The rest are reported through the console bridge. */
export const onRequestError: Instrumentation.onRequestError = async (_error, request) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { pathPattern, recordError } = await import('@/lib/telemetry');
  await recordError('SERVER_ERROR', `${request.method} ${pathPattern(request.path)}`);
};
