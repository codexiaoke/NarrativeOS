import type { ServerResponse } from 'node:http';

/** The gateway's successful tools/call responses always use SSE, never JSON. */
export function keepMcpToolStreamAlive(response: ServerResponse, intervalMilliseconds = 15_000) {
  const timer = setInterval(() => {
    if (
      response.headersSent &&
      response.statusCode === 200 &&
      !response.writableEnded &&
      !response.destroyed &&
      !response.writableNeedDrain
    )
      // SSE comments reset HTTP idle timers without emitting a model/UI event.
      response.write(': keepalive\n\n');
  }, intervalMilliseconds);
  timer.unref();
  const stop = () => {
    clearInterval(timer);
    response.off('close', stop);
    response.off('finish', stop);
    response.off('error', stop);
  };
  response.once('close', stop);
  response.once('finish', stop);
  response.once('error', stop);
  return stop;
}
