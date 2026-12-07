export const SOCKET_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  GAME_SELECT: 'game:select',
  ROOM_STATE: 'room:state',
  CTRL_MOTION: 'ctrl:motion',
  CTRL_SWING: 'ctrl:swing',
  CTRL_TOUCH: 'ctrl:touch',
  CTRL_CALIBRATE: 'ctrl:calibrate',
  CTRL_READY: 'ctrl:ready',
  MATCH_START: 'match:start',
  MATCH_SCORE: 'match:score',
  MATCH_REMATCH: 'match:rematch',
  CLOCK_PING: 'clock:ping',
  ROOM_LEAVE: 'room:leave',
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
