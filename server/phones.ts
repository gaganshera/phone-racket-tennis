import { createSocket, type Socket } from 'node:dgram';
import { Hub, type Correction } from '../shared/hub.ts';

export type { Correction, PhoneEvents, PhoneStatus } from '../shared/hub.ts';

/** Listens to the racket apps over UDP. */
export class PhoneHub extends Hub<{ address: string; port: number }> {
  private readonly socket: Socket = createSocket({ type: 'udp4', recvBufferSize: 1 << 20 });

  constructor(key: string, corrections: Map<number, Correction> = new Map()) { super(key, corrections); }

  protected post(bytes: Uint8Array, to: { address: string; port: number }): void { this.socket.send(bytes, to.port, to.address, () => {}); }

  async listen(port: number): Promise<number> {
    this.socket.on('message', (bytes, { address, port: from }) => this.receive(bytes, { address, port: from }));
    await new Promise<void>((done, fail) => {
      this.socket.once('error', fail);
      this.socket.bind(port, () => { this.socket.off('error', fail); done(); });
    });
    this.socket.on('error', (error) => console.error('UDP:', error.message));
    this.startClock();
    return this.socket.address().port;
  }

  async close(): Promise<void> {
    this.stopClock();
    await new Promise<void>((done) => this.socket.close(() => done()));
  }
}
