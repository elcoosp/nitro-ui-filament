import type { CardRef, TableSceneInput } from '../src/core/types';

export const card = (rank: string, suit: string): CardRef => ({ rank: rank as CardRef['rank'], suit: suit as CardRef['suit'] });

/** Full 9-handed river state: every seat dealt, pot + bets on the felt. */
export function fullTableFixture(): TableSceneInput {
  return {
    seatCount: 9,
    heroSeat: 0,
    seats: [
      { seat: 0, stack: 12450, currentBet: 0, holeCards: [card('A', 's'), card('K', 's')] },
      { seat: 1, stack: 8300, currentBet: 200, holeCards: [card('Q', 'h'), card('Q', 'd')] },
      { seat: 2, stack: 0, currentBet: 500, folded: true, holeCards: [card('7', 'c'), card('2', 'd')] },
      { seat: 3, stack: 22100, currentBet: 0, allIn: true, holeCards: [card('J', 's'), card('T', 's')] },
      { seat: 4, stack: 5600, currentBet: 200, holeCards: [card('9', 'h'), card('9', 'c')] },
      { seat: 5, stack: 18750, currentBet: 0, sittingOut: true },
      { seat: 6, stack: 9900, currentBet: 0, holeCards: [card('5', 'd'), card('4', 'd')] },
      { seat: 7, stack: 15300, currentBet: 1000, holeCards: [card('A', 'd'), card('A', 'c')], isShowdownRevealed: true },
      { seat: 8, stack: 7200, currentBet: 0, holeCards: [card('K', 'h'), card('3', 's')] },
    ],
    communityCards: [card('A', 'h'), card('K', 'd'), card('7', 's'), card('2', 'c'), card('8', 'h')],
    heroHoleCards: [card('A', 's'), card('K', 's')],
    pot: 9400,
    sidePots: [6100, 3300],
    street: 'river',
    winningCards: [card('A', 's'), card('A', 'h'), card('K', 's')],
    currentTurnSeat: 1,
  };
}

/** Heads-up flop state for animation programs. */
export function headsUpFixture(): TableSceneInput {
  return {
    seatCount: 2,
    heroSeat: 0,
    seats: [
      { seat: 0, stack: 10000, currentBet: 0, holeCards: [card('A', 's'), card('K', 's')] },
      { seat: 1, stack: 10000, currentBet: 150, holeCards: [card('Q', 'h'), card('J', 'h')] },
    ],
    communityCards: [card('Q', 's'), card('7', 'd'), card('2', 'c')],
    heroHoleCards: [card('A', 's'), card('K', 's')],
    pot: 450,
    street: 'flop',
    currentTurnSeat: 0,
  };
}
