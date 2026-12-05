export type AgentEvent =
  | { type: "audio"; pcm: Uint8Array; sampleRate: number }
  | { type: "interruption" }
  | { type: "error"; message: string };
export interface AgentAdapter {
  /** Resolve only after input/output format negotiation. Receive events from then on. */
  connect(receive: (event: AgentEvent) => void): Promise<void>;
  send(pcm: Uint8Array): void;
  close(): void;
}
