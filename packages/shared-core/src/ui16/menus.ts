/** The menu screens with their input: pick two teams, pick the arena, match-up, result. */
import { ARENAS, type ArenaId, type FactionId } from '../factions/index';
import type { ArcadeButton, InputSnapshot } from '../input/InputManager';
import type { Screen } from './host';
import { ARENA_PROMPTS, drawArenaSelect } from './arenaSelect';
import { MATCHUP_PROMPTS, drawMatchUp } from './matchup';
import { Meaning, type Meanings } from './meaning';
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
export const RESULT_ART: readonly string[] = [
  'backdrop',
  'floodlight',
  'fog',
  'crests-32',
  ...TEAM_IDS.map((id) => teamLook(id).captain),
];

/** Pictures the menus need, the result among them. */
export const MENU_ART: readonly string[] = [
  ...RESULT_ART,
  'vs',
  ...ARENAS.map((a) => `arena-${a.id}`),
];

/** Button B is offered only where it leads somewhere. */
const offered = (prompts: readonly Prompt[], other: unknown): readonly Prompt[] =>
  other ? prompts : prompts.filter((p) => p.button !== 'B');

export interface TeamSelectOptions {
  home?: FactionId;
  away?: FactionId;
  /** Only these teams are offered. With two of them the one you leave is the rival. */
  teams?: readonly FactionId[];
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
  private readonly buttons: Meaning;
  private readonly o: TeamSelectOptions;
  private readonly teams: readonly FactionId[];

  constructor(o: TeamSelectOptions) {
    this.o = o;
    this.teams = o.teams ?? TEAM_IDS;
    const offered = (team: FactionId | undefined, other: number): FactionId =>
      team && this.teams.includes(team) ? team : this.teams[other]!;
    this.home = offered(o.home, 0);
    this.away = offered(o.away, 1);
    this.buttons = new Meaning(this.means);
  }

  get state(): TeamSelectState {
    const first = this.step === 'home';
    return {
      step: this.step,
      team: first ? this.home : this.away,
      taken: first ? null : this.home,
      moved: this.now - this.moved,
      teams: this.teams,
    };
  }

  draw(ui: Ui, t: number): readonly Hot[] {
    this.now = t;
    this.buttons.show(this.means, ui.moment);
    return drawTeamSelect(ui, this.state, t, this.prompts);
  }

  input(snap: InputSnapshot, t: number): void {
    this.now = t;
    const dir = this.steps.next(snap, t);
    // nobody can mean what no picture has shown him yet
    const { A, B } = this.means;
    const meant = (b: ArcadeButton): string | null => this.buttons.meant(snap, b);
    // a button is for the team on show, also when the stick is pushed in the same moment
    if (meant('A') === A || meant('START') === A) this.choose();
    else if (meant('B') === B) this.back();
    else if (dir === 'left' || dir === 'right') this.move(dir === 'right' ? 1 : -1);
  }

  tap(id: string): void {
    const team = this.teams.find((x) => id === `team:${x}`);
    if (!team || team === this.state.taken) return;
    // the first touch shows a team, the second one takes it
    if (team === this.state.team && this.buttons.of('A') === this.means.A) this.choose();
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

  /** The team that is lit in this step, and the way back from it. */
  private get means(): Meanings {
    // with the step in it: a team that was meant as the rival is not meant as the own one
    const lit = `${this.step} ${this.state.team}`;
    return { A: lit, START: lit, B: this.step };
  }

  private show(team: FactionId): void {
    if (this.step === 'home') this.home = team;
    else this.away = team;
    this.moved = this.now;
  }

  private move(by: number): void {
    const { team, taken } = this.state;
    const free = this.teams.filter((id) => id !== taken);
    this.show(turn(free, team, by));
  }

  private choose(): void {
    if (this.step === 'away') {
      this.o.onDone(this.home, this.away);
      return;
    }
    if (this.away === this.home) this.away = turn(this.teams, this.home, 1);
    if (this.teams.length === 2) {
      this.o.onDone(this.home, this.away);
      return;
    }
    this.step = 'away';
    this.moved = this.now;
  }

  private back(): void {
    if (this.step === 'home') {
      this.o.onBack?.();
      return;
    }
    this.step = 'home';
    this.moved = this.now;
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
  private readonly buttons: Meaning;
  private readonly o: ArenaSelectOptions;

  constructor(o: ArenaSelectOptions) {
    this.o = o;
    this.arena = o.arena ?? ARENAS[0]!.id;
    this.buttons = new Meaning(this.means);
  }

  draw(ui: Ui): readonly Hot[] {
    this.buttons.show(this.means, ui.moment);
    return drawArenaSelect(ui, this.arena, offered(ARENA_PROMPTS, this.o.onBack));
  }

  input(snap: InputSnapshot, t: number): void {
    const dir = this.steps.next(snap, t);
    const { buttons, arena } = this;
    if (buttons.meant(snap, 'A') === arena || buttons.meant(snap, 'START') === arena)
      this.o.onDone(arena);
    else if (snap.pressed.B) this.o.onBack?.();
    // cards stand side by side or one above the other, so both ways work
    else if (dir) {
      const ids = ARENAS.map((a) => a.id);
      this.arena = turn(ids, arena, dir === 'right' || dir === 'down' ? 1 : -1);
    }
  }

  tap(id: string): void {
    const arena = ARENAS.find((a) => id === `arena:${a.id}`);
    if (!arena) return;
    if (arena.id === this.arena && this.buttons.of('A') === arena.id) this.o.onDone(arena.id);
    else this.arena = arena.id;
  }

  private get means(): Meanings {
    return { A: this.arena, START: this.arena };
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
