export default function createLogger() {
  const logger = {
    info: () => undefined,
    warn: () => undefined,
    debug: () => undefined,
    error: () => undefined,
    child: () => logger,
  };
  return logger;
}
