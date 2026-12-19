export type Format = "best" | "ao5" | "wins";
export type Player = {
  name: string;
  profile: boolean;
  times: number[];
  cubeReady?: boolean;
  results?: ({ rawMs: number; penalty: boolean } | null)[];
  sources?: ("moves" | "timer" | null)[];
};
export type Room = {
  expiresAt: number;
  receipts?: (string | null)[];
  id: string;
  seat: number;
  guestSeat?: boolean;
  host: number;
  canClaim: boolean;
  players: Player[];
  count: number;
  round: number;
  limit: number;
  smart: boolean;
  format: Format;
  scramble: string;
};
