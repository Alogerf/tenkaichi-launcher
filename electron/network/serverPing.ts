import net from 'node:net';
import type { ServerStatus } from '../../shared/types';

function writeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

export function readVarInt(buffer: Buffer, offset = 0): { value: number; length: number } | null {
  let numRead = 0;
  let result = 0;
  let read = 0;
  do {
    if (offset + numRead >= buffer.length) return null;
    read = buffer[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead++;
    if (numRead > 5) throw new Error('VarInt too big');
  } while ((read & 0x80) !== 0);
  return { value: result, length: numRead };
}

function writeString(str: string): Buffer {
  const data = Buffer.from(str, 'utf8');
  return Buffer.concat([writeVarInt(data.length), data]);
}

export function buildHandshakePacket(host: string, port: number, protocolVersion = 763): Buffer {
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port, 0);
  const nextState = writeVarInt(1); // status
  const payload = Buffer.concat([
    writeVarInt(0x00),
    writeVarInt(protocolVersion),
    writeString(host),
    portBuf,
    nextState,
  ]);
  return Buffer.concat([writeVarInt(payload.length), payload]);
}

export function extractStatusJsonFromFrames(buffer: Buffer): string | null {
  const packetLen = readVarInt(buffer, 0);
  if (!packetLen) return null;
  if (buffer.length < packetLen.length + packetLen.value) return null;

  let cursor = packetLen.length;
  const packetId = readVarInt(buffer, cursor);
  if (!packetId) return null;
  cursor += packetId.length;
  if (packetId.value !== 0x00) return null;

  const strLen = readVarInt(buffer, cursor);
  if (!strLen) return null;
  cursor += strLen.length;
  if (buffer.length < cursor + strLen.value) return null;

  return buffer.subarray(cursor, cursor + strLen.value).toString('utf8');
}

export function parseMinecraftStatusPayload(
  rawJson: string,
  host: string,
  port: number,
  latencyMs: number,
  fallbackVersion = '1.20.1',
  fallbackMax = 1000
): ServerStatus {
  const parsed = JSON.parse(rawJson) as {
    players?: { online?: number; max?: number };
    version?: { name?: string };
    description?: string | { text?: string };
  };
  const motd =
    typeof parsed.description === 'string'
      ? parsed.description
      : parsed.description?.text || '';

  return {
    online: true,
    host,
    port,
    playersOnline: parsed.players?.online ?? 0,
    playersMax: parsed.players?.max ?? fallbackMax,
    version: parsed.version?.name || fallbackVersion,
    latencyMs,
    motd,
    checkedAt: Date.now(),
  };
}

export function pingMinecraftServer(
  host: string,
  port = 25565,
  timeoutMs = 3500,
  fallbackVersion = '1.20.1',
  fallbackMax = 1000
): Promise<ServerStatus> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const socket = net.createConnection({ host, port });
    let chunks: Buffer = Buffer.alloc(0);
    let settled = false;

    const finishOffline = () => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        online: false,
        host,
        port,
        playersOnline: 0,
        playersMax: fallbackMax,
        version: fallbackVersion,
        latencyMs: -1,
        checkedAt: Date.now(),
      });
    };

    socket.setTimeout(timeoutMs);
    socket.on('timeout', finishOffline);
    socket.on('error', finishOffline);

    socket.on('connect', () => {
      const handshake = buildHandshakePacket(host, port, 763);
      const statusReq = Buffer.from([0x01, 0x00]);
      socket.write(Buffer.concat([handshake, statusReq]));
    });

    socket.on('data', (chunk) => {
      chunks = Buffer.concat([chunks, chunk]);
      try {
        const jsonStr = extractStatusJsonFromFrames(chunks);
        if (jsonStr && !settled) {
          settled = true;
          const latencyMs = Math.max(1, Date.now() - startedAt);
          socket.destroy();
          resolve(parseMinecraftStatusPayload(jsonStr, host, port, latencyMs, fallbackVersion, fallbackMax));
        }
      } catch {
        finishOffline();
      }
    });
  });
}
