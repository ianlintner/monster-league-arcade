/** The menu screens with their input: pick two teams, pick the arena, match-up, result. */
import { ARENAS, type ArenaId, type FactionId } from '../factions/index';
import type { InputSnapshot } from '../input/InputManager';
import type { Screen } from './host';
import { ARENA_PROMPTS, drawArenaSelect } from './arenaSelect';
import { MATCHUP_PROMPTS, drawMatchUp } from './matchup';
import type { Prompt } from './prompt';
import { RESULT_PROMPTS, drawResult, type ResultState } from './result';
import { TEAM_PROMPTS, drawTeamSelect, type TeamSelectState } from './teamSelect';
import {
  arenaActions,
  arenaWords,
  matchUpWords,
  promptWords,
  resultWords,
  teamSelectActions,
  teamSelectWords,
} from './speak';
import { Steps, turn } from './steps';
import { TEAM_IDS, teamLook } from './teams';
import type { Hot, Ui } from './ui';

/** Pictures every menu needs before it opens. */
export const MENU_ART: readonly string[] = [
  'backdrop',
  'floodlight',
  'fog',
  'vs',
  'crests-32',
  'crests-64',
  ...TEAM_IDS.map((id) => teamLook(id).captain),
  ...ARENAS.map((a) => `arena-${a.id}`),
];

/** Button B is offered only where it leads somewhere. */
const offered = (prompts: readonly Prompt[], other: unknown): readonly Prompt[] =>
  other ? prompts : prompts.filter((p) => p.button !== 'B');

export interface TeamSelectOptions {
  home?: FactionId;
  away?: FactionId;
  onDone: (home: FactionId, away: FactionId) => void;
  onBack?: () => void;
}

export class TeamSelectScreen implements Screen {
  private readonly steps = new Steps();
  private step: 'home' | 'away' = 'home';
  private home: FactionId;
  private away: FactionId;
  private moved = 0;
  private now = 0;
  /** False from a change until a picture has shown it: nobody can mean what he has not seen. */
  private shown = true;
  private readonly o: TeamSelectOptions;

  constructor(o: TeamSelectOptions) {
    this.o = o;
    this.home = o.home ?? TEAM_IDS[0]!;
    this.away = o.away ?? TEAM_IDS[1]!;
  }

  get state(): TeamSelectState {
    const first = this.step === 'home';
    return {
      step: this.step,
      team: first ? this.home : this.away,
      taken: first ? null : this.home,
      moved: this.now - this.moved,
    };
  }

  draw(ui: Ui, t: number): readonly Hot[] {
    this.now = t;
    this.shown = true;
    return drawTeamSelect(ui, this.state, t, this.prompts);
  }

  input(snap: InputSnapshot, t: number): void {
    this.now = t;
    const dir = this.steps.next(snap, t);
    const { A, B, START } = snap.pressed;
    // a button is for the team on show, also when the stick is pushed in the same moment
    if (this.shown && (A || START)) this.choose();
    else if (this.shown && B) this.back();
    else if (dir === 'left' || dir === 'right') this.move(dir === 'right' ? 1 : -1);
  }

  tap(id: string): void {
    const team = TEAM_IDS.find((x) => id === `team:${x}`);
    if (!team || team === this.state.taken) return;
    // the first touch shows a team, the second one takes it
    if (team === this.state.team && this.shown) this.choose();
    else this.show(team);
  }

  words(): string {
    return teamSelectWords(this.state);
  }

  actions(ui: Ui): string {
    return teamSelectActions(this.state, this.prompts, ui.hands);
  }

  private get prompts(): readonly Prompt[] {
    return offered(TEAM_PROMPTS, this.step === 'away' || this.o.onBack);
  }

  private show(team: FactionId): void {
    if (this.step === 'home') this.home = team;
    else this.away = team;
    this.changed();
  }

  private changed(): void {
    this.moved = this.now;
    this.shown = false;
  }

  private move(by: number): void {
    const { team, taken } = this.state;
    const free = TEAM_IDS.filter((id) => id !== taken);
    this.show(turn(free, team, by));
  }

  private choose(): void {
    if (this.step === 'away') {
      this.o.onDone(this.home, this.away);
      return;
    }
    this.step = 'away';
    if (this.away === this.home) this.away = turn(TEAM_IDS, this.home, 1);
    this.changed();
  }

  private back(): void {
    if (this.step === 'home') {
      this.o.onBack?.();
      return;
    }
    this.step = 'home';
    this.changed();
  }
}

export interface ArenaSelectOptions {
  arena?: ArenaId;
  onDone: (arena: ArenaId) => void;
  onBack?: () => void;
}

export class ArenaSelectScreen implements Screen {
  private readonly steps = new Steps();
  private arena: ArenaId;
  /** False from a change until a picture has shown it. */
  private shown = true;
  private readonly o: ArenaSelectOptions;

  constructor(o: ArenaSelectOptions) {
    this.o = o;
    this.arena = o.arena ?? ARENAS[0]!.id;
  }

  draw(ui: Ui): readonly Hot[] {
    this.shown = true;
    return drawArenaSelect(ui, this.arena, offered(ARENA_PROMPTS, this.o.onBack));
  }

  input(snap: InputSnapshot, t: number): void {
    const dir = this.steps.next(snap, t);
    const { A, B, START } = snap.pressed;
    if (this.shown && (A || START)) this.o.onDone(this.arena);
    else if (B) this.o.onBack?.();
    // cards stand side by side or one above the other, so both ways work
    else if (dir) {
      const ids = ARENAS.map((a) => a.id);
      this.light(turn(ids, this.arena, dir === 'right' || dir === 'down' ? 1 : -1));
    }
  }

  tap(id: string): void {
    const arena = ARENAS.find((a) => id === `arena:${a.id}`);
    if (!arena) return;
    if (arena.id === this.arena && this.shown) this.o.onDone(arena.id);
    else this.light(arena.id);
  }

  private light(arena: ArenaId): void {
    this.arena = arena;
    this.shown = false;
  }

  words(): string {
    return arenaWords(this.arena);
  }

  actions(ui: Ui): string {
    return arenaActions(offered(ARENA_PROMPTS, this.o.onBack), ui.hands);
  }
}

export interface MatchUpOptions {
  home: FactionId;
  away: FactionId;
  onDone: () => void;
  onBack?: () => void;
}

export class MatchUpScreen implements Screen {
  private readonly o: MatchUpOptions;

  constructor(o: MatchUpOptions) {
    this.o = o;
  }

  draw(ui: Ui, t: number): readonly Hot[] {
    return drawMatchUp(ui, { ...this.o, prompts: this.prompts }, t);
  }

  input(snap: InputSnapshot): void {
    if (snap.pressed.A || snap.pressed.START) this.o.onDone();
    else if (snap.pressed.B) this.o.onBack?.();
  }

  words(): string {
    return matchUpWords(this.o);
  }

  actions(ui: Ui): string {
    return promptWords(this.prompts, ui.hands);
  }

  private get prompts(): readonly Prompt[] {
    return offered(MATCHUP_PROMPTS, this.o.onBack);
  }
}

export interface ResultOptions {
  state: ResultState;
  /** Button A. */
  onDone: () => void;
  /** Button B, when the footer offers it. */
  onOther?: () => void;
}

/** Seconds until a press counts: a thumb still busy with the last play must not skip the result. */
const RESULT_READY = 0.6;

export class ResultScreen implements Screen {
  readonly urgent = true;
  private readonly o: ResultOptions;

  constructor(o: ResultOptions) {
    this.o = o;
  }

  draw(ui: Ui, t: number): readonly Hot[] {
    const hots = drawResult(ui, { ...this.o.state, prompts: this.prompts }, t);
    return t < RESULT_READY ? [] : hots;
  }

  input(snap: InputSnapshot, t: number): void {
    if (t < RESULT_READY) return;
    if (snap.pressed.A || snap.pressed.START) this.o.onDone();
    else if (snap.pressed.B) this.o.onOther?.();
  }

  words(): string {
    return resultWords(this.o.state);
  }

  actions(ui: Ui): string {
    return promptWords(this.prompts, ui.hands);
  }

  private get prompts(): readonly Prompt[] {
    return offered(this.o.state.prompts ?? RESULT_PROMPTS, this.o.onOther);
  }
}
