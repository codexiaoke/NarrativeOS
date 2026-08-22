export type LogContext = Readonly<Record<string, boolean | number | string | null>>;

export interface Logger {
  error(event: string, context?: LogContext): void;
  info(event: string, context?: LogContext): void;
  warn(event: string, context?: LogContext): void;
}

type LogLevel = 'error' | 'info' | 'warn';

export function createConsoleLogger(scope: string): Logger {
  function write(level: LogLevel, event: string, context: LogContext = {}): void {
    const line = JSON.stringify({
      ...context,
      event,
      level,
      scope,
      timestamp: new Date().toISOString(),
    });

    if (level === 'error') {
      console.error(line);
      return;
    }

    if (level === 'warn') {
      console.warn(line);
      return;
    }

    console.info(line);
  }

  return {
    error: (event, context) => write('error', event, context),
    info: (event, context) => write('info', event, context),
    warn: (event, context) => write('warn', event, context),
  };
}
