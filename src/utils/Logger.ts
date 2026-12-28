export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  FATAL = 4,
}

export interface LogEntry {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly subsystem: string;
  readonly message: string;
  readonly details?: unknown;
}

export type LogListener = (entry: LogEntry) => void;

export class Logger {
  private static minLevel: LogLevel = LogLevel.DEBUG;
  private static readonly maxHistory = 256;
  private static readonly ring: Array<LogEntry | undefined> = new Array(256);
  private static writeHead = 0;
  private static count = 0;
  private static readonly listeners = new Set<LogListener>();

  public static setMinLevel(level: LogLevel): void {
    Logger.minLevel = level;
  }

  public static subscribe(listener: LogListener): () => void {
    Logger.listeners.add(listener);
    return () => {
      Logger.listeners.delete(listener);
    };
  }

  public static getHistory(): readonly LogEntry[] {
    const ordered: LogEntry[] = [];
    const start = Logger.count < Logger.maxHistory ? 0 : Logger.writeHead;
    for (let i = 0; i < Logger.count; i++) {
      const idx = (start + i) % Logger.maxHistory;
      const entry = Logger.ring[idx];
      if (entry) ordered.push(entry);
    }
    return ordered;
  }

  public static clearHistory(): void {
    Logger.ring.fill(undefined);
    Logger.writeHead = 0;
    Logger.count = 0;
  }

  public static debug(subsystem: string, message: string, details?: unknown): void {
    Logger.log(LogLevel.DEBUG, subsystem, message, details);
  }

  public static info(subsystem: string, message: string, details?: unknown): void {
    Logger.log(LogLevel.INFO, subsystem, message, details);
  }

  public static warn(subsystem: string, message: string, details?: unknown): void {
    Logger.log(LogLevel.WARN, subsystem, message, details);
  }

  public static error(subsystem: string, message: string, details?: unknown): void {
    Logger.log(LogLevel.ERROR, subsystem, message, details);
  }

  public static fatal(subsystem: string, message: string, details?: unknown): void {
    Logger.log(LogLevel.FATAL, subsystem, message, details);
  }

  private static log(
    level: LogLevel,
    subsystem: string,
    message: string,
    details?: unknown
  ): void {
    if (level < Logger.minLevel) {
      return;
    }

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      subsystem,
      message,
      details,
    };

    Logger.ring[Logger.writeHead] = entry;
    Logger.writeHead = (Logger.writeHead + 1) % Logger.maxHistory;
    if (Logger.count < Logger.maxHistory) {
      Logger.count++;
    }

    const tag = `[SB][${LogLevel[level]}][${subsystem}] ${message}`;
    switch (level) {
      case LogLevel.DEBUG:
        if (details !== undefined) console.debug(tag, details);
        else console.debug(tag);
        break;
      case LogLevel.INFO:
        if (details !== undefined) console.info(tag, details);
        else console.info(tag);
        break;
      case LogLevel.WARN:
        if (details !== undefined) console.warn(tag, details);
        else console.warn(tag);
        break;
      case LogLevel.ERROR:
      case LogLevel.FATAL:
        if (details !== undefined) console.error(tag, details);
        else console.error(tag);
        break;
    }

    for (const listener of Logger.listeners) {
      try {
        listener(entry);
      } catch {
        // Never allow a UI subscriber failure to cascade a logging error.
      }
    }
  }
}
