import type { LumenGame } from '../../shared/gameInterface.js';
import type { GameId } from '../../shared/types.js';
import { AirHockeyGame } from './air-hockey/index.js';
import { BowlingGame } from './bowling/index.js';
import { TableTennisGame } from './table-tennis/index.js';

export function createGameInstance(gameId: GameId): LumenGame {
  switch (gameId) {
    case 'table-tennis':
      return new TableTennisGame();
    case 'air-hockey':
      return new AirHockeyGame();
    case 'bowling':
      return new BowlingGame();
  }
}
